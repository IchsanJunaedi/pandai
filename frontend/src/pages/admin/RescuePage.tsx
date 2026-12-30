import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, PackagePlus, Plus, RefreshCw } from '../../components/ikon'
import { Alert, Badge, Empty, Modal, PageHead, Ringkas, cn } from '../../components/ui'
import { Pilih } from '../../components/Pilih'
import { api, getAllPages, pesanError } from '../../lib/api'
import { angka, qtyFmt, rupiah, tanggalPendek, teksDikabari, waTampil } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  AlasanLepas,
  BarangDicari,
  BarangSisa,
  HasilStok,
  LamaTidakLaku,
  LaporanPenyelamat,
  PesananLepas,
  Product,
} from '../../lib/types'

const RENTANG = [7, 30]

type Tab = 'dicari' | 'sisa' | 'lepas'

const ALASAN: Record<AlasanLepas, string> = {
  ongkir: 'Ongkir',
  harga: 'Harga',
  beli_lain: 'Beli di tempat lain',
  belum_butuh: 'Belum butuh',
  terlalu_lama: 'Terlalu lama',
  salah_pesan: 'Salah pesan',
  lain: 'Alasan lain',
  belum_disebut: 'Tidak bilang alasannya',
  tidak_menjawab: 'Tidak menjawab',
}

interface Data {
  dicari: BarangDicari[]
  sisa: { ditawarkan: BarangSisa[]; lama_tidak_laku: LamaTidakLaku[] }
  produk: Product[]
}

/** Yang sedang dikerjakan admin di jendela kecil. */
type Aksi =
  | { jenis: 'masuk'; barang: BarangDicari }
  | { jenis: 'hubungkan'; barang: BarangDicari }
  | { jenis: 'tutup'; barang: BarangDicari }
  | { jenis: 'abaikan'; barang: BarangDicari; orang: BarangDicari['orang'][number] }
  | { jenis: 'harga'; produk: { product_id: number; harga?: number } | null }

interface PropAksi {
  aksi: Aksi
  produk: Product[]
  tutup: () => void
  selesai: (teks: string) => void
}

async function muat(): Promise<Data> {
  const [dicari, sisa, produk] = await Promise.all([
    api.get<BarangDicari[]>('/permintaan'),
    api.get<Data['sisa']>('/barang-sisa'),
    getAllPages<Product>('/produk'),
  ])
  return { dicari, sisa, produk: produk.filter((p) => p.aktif) }
}

function namaPencari(o: BarangDicari['orang'][number]): string {
  return o.nama || waTampil(o.nomor_wa)
}

function ringkasBarang(b: BarangDicari): string {
  const bagian = [`${angka(b.orang.length)} orang`]
  if (b.jumlah !== null) bagian.push(`${qtyFmt(b.jumlah)} ${b.satuan}`)
  if (b.nilai !== null) bagian.push(`kira-kira ${rupiah(b.nilai)}`)
  return bagian.join(', ')
}

const JUDUL: Record<Aksi['jenis'], string> = {
  masuk: 'Barangnya sudah datang',
  hubungkan: 'Sudah ada di toko',
  tutup: 'Tidak disediakan',
  abaikan: 'Hapus dari daftar',
  harga: 'Tawarkan barang sisa',
}

