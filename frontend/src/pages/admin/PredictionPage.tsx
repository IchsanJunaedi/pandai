import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Ban,
  Check,
  Clock3,
  Info,
  Loader2,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import { Alert, Badge, Empty, Modal, PageHead, Stat, TONE_STYLE, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import { angka, qtyFmt, tanggalJam } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { Product, RestockSuggestion, Tone } from '../../lib/types'

type StatusFilter = 'semua' | RestockSuggestion['status']

interface DataRestok {
  saran: RestockSuggestion[]
  produk: Product[]
}

interface Pesan {
  teks: string
  ok: boolean
}

const META_STATUS: Record<RestockSuggestion['status'], { label: string; tone: Tone }> = {
  draf: { label: 'Draf', tone: 'amber' },
  disetujui: { label: 'Disetujui', tone: 'lime' },
  ditolak: { label: 'Ditolak', tone: 'coral' },
}

const TAB: { id: StatusFilter; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'draf', label: 'Draf' },
  { id: 'disetujui', label: 'Disetujui' },
  { id: 'ditolak', label: 'Ditolak' },
]

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(bersih)) return null
  const nilai = Number(bersih)
  return Number.isFinite(nilai) ? nilai : null
}

async function muatDataRestok(): Promise<DataRestok> {
  const [saran, produk] = await Promise.all([
    getAllPages<RestockSuggestion>('/restok'),
    getAllPages<Product>('/produk'),
  ])
  const urut = [...saran].sort((a, b) => {
    const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    return beda !== 0 ? beda : b.id - a.id
  })
  return { saran: urut, produk }
}

