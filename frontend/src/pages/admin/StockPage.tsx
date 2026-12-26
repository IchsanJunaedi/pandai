import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  History,
  Loader2,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { Alert, Badge, Empty, Modal, PageHead, Stat, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import { angka, qtyFmt, rupiah, statusStok, tanggalJam } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { LogAdmin, Product, Tone } from '../../lib/types'
import { StockBadge } from './shared'

type ModeStok = 'masuk' | 'opname' | 'minimum'
type FilterStok = 'semua' | 'tersedia' | 'menipis' | 'habis' | 'nonaktif'
type JenisMasuk = 'masuk' | 'retur'
type JenisRiwayat = 'masuk' | 'retur' | 'opname'
type FilterRiwayat = 'semua' | JenisRiwayat

interface DataStok {
  produk: Product[]
  riwayat: LogAdmin[]
}

interface Pesan {
  teks: string
  ok: boolean
}

const META_RIWAYAT: Record<JenisRiwayat, { label: string; tone: Tone }> = {
  masuk: { label: 'Masuk', tone: 'lime' },
  retur: { label: 'Retur', tone: 'sky' },
  opname: { label: 'Opname', tone: 'amber' },
}

const URUTAN_RIWAYAT: JenisRiwayat[] = ['masuk', 'retur', 'opname']

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(bersih)) return null
  const nilai = Number(bersih)
  return Number.isFinite(nilai) ? nilai : null
}

async function muatDataStok(): Promise<DataStok> {
  const [produk, masuk, opname] = await Promise.all([
    getAllPages<Product>('/produk'),
    getAllPages<LogAdmin>('/log-admin', { aksi: 'stok_masuk' }),
    getAllPages<LogAdmin>('/log-admin', { aksi: 'opname' }),
  ])
  const riwayat = [...masuk, ...opname].sort((a, b) => {
    const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    return beda !== 0 ? beda : b.id - a.id
  })
  return { produk, riwayat }
}