function JendelaAksi({ aksi, produk, tutup, selesai }: PropAksi) {
  const { loading, jalankan } = useActionLoading()
  const awal = aksi.jenis === 'harga' ? aksi.produk : null
  const [nilai, setNilai] = useState(awal?.harga ? String(awal.harga) : '')
  const [productId, setProductId] = useState(awal ? String(awal.product_id) : '')
  const [galat, setGalat] = useState('')
  const dipilih = produk.find((p) => String(p.id) === productId)

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading) return
    setGalat('')
    try {
      if (aksi.jenis === 'masuk') {
        const jumlah = Number(nilai.replace(',', '.'))
        if (!(jumlah > 0)) return setGalat('Isi jumlah barang yang datang.')
        const r = await jalankan(() =>
          api.post<HasilStok>('/stok/masuk', { product_id: aksi.barang.product_id, jumlah, jenis: 'masuk' }),
        )
        return selesai(`Stok ${aksi.barang.barang} bertambah.${teksDikabari(r.pelanggan_dikabari)}`)
      }
      if (aksi.jenis === 'hubungkan') {
        if (!dipilih) return setGalat('Pilih barangnya dulu.')
        const r = await jalankan(() =>
          api.post<{ dikabari: number }>(`/permintaan/${aksi.barang.id}/hubungkan`, { product_id: dipilih.id }),
        )
        return selesai(
          r.dikabari > 0
            ? `Tersimpan.${teksDikabari(r.dikabari)}`
            : 'Tersimpan. Pelanggannya otomatis dikabari begitu stoknya diisi.',
        )
      }
      if (aksi.jenis === 'tutup') {
        const r = await jalankan(() => api.post<{ dikabari: number }>(`/permintaan/${aksi.barang.id}/tutup`))
        return selesai(`${aksi.barang.barang} tidak disediakan.${teksDikabari(r.dikabari)}`)
      }
      if (aksi.jenis === 'abaikan') {
        await jalankan(() => api.post<unknown>(`/permintaan/${aksi.orang.id}/abaikan`))
        return selesai(`${namaPencari(aksi.orang)} dihapus dari daftar.`)
      }
      if (!dipilih) return setGalat('Pilih barangnya dulu.')
      const harga = Number(nilai)
      if (!Number.isInteger(harga) || harga <= 0) return setGalat('Isi harganya dengan angka saja.')
      await jalankan(() => api.post<BarangSisa>('/barang-sisa', { product_id: dipilih.id, harga }))
      return selesai(`${dipilih.nama} (${dipilih.merek}) sekarang ditawarkan ${rupiah(harga)} per ${dipilih.satuan}.`)
    } catch (e) {
      setGalat(pesanError(e))
    }
  }

  const pilihProduk = (label: string, daftar: Product[]) => (
    <div>
      <label className="label" htmlFor="penyelamat-produk">
        {label}
      </label>
      <Pilih id="penyelamat-produk" value={productId} onChange={(e) => setProductId(e.target.value)}>
        <option value="">Pilih barang</option>
        {daftar.map((p) => (
          <option key={p.id} value={p.id}>
            {`${p.nama} (${p.merek})`}
          </option>
        ))}
      </Pilih>
    </div>
  )

  const isian = (label: string, bantuan: string) => (
    <div>
      <label className="label" htmlFor="penyelamat-nilai">
        {label}
      </label>
      <input
        id="penyelamat-nilai"
        className="input tnum"
        inputMode="decimal"
        value={nilai}
        onChange={(e) => setNilai(e.target.value)}
        aria-describedby="penyelamat-bantuan"
      />
      <p id="penyelamat-bantuan" className="mt-1.5 text-xs text-[var(--color-mute)]">
        {bantuan}
      </p>
    </div>
  )

  let isi: ReactNode
  let tombol = 'Simpan'
  if (aksi.jenis === 'masuk') {
    isi = isian(`Jumlah yang datang (${aksi.barang.satuan})`, 'Pelanggan yang menunggu langsung dikabari lewat WhatsApp, urut dari yang paling dulu.')
  } else if (aksi.jenis === 'hubungkan') {
    isi = (
      <>
        {pilihProduk('Barang di toko', produk)}
        <p className="text-sm text-[var(--color-mute)]">
          Belum ada di daftar?{' '}
          <Link to="/admin/barang" className="text-[var(--color-ink)] underline underline-offset-4">
            Tambah barang dulu
          </Link>
        </p>
      </>
    )
  } else if (aksi.jenis === 'tutup') {
    tombol = 'Kabari dan tutup'
    isi = (
      <p className="text-sm">
        {angka(aksi.barang.orang.length)} pelanggan akan dikabari bahwa {aksi.barang.barang} belum bisa disediakan.
      </p>
    )
  } else if (aksi.jenis === 'abaikan') {
    tombol = 'Hapus'
    isi = <p className="text-sm">{namaPencari(aksi.orang)} tidak akan dikabari dan tidak ikut dihitung di laporan.</p>
  } else {
    isi = (
      <>
        {aksi.produk ? null : pilihProduk('Barang', produk.filter((p) => p.tersedia > 0))}
        {isian(
          dipilih ? `Harga terendah per ${dipilih.satuan}` : 'Harga terendah',
          dipilih
            ? `Harga biasa ${rupiah(dipilih.harga)}. AI memakai harga ini hanya untuk pelanggan yang butuhnya pas dengan sisa ${qtyFmt(dipilih.tersedia)} ${dipilih.satuan}.`
            : 'AI tidak pernah menawarkan di bawah harga ini.',
        )}
      </>
    )
  }

  const desc =
    aksi.jenis === 'harga' ? (dipilih ? `${dipilih.nama} (${dipilih.merek})` : undefined) : aksi.barang.barang
  return (
    <Modal open onClose={() => (loading ? undefined : tutup())} title={JUDUL[aksi.jenis]} desc={desc}>
      {galat ? <Alert message={galat} ok={false} /> : null}
      <form onSubmit={kirim} className="space-y-4" noValidate>
        {isi}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
          <button type="button" className="btn btn-ghost" onClick={tutup} disabled={loading}>
            Batal
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
            {tombol}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function KartuDicari({ b, buka }: { b: BarangDicari; buka: (a: Aksi) => void }) {
  return (
    <article className="card flex flex-col p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 font-semibold first-letter:uppercase">{b.barang}</h2>
        <Badge tone={b.product_id ? 'amber' : 'neutral'}>
          {b.product_id ? `Stok ${qtyFmt(b.tersedia ?? 0)}` : 'Belum dijual'}
        </Badge>
      </div>
      <p className="tnum mt-1 text-sm text-[var(--color-mute)]">{ringkasBarang(b)}</p>
      <ul className="mt-3 divide-y divide-[var(--color-line)] border-t border-[var(--color-line)] text-sm">
        {b.orang.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <Link to={`/admin/chat?pelanggan=${o.customer_id}`} className="block truncate font-medium hover:underline">
                {namaPencari(o)}
              </Link>
              <span className="text-xs text-[var(--color-mute)]">
                {o.belanja > 0 ? `Pernah belanja ${angka(o.belanja)} kali` : 'Belum pernah belanja'}, {tanggalPendek(o.created_at)}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="tnum font-medium">
                {qtyFmt(o.jumlah)} {o.satuan}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => buka({ jenis: 'abaikan', barang: b, orang: o })}
                aria-label={`Hapus ${namaPencari(o)} dari daftar`}
              >
                Hapus
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-3">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => buka({ jenis: 'tutup', barang: b })}>
          Tidak disediakan
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => buka({ jenis: b.product_id ? 'masuk' : 'hubungkan', barang: b })}
        >
          <PackagePlus size={14} aria-hidden="true" /> {b.product_id ? 'Barang datang' : 'Sudah ada di toko'}
        </button>
      </div>
    </article>
  )
}