export default function PredictionPage() {
  const { refreshRingkasan } = usePandai()
  const sumber = useAsyncData<DataRestok>(() => muatDataRestok(), [])
  const { loading: menyimpanStok, jalankan: jalankanStok } = useActionLoading()

  const [tab, setTab] = useState<StatusFilter>('semua')
  const [cari, setCari] = useState('')
  const [kategori, setKategori] = useState('semua')
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [proses, setProses] = useState<{ id: number; aksi: 'setujui' | 'tolak' } | null>(null)
  const [target, setTarget] = useState<RestockSuggestion | null>(null)
  const [qty, setQty] = useState('')
  const [catatan, setCatatan] = useState('')
  const [formAlert, setFormAlert] = useState<Pesan | null>(null)

  const saran = useMemo(() => sumber.data?.saran ?? [], [sumber.data])
  const produk = useMemo(() => sumber.data?.produk ?? [], [sumber.data])
  const produkById = useMemo(() => new Map(produk.map((p) => [p.id, p])), [produk])

  const jumlahStatus = useMemo<Record<StatusFilter, number>>(() => {
    const hasil: Record<StatusFilter, number> = { semua: saran.length, draf: 0, disetujui: 0, ditolak: 0 }
    for (const s of saran) hasil[s.status] += 1
    return hasil
  }, [saran])

  const totalUnit = useMemo(() => saran.reduce((t, s) => t + s.jumlah_saran, 0), [saran])

  const kategoriList = useMemo(() => {
    const kumpulan = new Set<string>()
    for (const s of saran) {
      const p = produkById.get(s.product_id)
      if (p && p.kategori) kumpulan.add(p.kategori)
    }
    return [...kumpulan].sort((a, b) => a.localeCompare(b, 'id'))
  }, [saran, produkById])

  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase()
    return saran.filter((s) => {
      if (tab !== 'semua' && s.status !== tab) return false
      const p = produkById.get(s.product_id)
      if (kategori !== 'semua' && p?.kategori !== kategori) return false
      if (!q) return true
      const teks = `${p?.nama ?? ''} ${p?.merek ?? ''} ${p?.kategori ?? ''} #${s.product_id}`
      return teks.toLowerCase().includes(q)
    })
  }, [saran, tab, kategori, cari, produkById])

  const adaFilter = cari.trim() !== '' || kategori !== 'semua' || tab !== 'semua'

  function resetFilter() {
    setCari('')
    setKategori('semua')
    setTab('semua')
  }

  function bukaTambah(s: RestockSuggestion) {
    const p = produkById.get(s.product_id)
    if (!p) {
      setNotice({ teks: `Produk #${s.product_id} tidak ditemukan di katalog.`, ok: false })
      return
    }
    setTarget(s)
    setQty(String(s.jumlah_saran))
    setCatatan('')
    setFormAlert(null)
  }

  function tutupModal() {
    if (menyimpanStok) return
    setTarget(null)
    setFormAlert(null)
  }

  async function putuskan(s: RestockSuggestion, aksi: 'setujui' | 'tolak') {
    if (proses !== null || s.status !== 'draf') return
    setProses({ id: s.id, aksi })
    try {
      await api.post<RestockSuggestion>(`/restok/${s.id}/${aksi}`)
      setNotice({
        teks: aksi === 'setujui' ? `Saran restok #${s.id} disetujui.` : `Saran restok #${s.id} ditolak.`,
        ok: true,
      })
      sumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setNotice({ teks: pesanError(galat), ok: false })
    } finally {
      setProses(null)
    }
  }

  const targetProduct = target ? (produkById.get(target.product_id) ?? null) : null

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!target || !targetProduct || menyimpanStok) return
    const jumlah = parseDesimal(qty)
    if (jumlah === null || jumlah <= 0 || jumlah > 10_000_000) {
      setFormAlert({
        teks: 'Jumlah harus lebih dari 0, maksimal 10.000.000, dan paling banyak 3 angka desimal.',
        ok: false,
      })
      return
    }
    const catatanBersih = catatan.trim()
    if (catatanBersih.length > 500) {
      setFormAlert({ teks: 'Catatan maksimal 500 karakter.', ok: false })
      return
    }
    const body = {
      product_id: target.product_id,
      jumlah,
      jenis: 'masuk' as const,
      ...(catatanBersih ? { catatan: catatanBersih } : {}),
    }
    setFormAlert(null)
    try {
      await jalankanStok(() => api.post<unknown>('/stok/masuk', body))
      setNotice({ teks: `Stok ${targetProduct.nama} berhasil ditambahkan.`, ok: true })
      setTarget(null)
      setFormAlert(null)
      sumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setFormAlert({ teks: pesanError(galat), ok: false })
    }
  }

  const tabAktifId = `tab-restok-${tab}`

  return (
    <>
      <PageHead
        eyebrow="Inventaris"
        title="Saran Restok"
        desc="Saran restok otomatis dari penjadwal untuk produk aktif yang stok tersedianya di bawah stok minimum. Setujui atau tolak saran, lalu catat stok masuk."
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      {sumber.loading && !sumber.data ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat saran restok…
        </div>
      ) : sumber.error && !sumber.data ? (
        <div className="card p-5">
          <Alert message={sumber.error} ok={false} />
          <button type="button" className="btn btn-outline" onClick={sumber.reload}>
            <RefreshCw size={15} aria-hidden="true" /> Coba lagi
          </button>
        </div>
      ) : (
        <>
          {sumber.error ? <Alert message={sumber.error} ok={false} /> : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Total saran"
              value={angka(jumlahStatus.semua)}
              sub={`${jumlahStatus.draf} draf · ${jumlahStatus.disetujui} disetujui · ${jumlahStatus.ditolak} ditolak`}
            />
            <Stat
              label="Draf"
              value={angka(jumlahStatus.draf)}
              tone={jumlahStatus.draf > 0 ? 'amber' : 'lime'}
              sub="Menunggu keputusan admin"
            />
            <Stat
              label="Disetujui"
              value={angka(jumlahStatus.disetujui)}
              tone="lime"
              sub="Sudah disetujui untuk direstok"
            />
            <Stat
              label="Total unit saran"
              value={qtyFmt(totalUnit)}
              tone="sky"
              sub="Akumulasi jumlah saran restok"
            />
          </div>

          <section className="card mt-5 mb-5 p-4">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Status saran restok">
              {TAB.map((item) => {
                const aktif = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`tab-restok-${item.id}`}
                    aria-selected={aktif}
                    aria-controls="restok-panel"
                    className={cn('btn btn-sm', aktif ? 'btn-primary' : 'btn-outline')}
                    onClick={() => setTab(item.id)}
                  >
                    {item.label}
                    <span className="tnum opacity-70">{jumlahStatus[item.id]}</span>
                  </button>
                )
              })}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_220px]">
              <div>
                <label className="label" htmlFor="restok-cari">
                  Cari produk
                </label>
                <div className="relative">
                  <Search
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                    aria-hidden="true"
                  />
                  <input
                    id="restok-cari"
                    className="input pr-10 pl-10"
                    value={cari}
                    onChange={(e) => setCari(e.target.value)}
                    placeholder="Cari nama, merek, atau kategori…"
                  />
                  {cari ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon absolute top-1/2 right-1 -translate-y-1/2"
                      onClick={() => setCari('')}
                      aria-label="Hapus pencarian"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="restok-kategori">
                  Kategori
                </label>
                <select
                  id="restok-kategori"
                  className="input"
                  value={kategori}
                  onChange={(e) => setKategori(e.target.value)}
                >
                  <option value="semua">Semua kategori</option>
                  {kategoriList.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
              <span>
                Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
                <span className="tnum text-[var(--color-ink)]">{angka(saran.length)}</span> saran
              </span>
              {adaFilter ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset filter
                </button>
              ) : null}
            </div>
          </section>

          <div id="restok-panel" role="tabpanel" aria-labelledby={tabAktifId}>
            {saran.length === 0 ? (
              <Empty
                title="Belum ada saran restok"
                desc="Saran restok dibuat otomatis oleh penjadwal untuk produk aktif yang stok tersedianya berada di bawah stok minimum. Saran akan muncul di sini tanpa perlu dibuat manual."
              />
            ) : hasil.length === 0 ? (
              <Empty
                title="Tidak ada saran yang cocok"
                desc="Coba kata kunci lain atau longgarkan filter status dan kategori."
                action={
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                }
              />
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
              {hasil.map((s) => {
                const p = produkById.get(s.product_id)
                const meta = META_STATUS[s.status]
                const labelProduk = p ? p.nama : `produk #${s.product_id}`
                const sedangDiproses = proses?.id === s.id ? proses.aksi : null
                const nonaktifProses = proses !== null || menyimpanStok
                return (
                  <article key={s.id} className="card flex flex-col p-4 md:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{p ? p.nama : `Produk #${s.product_id}`}</h2>
                        <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                          {p
                            ? `${p.merek} · ${p.kategori} · ${p.satuan}`
                            : 'Produk tidak ditemukan di katalog'}
                        </div>
                      </div>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-mute)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock3 size={13} className="text-[var(--color-dim)]" aria-hidden="true" />
                        {tanggalJam(s.created_at)}
                      </span>
                      {p && p.tersedia < p.stok_minimum ? <Badge tone="amber">Di bawah minimum</Badge> : null}
                      {p && !p.aktif ? <Badge tone="neutral">Nonaktif</Badge> : null}
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                        <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Tersedia</div>
                        <div className="tnum mt-1 font-semibold">
                          {p ? (
                            <>
                              {qtyFmt(p.tersedia)}{' '}
                              <span className="text-xs font-normal text-[var(--color-mute)]">{p.satuan}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                        <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Minimum</div>
                        <div className="tnum mt-1 font-semibold">
                          {p ? (
                            <>
                              {qtyFmt(p.stok_minimum)}{' '}
                              <span className="text-xs font-normal text-[var(--color-mute)]">{p.satuan}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border p-3" style={TONE_STYLE[meta.tone]}>
                      <div className="text-[11px] font-medium tracking-wider uppercase opacity-80">Jumlah saran</div>
                      <div className="tnum mt-1 text-lg font-semibold">
                        +{qtyFmt(s.jumlah_saran)}
                        {p ? ` ${p.satuan}` : ''}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] pt-3">
                      {s.status === 'draf' ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => void putuskan(s, 'tolak')}
                            disabled={nonaktifProses}
                            aria-label={`Tolak saran restok ${labelProduk}`}
                          >
                            {sedangDiproses === 'tolak' ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Ban size={14} aria-hidden="true" />
                            )}
                            {sedangDiproses === 'tolak' ? 'Memproses…' : 'Tolak'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void putuskan(s, 'setujui')}
                            disabled={nonaktifProses}
                            aria-label={`Setujui saran restok ${labelProduk}`}
                          >
                            {sedangDiproses === 'setujui' ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check size={14} aria-hidden="true" />
                            )}
                            {sedangDiproses === 'setujui' ? 'Memproses…' : 'Setujui'}
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className={cn('btn btn-sm', s.status === 'draf' ? 'btn-outline' : 'btn-primary')}
                        onClick={() => bukaTambah(s)}
                        disabled={!p || nonaktifProses}
                        aria-label={`Tambah stok ${labelProduk}`}
                      >
                        <PackagePlus size={14} aria-hidden="true" /> Tambah stok
                      </button>
                    </div>
                  </article>
                )
              })}
              </div>
            )}
          </div>

          <Modal
            open={target !== null && targetProduct !== null}
            onClose={tutupModal}
            title="Tambah stok"
            desc={target && targetProduct ? `${targetProduct.nama} · ${targetProduct.merek}` : undefined}
          >
            {target && targetProduct ? (
              <>
                {formAlert ? <Alert message={formAlert.teks} ok={formAlert.ok} /> : null}
                <div className="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                    <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Tersedia</div>
                    <div className="tnum mt-1 font-semibold">
                      {qtyFmt(targetProduct.tersedia)}{' '}
                      <span className="text-xs font-normal text-[var(--color-mute)]">{targetProduct.satuan}</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                    <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Minimum</div>
                    <div className="tnum mt-1 font-semibold">
                      {qtyFmt(targetProduct.stok_minimum)}{' '}
                      <span className="text-xs font-normal text-[var(--color-mute)]">{targetProduct.satuan}</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                    <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Saran restok</div>
                    <div className="tnum mt-1 font-semibold">
                      +{qtyFmt(target.jumlah_saran)}{' '}
                      <span className="text-xs font-normal text-[var(--color-mute)]">{targetProduct.satuan}</span>
                    </div>
                  </div>
                </div>
                <form onSubmit={kirim} className="space-y-4" noValidate>
                  <div>
                    <label className="label" htmlFor="restok-qty">
                      Jumlah stok masuk
                    </label>
                    <input
                      id="restok-qty"
                      type="number"
                      min={0}
                      step={0.001}
                      inputMode="decimal"
                      className="input tnum"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      disabled={menyimpanStok}
                      aria-describedby="restok-qty-bantuan"
                    />
                    <p id="restok-qty-bantuan" className="mt-1.5 text-xs text-[var(--color-mute)]">
                      Nilai awal mengikuti jumlah saran restok. Ubah bila perlu.
                    </p>
                  </div>
                  <div>
                    <label className="label" htmlFor="restok-catatan">
                      Catatan (opsional)
                    </label>
                    <input
                      id="restok-catatan"
                      className="input"
                      value={catatan}
                      onChange={(e) => setCatatan(e.target.value)}
                      placeholder="Contoh: Restok sesuai saran"
                      maxLength={500}
                      disabled={menyimpanStok}
                    />
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-xs leading-relaxed text-[var(--color-mute)]">
                    <Info size={14} className="mt-0.5 shrink-0 text-[var(--color-sky)]" aria-hidden="true" />
                    <span>Stok dicatat sebagai stok masuk. Status saran restok tidak berubah otomatis.</span>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
                    <button type="button" className="btn btn-ghost" onClick={tutupModal} disabled={menyimpanStok}>
                      Batal
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={menyimpanStok}>
                      {menyimpanStok ? (
                        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <PackagePlus size={15} aria-hidden="true" />
                      )}
                      {menyimpanStok ? 'Menyimpan…' : 'Tambah stok'}
                    </button>
                  </div>
                </form>
              </>
            ) : null}
          </Modal>
        </>
      )}
    </>
  )
}