function objekNilai(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function angkaNilai(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

function teksNilai(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function ringkasNilai(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string' && value.trim() !== '') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const json = JSON.stringify(value)
    return json ?? '—'
  } catch {
    return '—'
  }
}

function jenisDariLog(log: LogAdmin): JenisRiwayat {
  if (log.aksi === 'opname') return 'opname'
  const sesudah = objekNilai(log.sesudah)
  return teksNilai(sesudah?.jenis) === 'retur' ? 'retur' : 'masuk'
}

function formatFisik(value: unknown, satuan: string): string {
  const objek = objekNilai(value)
  const fisik = angkaNilai(objek?.jumlah_fisik)
  if (fisik !== null) return `Fisik ${qtyFmt(fisik)}${satuan ? ` ${satuan}` : ''}`
  return ringkasNilai(value)
}

function detailLog(log: LogAdmin, satuan: string): string[] {
  const sesudah = objekNilai(log.sesudah)
  const hasil: string[] = []
  if (log.aksi === 'stok_masuk') {
    const jenis = teksNilai(sesudah?.jenis) === 'retur' ? 'Retur' : 'Masuk'
    const jumlah = angkaNilai(sesudah?.jumlah)
    if (jumlah !== null) {
      hasil.push(`${jenis} +${qtyFmt(jumlah)}${satuan ? ` ${satuan}` : ''}`)
    } else {
      hasil.push(jenis)
    }
    const catatan = teksNilai(sesudah?.catatan)
    if (catatan) hasil.push(`Catatan: ${catatan}`)
  } else if (log.aksi === 'opname') {
    const alasan = teksNilai(sesudah?.alasan)
    if (alasan) hasil.push(`Alasan: ${alasan}`)
  }
  return hasil
}

function warnaTersedia(p: Product): string {
  if (p.tersedia <= 0) return 'text-[var(--color-coral)]'
  if (p.tersedia < p.stok_minimum) return 'text-[var(--color-amber)]'
  return ''
}

interface BarisRiwayat {
  log: LogAdmin
  jenis: JenisRiwayat
  satuan: string
  detail: string[]
  sebelum: string
  sesudah: string
}

export default function StockPage() {
  const { refreshRingkasan } = usePandai()
  const sumber = useAsyncData<DataStok>(() => muatDataStok(), [])
  const { loading: memproses, jalankan: jalankanProses } = useActionLoading()

  const [cari, setCari] = useState('')
  const [filterStok, setFilterStok] = useState<FilterStok>('semua')
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [mode, setMode] = useState<ModeStok>('masuk')
  const [target, setTarget] = useState<Product | null>(null)
  const [formAlert, setFormAlert] = useState<Pesan | null>(null)
  const [jenisMasuk, setJenisMasuk] = useState<JenisMasuk>('masuk')
  const [jumlah, setJumlah] = useState('')
  const [catatan, setCatatan] = useState('')
  const [jumlahHitung, setJumlahHitung] = useState('')
  const [alasan, setAlasan] = useState('')
  const [minimum, setMinimum] = useState('')
  const [cariRiwayat, setCariRiwayat] = useState('')
  const [filterRiwayat, setFilterRiwayat] = useState<FilterRiwayat>('semua')

  const produk = useMemo(() => sumber.data?.produk ?? [], [sumber.data])
  const riwayat = useMemo(() => sumber.data?.riwayat ?? [], [sumber.data])
  const produkById = useMemo(() => new Map(produk.map((p) => [p.id, p])), [produk])

  const aktif = produk.filter((p) => p.aktif).length
  const kritis = produk.filter((p) => statusStok(p).kritis !== null).length
  const menipis = produk.filter((p) => statusStok(p).kritis === 'menipis').length
  const habis = produk.filter((p) => statusStok(p).kritis === 'habis').length
  const nilaiStok = produk.reduce((t, p) => t + p.jumlah_fisik * p.harga, 0)

  const daftarProduk = useMemo(() => {
    const q = cari.trim().toLowerCase()
    return produk
      .filter((p) => {
        if (filterStok !== 'semua') {
          const status = statusStok(p)
          if (filterStok === 'nonaktif' && p.aktif) return false
          if (filterStok === 'tersedia' && status.label !== 'Tersedia') return false
          if (filterStok === 'menipis' && status.kritis !== 'menipis') return false
          if (filterStok === 'habis' && status.kritis !== 'habis') return false
        }
        if (!q) return true
        return `${p.nama} ${p.merek} ${p.kategori}`.toLowerCase().includes(q)
      })
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.id - b.id)
  }, [produk, cari, filterStok])

  const semuaRiwayat = useMemo<BarisRiwayat[]>(
    () =>
      riwayat.map((log) => {
        const jenis = jenisDariLog(log)
        const satuan = produkById.get(log.entitas_id)?.satuan ?? ''
        return {
          log,
          jenis,
          satuan,
          detail: detailLog(log, satuan),
          sebelum: formatFisik(log.sebelum, satuan),
          sesudah: formatFisik(log.sesudah, satuan),
        }
      }),
    [riwayat, produkById],
  )

  const riwayatTampil = useMemo(() => {
    const q = cariRiwayat.trim().toLowerCase()
    return semuaRiwayat.filter((baris) => {
      if (filterRiwayat !== 'semua' && baris.jenis !== filterRiwayat) return false
      if (!q) return true
      const teks = `${baris.log.keterangan} ${baris.log.admin} ${baris.detail.join(' ')} ${META_RIWAYAT[baris.jenis].label}`
      return teks.toLowerCase().includes(q)
    })
  }, [semuaRiwayat, cariRiwayat, filterRiwayat])

  const adaFilterProduk = cari.trim() !== '' || filterStok !== 'semua'
  const adaFilterRiwayat = cariRiwayat.trim() !== '' || filterRiwayat !== 'semua'

  function resetFilterProduk() {
    setCari('')
    setFilterStok('semua')
  }

  function resetFilterRiwayat() {
    setCariRiwayat('')
    setFilterRiwayat('semua')
  }

  function bukaMasuk(p: Product) {
    setTarget(p)
    setMode('masuk')
    setJenisMasuk('masuk')
    setJumlah('')
    setCatatan('')
    setFormAlert(null)
  }

  function bukaOpname(p: Product) {
    setTarget(p)
    setMode('opname')
    setJumlahHitung(String(p.jumlah_fisik))
    setAlasan('')
    setFormAlert(null)
  }

  function bukaMinimum(p: Product) {
    setTarget(p)
    setMode('minimum')
    setMinimum(String(p.stok_minimum))
    setFormAlert(null)
  }

  function tutupModal() {
    if (memproses) return
    setTarget(null)
    setFormAlert(null)
  }

  function selesaiModal() {
    setTarget(null)
    setFormAlert(null)
  }

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!target || memproses) return

    if (mode === 'masuk') {
      const qty = parseDesimal(jumlah)
      if (qty === null || qty <= 0 || qty > 10_000_000) {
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
        product_id: target.id,
        jumlah: qty,
        jenis: jenisMasuk,
        ...(catatanBersih ? { catatan: catatanBersih } : {}),
      }
      setFormAlert(null)
      try {
        await jalankanProses(() => api.post<unknown>('/stok/masuk', body))
        setNotice({
          teks: jenisMasuk === 'retur' ? 'Retur stok berhasil dicatat.' : 'Stok masuk berhasil dicatat.',
          ok: true,
        })
        selesaiModal()
        sumber.reload()
        void refreshRingkasan()
      } catch (galat) {
        setFormAlert({ teks: pesanError(galat), ok: false })
      }
      return
    }

    if (mode === 'opname') {
      const hitung = parseDesimal(jumlahHitung)
      if (hitung === null || hitung < 0 || hitung > 10_000_000) {
        setFormAlert({
          teks: 'Jumlah hitung harus 0 atau lebih, maksimal 10.000.000, dan paling banyak 3 angka desimal.',
          ok: false,
        })
        return
      }
      if (hitung < target.jumlah_ditahan) {
        setFormAlert({
          teks: `Jumlah hitung tidak boleh di bawah stok ditahan (${qtyFmt(target.jumlah_ditahan)} ${target.satuan}).`,
          ok: false,
        })
        return
      }
      const alasanBersih = alasan.trim()
      if (!alasanBersih) {
        setFormAlert({ teks: 'Alasan opname wajib diisi.', ok: false })
        return
      }
      if (alasanBersih.length > 500) {
        setFormAlert({ teks: 'Alasan opname maksimal 500 karakter.', ok: false })
        return
      }
      const body = { product_id: target.id, jumlah_hitung: hitung, alasan: alasanBersih }
      setFormAlert(null)
      try {
        await jalankanProses(() => api.post<unknown>('/stok/opname', body))
        setNotice({ teks: 'Opname stok berhasil disimpan.', ok: true })
        selesaiModal()
        sumber.reload()
        void refreshRingkasan()
      } catch (galat) {
        setFormAlert({ teks: pesanError(galat), ok: false })
      }
      return
    }

    const min = parseDesimal(minimum)
    if (min === null || min > 10_000_000) {
      setFormAlert({
        teks: 'Stok minimum harus 0 atau lebih, maksimal 10.000.000, dan paling banyak 3 angka desimal.',
        ok: false,
      })
      return
    }
    setFormAlert(null)
    try {
      await jalankanProses(() => api.patch<Product>(`/produk/${target.id}`, { stok_minimum: min }))
      setNotice({ teks: 'Stok minimum berhasil diperbarui.', ok: true })
      selesaiModal()
      sumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setFormAlert({ teks: pesanError(galat), ok: false })
    }
  }

  const hitungAngka = mode === 'opname' ? parseDesimal(jumlahHitung) : null
  const deltaOpname = target && hitungAngka !== null ? hitungAngka - target.jumlah_fisik : null
  const tersediaSetelah = target && hitungAngka !== null ? hitungAngka - target.jumlah_ditahan : null
  const diBawahDitahan =
    target !== null && mode === 'opname' && hitungAngka !== null && hitungAngka < target.jumlah_ditahan
  const judulModal =
    mode === 'masuk' ? 'Tambah stok masuk' : mode === 'opname' ? 'Koreksi stok fisik' : 'Atur stok minimum'

  return (
    <>
      <PageHead
        eyebrow="Inventaris"
        title="Stok"
        desc="Pantau stok fisik, stok yang ditahan pesanan, dan stok tersedia. Catat barang masuk, retur, opname, serta atur batas minimum tiap produk."
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      {sumber.loading && !sumber.data ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat stok produk…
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
            <Stat label="Produk dipantau" value={angka(produk.length)} sub={`${aktif} produk aktif`} />
            <Stat label="Nilai stok" value={rupiah(nilaiStok)} tone="sky" sub="Harga jual × stok fisik" />
            <Stat
              label="Hampir habis"
              value={angka(menipis)}
              tone={menipis > 0 ? 'amber' : 'lime'}
              sub={`${kritis} produk perlu perhatian`}
            />
            <Stat label="Stok habis" value={angka(habis)} tone={habis > 0 ? 'coral' : 'lime'} sub="Tersedia 0 atau kurang" />
          </div>

          <section className="card mt-5 mb-5 p-4">
            <div className="mb-3">
              <h2 className="display text-xl font-semibold">Stok saat ini</h2>
              <p className="mt-1 text-sm text-[var(--color-mute)]">
                Nilai tersedia adalah stok fisik dikurangi stok yang ditahan pesanan.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_220px]">
              <div>
                <label className="label" htmlFor="stok-cari">
                  Cari produk
                </label>
                <div className="relative">
                  <Search
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                    aria-hidden="true"
                  />
                  <input
                    id="stok-cari"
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
                <label className="label" htmlFor="stok-filter-status">
                  Status stok
                </label>
                <select
                  id="stok-filter-status"
                  className="input"
                  value={filterStok}
                  onChange={(e) => setFilterStok(e.target.value as FilterStok)}
                >
                  <option value="semua">Semua status</option>
                  <option value="tersedia">Tersedia</option>
                  <option value="menipis">Hampir habis</option>
                  <option value="habis">Habis</option>
                  <option value="nonaktif">Nonaktif</option>
                </select>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
              <span>
                Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(daftarProduk.length)}</span> dari{' '}
                <span className="tnum text-[var(--color-ink)]">{angka(produk.length)}</span> produk
              </span>
              {adaFilterProduk ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilterProduk}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset filter
                </button>
              ) : null}
            </div>
          </section>

          {daftarProduk.length === 0 ? (
            <Empty
              title={produk.length === 0 ? 'Belum ada produk' : 'Tidak ada produk yang cocok'}
              desc={
                produk.length === 0
                  ? 'Tambahkan barang terlebih dahulu melalui halaman Barang.'
                  : 'Coba kata kunci lain atau longgarkan filter status stok.'
              }
              action={
                adaFilterProduk ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilterProduk}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="card hidden overflow-hidden md:block">
                <div className="overflow-x-auto p-3">
                  <table className="w-full min-w-[1020px] text-left">
                    <thead>
                      <tr>
                        <th className="th">Produk</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Fisik
                        </th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Ditahan
                        </th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Tersedia
                        </th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Minimum
                        </th>
                        <th className="th">Status</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {daftarProduk.map((p) => (
                        <tr key={p.id} className="row-hover">
                          <td className="td">
                            <div className="font-medium">{p.nama}</div>
                            <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                              {p.merek} · {p.kategori} · {p.satuan}
                            </div>
                          </td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.jumlah_fisik)}</td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.jumlah_ditahan)}</td>
                          <td className={cn('tnum td text-right font-semibold whitespace-nowrap', warnaTersedia(p))}>
                            {qtyFmt(p.tersedia)}
                          </td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.stok_minimum)}</td>
                          <td className="td">
                            <StockBadge product={p} />
                          </td>
                          <td className="td">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => bukaMasuk(p)}
                                aria-label={`Tambah stok ${p.nama}`}
                                disabled={memproses}
                              >
                                <PackagePlus size={14} aria-hidden="true" /> Masuk
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => bukaOpname(p)}
                                aria-label={`Opname stok ${p.nama}`}
                                disabled={memproses}
                              >
                                <ClipboardCheck size={14} aria-hidden="true" /> Opname
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => bukaMinimum(p)}
                                aria-label={`Atur stok minimum ${p.nama}`}
                                disabled={memproses}
                              >
                                <SlidersHorizontal size={14} aria-hidden="true" /> Minimum
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-3 md:hidden">
                {daftarProduk.map((p) => (
                  <article key={p.id} className="card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold">{p.nama}</h2>
                        <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                          {p.merek} · {p.kategori} · {p.satuan}
                        </div>
                      </div>
                      <StockBadge product={p} />
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] tracking-wider text-[var(--color-dim)] uppercase">Fisik</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.jumlah_fisik)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] tracking-wider text-[var(--color-dim)] uppercase">Ditahan</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.jumlah_ditahan)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] tracking-wider text-[var(--color-dim)] uppercase">Tersedia</div>
                        <div className={cn('tnum mt-1 font-semibold', warnaTersedia(p))}>{qtyFmt(p.tersedia)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] tracking-wider text-[var(--color-dim)] uppercase">Min</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.stok_minimum)}</div>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-line)] pt-3">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm flex-1"
                        onClick={() => bukaMasuk(p)}
                        aria-label={`Tambah stok ${p.nama}`}
                        disabled={memproses}
                      >
                        <PackagePlus size={14} aria-hidden="true" /> Masuk
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm flex-1"
                        onClick={() => bukaOpname(p)}
                        aria-label={`Opname stok ${p.nama}`}
                        disabled={memproses}
                      >
                        <ClipboardCheck size={14} aria-hidden="true" /> Opname
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm flex-1"
                        onClick={() => bukaMinimum(p)}
                        aria-label={`Atur stok minimum ${p.nama}`}
                        disabled={memproses}
                      >
                        <SlidersHorizontal size={14} aria-hidden="true" /> Min
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          <div className="mt-5">
            <section className="card p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="display flex items-center gap-2 text-xl font-semibold">
                    <History size={18} className="text-[var(--color-sky)]" aria-hidden="true" /> Riwayat stok
                  </h2>
                  <p className="mt-1 text-sm text-[var(--color-mute)]">
                    Riwayat stok masuk dan opname dari log admin, terbaru lebih dulu.
                  </p>
                </div>
                <Badge tone="neutral">{angka(semuaRiwayat.length)} catatan</Badge>
              </div>

              <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px]">
                <div>
                  <label className="label" htmlFor="riwayat-cari">
                    Cari riwayat
                  </label>
                  <div className="relative">
                    <Search
                      size={16}
                      className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                      aria-hidden="true"
                    />
                    <input
                      id="riwayat-cari"
                      className="input pr-10 pl-10"
                      value={cariRiwayat}
                      onChange={(e) => setCariRiwayat(e.target.value)}
                      placeholder="Cari produk, catatan, atau admin…"
                    />
                    {cariRiwayat ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon absolute top-1/2 right-1 -translate-y-1/2"
                        onClick={() => setCariRiwayat('')}
                        aria-label="Hapus pencarian riwayat"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="riwayat-jenis">
                    Jenis
                  </label>
                  <select
                    id="riwayat-jenis"
                    className="input"
                    value={filterRiwayat}
                    onChange={(e) => setFilterRiwayat(e.target.value as FilterRiwayat)}
                  >
                    <option value="semua">Semua jenis</option>
                    {URUTAN_RIWAYAT.map((j) => (
                      <option key={j} value={j}>
                        {META_RIWAYAT[j].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
                <span>
                  Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(riwayatTampil.length)}</span> dari{' '}
                  <span className="tnum text-[var(--color-ink)]">{angka(semuaRiwayat.length)}</span> catatan
                </span>
                {adaFilterRiwayat ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilterRiwayat}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                ) : null}
              </div>

              {riwayatTampil.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-center text-sm text-[var(--color-mute)]">
                  {semuaRiwayat.length === 0
                    ? 'Belum ada riwayat stok tercatat.'
                    : 'Tidak ada riwayat yang cocok dengan pencarian atau filter.'}
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[1040px] text-left">
                      <thead>
                        <tr>
                          <th className="th">Waktu</th>
                          <th className="th">Keterangan</th>
                          <th className="th">Jenis</th>
                          <th className="th">Sebelum</th>
                          <th className="th">Sesudah</th>
                          <th className="th">Admin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {riwayatTampil.map((baris) => {
                          const meta = META_RIWAYAT[baris.jenis]
                          return (
                            <tr key={baris.log.id} className="row-hover">
                              <td className="td whitespace-nowrap text-[var(--color-mute)]">
                                {tanggalJam(baris.log.created_at)}
                              </td>
                              <td className="td">
                                <div className="font-medium">{baris.log.keterangan}</div>
                                {baris.detail.map((teks, index) => (
                                  <div key={index} className="mt-0.5 text-xs text-[var(--color-mute)]">
                                    {teks}
                                  </div>
                                ))}
                              </td>
                              <td className="td">
                                <Badge tone={meta.tone}>{meta.label}</Badge>
                              </td>
                              <td className="tnum td whitespace-nowrap">{baris.sebelum}</td>
                              <td className="tnum td whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
                                  <ArrowRight size={13} className="text-[var(--color-dim)]" aria-hidden="true" />
                                  {baris.sesudah}
                                </span>
                              </td>
                              <td className="td whitespace-nowrap text-[var(--color-mute)]">{baris.log.admin}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="space-y-3 md:hidden">
                    {riwayatTampil.map((baris) => {
                      const meta = META_RIWAYAT[baris.jenis]
                      return (
                        <article
                          key={baris.log.id}
                          className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium">{baris.log.keterangan}</div>
                              <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                                {tanggalJam(baris.log.created_at)} · {baris.log.admin}
                              </div>
                            </div>
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </div>
                          {baris.detail.length > 0 ? (
                            <div className="mt-2 space-y-0.5 text-xs text-[var(--color-mute)]">
                              {baris.detail.map((teks, index) => (
                                <div key={index}>{teks}</div>
                              ))}
                            </div>
                          ) : null}
                          <div className="tnum mt-3 grid grid-cols-2 gap-2 border-t border-[var(--color-line)] pt-3 text-xs">
                            <div>
                              <div className="text-[var(--color-dim)]">Sebelum</div>
                              <div className="mt-0.5 text-[var(--color-mute)]">{baris.sebelum}</div>
                            </div>
                            <div>
                              <div className="text-[var(--color-dim)]">Sesudah</div>
                              <div className="mt-0.5 inline-flex items-center gap-1.5">
                                <ArrowRight size={12} aria-hidden="true" />
                                {baris.sesudah}
                              </div>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </>
              )}
            </section>

            <Modal
              open={target !== null}
              onClose={tutupModal}
              title={judulModal}
              desc={target ? `${target.nama} · ${target.merek}` : undefined}
            >
              {target ? (
                <>
                  {formAlert ? <Alert message={formAlert.teks} ok={formAlert.ok} /> : null}
                  <div className="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                      <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Fisik</div>
                      <div className="tnum mt-1 font-semibold">
                        {qtyFmt(target.jumlah_fisik)}{' '}
                        <span className="text-xs font-normal text-[var(--color-mute)]">{target.satuan}</span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                      <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Ditahan</div>
                      <div className="tnum mt-1 font-semibold">{qtyFmt(target.jumlah_ditahan)}</div>
                    </div>
                    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                      <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Tersedia</div>
                      <div className={cn('tnum mt-1 font-semibold', warnaTersedia(target))}>
                        {qtyFmt(target.tersedia)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                      <div className="text-[11px] tracking-wider text-[var(--color-dim)] uppercase">Minimum</div>
                      <div className="tnum mt-1 font-semibold">{qtyFmt(target.stok_minimum)}</div>
                    </div>
                  </div>

                  <form onSubmit={kirim} className="space-y-4" noValidate>
                    {mode === 'masuk' ? (
                      <>
                        <div>
                          <label className="label" htmlFor="stok-jenis">
                            Jenis stok
                          </label>
                          <select
                            id="stok-jenis"
                            className="input"
                            value={jenisMasuk}
                            onChange={(e) => setJenisMasuk(e.target.value as JenisMasuk)}
                            disabled={memproses}
                          >
                            <option value="masuk">Masuk</option>
                            <option value="retur">Retur</option>
                          </select>
                        </div>
                        <div>
                          <label className="label" htmlFor="stok-jumlah">
                            Jumlah {jenisMasuk === 'retur' ? 'retur' : 'masuk'}
                          </label>
                          <input
                            id="stok-jumlah"
                            type="number"
                            min={0}
                            step={0.001}
                            inputMode="decimal"
                            className="input tnum"
                            value={jumlah}
                            onChange={(e) => setJumlah(e.target.value)}
                            placeholder="Contoh: 10"
                            disabled={memproses}
                          />
                          <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                            Harus lebih dari 0 dan paling banyak 3 angka desimal.
                          </p>
                        </div>
                        <div>
                          <label className="label" htmlFor="stok-catatan-masuk">
                            Catatan (opsional)
                          </label>
                          <input
                            id="stok-catatan-masuk"
                            className="input"
                            value={catatan}
                            onChange={(e) => setCatatan(e.target.value)}
                            placeholder="Contoh: Restok dari distributor"
                            maxLength={500}
                            disabled={memproses}
                          />
                        </div>
                      </>
                    ) : null}

                    {mode === 'opname' ? (
                      <>
                        <div>
                          <label className="label" htmlFor="stok-fisik">
                            Jumlah fisik hasil hitung
                          </label>
                          <input
                            id="stok-fisik"
                            type="number"
                            min={0}
                            step={0.001}
                            inputMode="decimal"
                            className="input tnum"
                            value={jumlahHitung}
                            onChange={(e) => setJumlahHitung(e.target.value)}
                            disabled={memproses}
                          />
                          <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                            Isi jumlah fisik sebenarnya. Minimal 0 dan tidak boleh di bawah stok ditahan.
                          </p>
                        </div>
                        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[var(--color-mute)]">Selisih stok</span>
                            {deltaOpname === null ? (
                              <span className="text-xs text-[var(--color-dim)]">Masukkan jumlah hitung</span>
                            ) : (
                              <span
                                className={cn(
                                  'tnum font-semibold',
                                  deltaOpname > 0
                                    ? 'text-[var(--color-positive)]'
                                    : deltaOpname < 0
                                      ? 'text-[var(--color-coral)]'
                                      : 'text-[var(--color-mute)]',
                                )}
                              >
                                {deltaOpname > 0 ? '+' : ''}
                                {qtyFmt(deltaOpname)} {target.satuan}
                              </span>
                            )}
                          </div>
                          <div className="tnum mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-mute)]">
                            <span>{qtyFmt(target.jumlah_fisik)}</span>
                            <ArrowRight size={13} aria-hidden="true" />
                            <span className="text-[var(--color-ink)]">
                              {hitungAngka === null ? '—' : qtyFmt(hitungAngka)}
                            </span>
                            <span>fisik</span>
                            {tersediaSetelah !== null ? (
                              <>
                                <span className="text-[var(--color-dim)]">·</span>
                                <span>tersedia setelah {qtyFmt(tersediaSetelah)}</span>
                              </>
                            ) : null}
                          </div>
                          {diBawahDitahan ? (
                            <div className="mt-2 flex items-start gap-2 text-xs text-[var(--color-amber)]">
                              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                              <span>
                                Jumlah hitung tidak boleh di bawah stok ditahan ({qtyFmt(target.jumlah_ditahan)}{' '}
                                {target.satuan}).
                              </span>
                            </div>
                          ) : null}
                        </div>
                        <div>
                          <label className="label" htmlFor="stok-alasan">
                            Alasan opname
                          </label>
                          <input
                            id="stok-alasan"
                            className="input"
                            value={alasan}
                            onChange={(e) => setAlasan(e.target.value)}
                            placeholder="Contoh: Selisih hitung fisik"
                            maxLength={500}
                            disabled={memproses}
                          />
                        </div>
                      </>
                    ) : null}

                    {mode === 'minimum' ? (
                      <div>
                        <label className="label" htmlFor="stok-minimum">
                          Stok minimum
                        </label>
                        <input
                          id="stok-minimum"
                          type="number"
                          min={0}
                          step={0.001}
                          inputMode="decimal"
                          className="input tnum"
                          value={minimum}
                          onChange={(e) => setMinimum(e.target.value)}
                          disabled={memproses}
                        />
                        <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                          Saat stok tersedia di bawah angka ini, produk ditandai hampir habis.
                        </p>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
                      <button type="button" className="btn btn-ghost" onClick={tutupModal} disabled={memproses}>
                        Batal
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={memproses}>
                        {memproses ? (
                          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                        ) : mode === 'masuk' ? (
                          <PackagePlus size={15} aria-hidden="true" />
                        ) : mode === 'opname' ? (
                          <ClipboardCheck size={15} aria-hidden="true" />
                        ) : (
                          <SlidersHorizontal size={15} aria-hidden="true" />
                        )}
                        {memproses
                          ? 'Menyimpan…'
                          : mode === 'masuk'
                            ? jenisMasuk === 'retur'
                              ? 'Simpan retur'
                              : 'Tambah stok'
                            : mode === 'opname'
                              ? 'Simpan opname'
                              : 'Simpan minimum'}
                      </button>
                    </div>
                  </form>
                </>
              ) : null}
            </Modal>
          </div>
        </>
      )}
    </>
  )
}