function BarisSisa({ nama, rincian, children }: { nama: string; rincian: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <div className="font-medium">{nama}</div>
        <div className="tnum mt-0.5 text-xs text-[var(--color-mute)]">{rincian}</div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </li>
  )
}

function DaftarLepas({
  data,
  alasan,
  abaikan,
  sibuk,
}: {
  data: PesananLepas[]
  alasan: LaporanPenyelamat['tidak_jadi']['alasan']
  abaikan: (x: PesananLepas) => void
  sibuk: boolean
}) {
  if (data.length === 0) {
    return <Empty title="Tidak ada pesanan yang lepas" desc="Pesanan yang dibatalkan pelanggan atau tidak dibalas muncul di sini beserta alasannya." />
  }
  const terbanyak = Math.max(...alasan.map((a) => a.pesanan), 1)
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[2fr_3fr]">
      <section className="card min-w-0 p-4 md:p-5">
        <h2 className="font-semibold">Kenapa tidak jadi</h2>
        <ul className="mt-3 space-y-3 text-sm">
          {alasan.map((a) => (
            <li key={a.alasan}>
              <div className="flex justify-between gap-3">
                <span>{ALASAN[a.alasan]}</span>
                <span className="tnum shrink-0 whitespace-nowrap text-[var(--color-mute)]">
                  {angka(a.pesanan)} pesanan, {rupiah(a.nilai)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--color-panel2)]">
                <div className="h-full rounded-full bg-[var(--color-amber)]" style={{ width: `${(a.pesanan / terbanyak) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="card min-w-0 p-4 md:p-5">
        <h2 className="font-semibold">Pesanannya</h2>
        <ul className="mt-1 divide-y divide-[var(--color-line)] text-sm">
          {data.map((x) => (
            <li key={x.id} className="py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <Link to={`/admin/transaksi/${x.order_id}`} className="font-medium hover:underline">
                    {x.nama || waTampil(x.nomor_wa)}
                  </Link>
                  <div className="text-xs text-[var(--color-mute)]">
                    {x.belanja > 0 ? `Pernah belanja ${angka(x.belanja)} kali` : 'Belum pernah belanja'}
                    {x.lepas > 1 ? `, ${angka(x.lepas)} kali tidak jadi` : ''}, {tanggalPendek(x.pada)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge tone={x.alasan === 'tidak_menjawab' || x.alasan === 'belum_disebut' ? 'neutral' : 'amber'}>{ALASAN[x.alasan]}</Badge>
                  <span className="tnum font-medium">{rupiah(x.total)}</span>
                </div>
              </div>
              <p className="mt-1.5">{x.barang}</p>
              {x.kata ? <p className="mt-1 break-words text-[var(--color-mute)]">&ldquo;{x.kata}&rdquo;</p> : null}
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => abaikan(x)}
                  disabled={sibuk}
                  aria-label={`Jangan hitung pesanan ${x.order_id}`}
                >
                  Jangan dihitung
                </button>
                <Link to={`/admin/chat?pelanggan=${x.customer_id}`} className="btn btn-outline btn-sm">
                  Chat pelanggan
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export default function RescuePage() {
  const { refreshRingkasan } = usePandai()
  const [hari, setHari] = useState(7)
  const [tab, setTab] = useState<Tab>('dicari')
  const [aksi, setAksi] = useState<Aksi | null>(null)
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)
  const sumber = useAsyncData<Data>(muat, [])
  const laporan = useAsyncData<LaporanPenyelamat>(() => api.get<LaporanPenyelamat>(`/laporan-penyelamat?hari=${hari}`), [hari])
  const lepas = useAsyncData<PesananLepas[]>(() => api.get<PesananLepas[]>(`/pesanan-lepas?hari=${hari}`), [hari])
  const { loading: menghentikan, jalankan } = useActionLoading()

  function perbarui(teks: string) {
    setNotice({ teks, ok: true })
    setAksi(null)
    sumber.reload()
    laporan.reload()
    lepas.reload()
    void refreshRingkasan()
  }

  async function berhenti(x: BarangSisa) {
    try {
      await jalankan(() => api.post<unknown>(`/barang-sisa/${x.id}/berhenti`))
      perbarui(`${x.nama} (${x.merek}) kembali ke harga biasa.`)
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    }
  }

  async function abaikanLepas(x: PesananLepas) {
    try {
      await jalankan(() => api.post<unknown>(`/pesanan-lepas/${x.id}/abaikan`))
      perbarui(`Pesanan #${x.order_id} tidak ikut dihitung lagi.`)
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    }
  }

  const data = sumber.data
  const r = laporan.data
  const daftarTab: { id: Tab; label: string; jumlah: number }[] = [
    { id: 'dicari', label: 'Barang dicari', jumlah: data?.dicari.length ?? 0 },
    { id: 'sisa', label: 'Barang sisa', jumlah: data?.sisa.ditawarkan.length ?? 0 },
    { id: 'lepas', label: 'Tidak jadi', jumlah: lepas.data?.length ?? 0 },
  ]

  return (
    <>
      <PageHead
        title="Penyelamat jualan"
        action={
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih rentang hari">
            {RENTANG.map((n) => (
              <button
                key={n}
                type="button"
                className={cn('chip', hari === n && 'chip-on')}
                onClick={() => setHari(n)}
                aria-pressed={hari === n}
              >
                {n} hari terakhir
              </button>
            ))}
          </div>
        }
      />
      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {laporan.error || lepas.error ? <Alert message={laporan.error || lepas.error} ok={false} /> : null}
      {r ? (
        <Ringkas
          data={[
            { label: 'Dicari tapi tidak ada', nilai: `± ${rupiah(r.dicari.nilai)}`, awas: r.dicari.nilai > 0 },
            { label: 'Pesanan tidak jadi', nilai: rupiah(r.tidak_jadi.nilai), awas: r.tidak_jadi.nilai > 0 },
            { label: 'Dibeli setelah dikabari', nilai: rupiah(r.jadi_beli.nilai) },
            { label: 'Jadi setelah ditanya', nilai: rupiah(r.jadi_ditanya.nilai) },
            { label: 'Barang sisa terjual', nilai: rupiah(r.sisa.nilai) },
          ]}
        />
      ) : null}

      {!data ? (
        sumber.error ? (
          <div className="card p-5">
            <Alert message={sumber.error} ok={false} />
            <button type="button" className="btn btn-outline" onClick={sumber.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : (
          <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat barang…
          </div>
        )
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Pilih daftar">
            {daftarTab.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-penyelamat-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls="penyelamat-panel"
                className={cn('btn btn-sm', tab === t.id ? 'btn-primary' : 'btn-outline')}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                <span className="tnum opacity-70">{t.jumlah}</span>
              </button>
            ))}
          </div>
          <div id="penyelamat-panel" role="tabpanel" aria-labelledby={`tab-penyelamat-${tab}`}>
            {tab === 'dicari' ? (
              data.dicari.length === 0 ? (
                <Empty title="Tidak ada yang menunggu barang" desc="Pelanggan yang mencari barang kosong dan mau dikabari muncul di sini." />
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {data.dicari.map((b) => (
                    <KartuDicari key={b.id} b={b} buka={setAksi} />
                  ))}
                </div>
              )
            ) : tab === 'lepas' ? (
              <DaftarLepas
                data={lepas.data ?? []}
                alasan={r?.tidak_jadi.alasan ?? []}
                abaikan={(x) => void abaikanLepas(x)}
                sibuk={menghentikan}
              />
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="card p-4 md:p-5">
                  <div className="flex min-h-9 items-center justify-between gap-3">
                    <h2 className="font-semibold">Boleh ditawarkan AI</h2>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setAksi({ jenis: 'harga', produk: null })}>
                      <Plus size={14} aria-hidden="true" /> Pilih barang
                    </button>
                  </div>
                  {data.sisa.ditawarkan.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--color-mute)]">Belum ada barang yang dipilih.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[var(--color-line)]">
                      {data.sisa.ditawarkan.map((x) => (
                        <BarisSisa
                          key={x.id}
                          nama={`${x.nama} (${x.merek})`}
                          rincian={`Sisa ${qtyFmt(x.tersedia)} ${x.satuan}, ditawarkan ${rupiah(x.harga)}, biasanya ${rupiah(x.harga_biasa)}`}
                        >
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setAksi({ jenis: 'harga', produk: x })}>
                            Ubah harga
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void berhenti(x)} disabled={menghentikan}>
                            Berhenti
                          </button>
                        </BarisSisa>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="card p-4 md:p-5">
                  <h2 className="flex min-h-9 items-center font-semibold">Lama tidak laku</h2>
                  {data.sisa.lama_tidak_laku.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--color-mute)]">Tidak ada barang yang lama menganggur.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[var(--color-line)]">
                      {data.sisa.lama_tidak_laku.map((x) => (
                        <BarisSisa
                          key={x.product_id}
                          nama={`${x.nama} (${x.merek})`}
                          rincian={`${qtyFmt(x.tersedia)} ${x.satuan}, senilai ${rupiah(x.nilai)}. ${
                            x.terakhir_laku ? `Terakhir laku ${tanggalPendek(x.terakhir_laku)}` : 'Belum pernah laku'
                          }`}
                        >
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => setAksi({ jenis: 'harga', produk: { product_id: x.product_id } })}
                          >
                            Tawarkan
                          </button>
                        </BarisSisa>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </div>
        </>
      )}
      {aksi ? <JendelaAksi aksi={aksi} produk={data?.produk ?? []} tutup={() => setAksi(null)} selesai={perbarui} /> : null}
    </>
  )
}
