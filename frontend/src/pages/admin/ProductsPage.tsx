import { useEffect, useMemo, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import {
  ImagePlus,
  Info,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from '../../components/ikon'
import { Alert, Badge, Empty, Modal, PageHead, ProductVisual, Ringkas, cn } from '../../components/ui'
import { api, apiUpload, getAllPages, pesanError } from '../../lib/api'
import { angka, kompresGambar, qtyFmt, rupiah, statusStok } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { Product } from '../../lib/types'
import { StockBadge } from './shared'
import { Pilih } from '../../components/Pilih'

type FilterAktif = 'semua' | 'aktif' | 'nonaktif'
type FilterStok = 'semua' | 'tersedia' | 'menipis' | 'habis'

interface FormProduk {
  nama: string
  merek: string
  kategori: string
  spesifikasi: string
  kegunaan: string
  satuan: string
  harga: string
  stok_minimum: string
}

interface NilaiProduk {
  nama: string
  merek: string
  kategori: string
  spesifikasi: string
  kegunaan: string
  satuan: string
  harga: number
  stok_minimum: number
}

interface Pesan {
  teks: string
  ok: boolean
}

type HasilBaca = { ok: true; data: NilaiProduk } | { ok: false; pesan: string }

const FORM_KOSONG: FormProduk = {
  nama: '',
  merek: '',
  kategori: '',
  spesifikasi: '',
  kegunaan: '',
  satuan: '',
  harga: '',
  stok_minimum: '0',
}

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(bersih)) return null
  const nilai = Number(bersih)
  return Number.isFinite(nilai) ? nilai : null
}

function parseHarga(teks: string): number | null {
  const bersih = teks.trim()
  if (!/^\d+$/.test(bersih)) return null
  const nilai = Number(bersih)
  if (!Number.isSafeInteger(nilai) || nilai < 1 || nilai > 10 ** 12) return null
  return nilai
}

function produkKeForm(p: Product): FormProduk {
  return {
    nama: p.nama,
    merek: p.merek,
    kategori: p.kategori,
    spesifikasi: p.spesifikasi,
    kegunaan: p.kegunaan,
    satuan: p.satuan,
    harga: String(p.harga),
    stok_minimum: String(p.stok_minimum),
  }
}

function bacaForm(form: FormProduk): HasilBaca {
  const nama = form.nama.trim()
  if (!nama) return { ok: false, pesan: 'Nama produk wajib diisi.' }
  if (nama.length > 500) return { ok: false, pesan: 'Nama produk maksimal 500 karakter.' }

  const merek = form.merek.trim()
  if (!merek) return { ok: false, pesan: 'Merek wajib diisi.' }
  if (merek.length > 500) return { ok: false, pesan: 'Merek maksimal 500 karakter.' }

  const kategori = form.kategori.trim()
  if (!kategori) return { ok: false, pesan: 'Kategori wajib diisi.' }
  if (kategori.length > 500) return { ok: false, pesan: 'Kategori maksimal 500 karakter.' }

  const satuan = form.satuan.trim()
  if (!satuan) return { ok: false, pesan: 'Satuan wajib diisi.' }
  if (satuan.length > 500) return { ok: false, pesan: 'Satuan maksimal 500 karakter.' }

  const spesifikasi = form.spesifikasi.trim()
  if (spesifikasi.length > 2000) return { ok: false, pesan: 'Spesifikasi maksimal 2000 karakter.' }

  const kegunaan = form.kegunaan.trim()
  if (kegunaan.length > 2000) return { ok: false, pesan: 'Kegunaan maksimal 2000 karakter.' }

  const harga = parseHarga(form.harga)
  if (harga === null) {
    return { ok: false, pesan: 'Harga wajib berupa bilangan bulat positif minimal Rp1.' }
  }

  const stok_minimum = parseDesimal(form.stok_minimum)
  if (stok_minimum === null || stok_minimum > 10_000_000) {
    return {
      ok: false,
      pesan: 'Stok minimum harus 0 atau lebih, maksimal 10.000.000, dan paling banyak 3 angka desimal.',
    }
  }

  return {
    ok: true,
    data: { nama, merek, kategori, spesifikasi, kegunaan, satuan, harga, stok_minimum },
  }
}

function warnaTersedia(p: Product): string {
  if (p.tersedia <= 0) return 'text-[var(--color-coral)]'
  if (p.tersedia < p.stok_minimum) return 'text-[var(--color-amber)]'
  return ''
}

export default function ProductsPage() {
  const { refreshRingkasan } = usePandai()
  const sumber = useAsyncData<Product[]>(() => getAllPages<Product>('/produk'), [])
  const { loading: menyimpan, jalankan: jalankanSimpan } = useActionLoading()
  const { loading: mengubahStatus, jalankan: jalankanStatus } = useActionLoading()

  const [cari, setCari] = useState('')
  const [filterKategori, setFilterKategori] = useState('semua')
  const [filterMerek, setFilterMerek] = useState('semua')
  const [filterAktif, setFilterAktif] = useState<FilterAktif>('semua')
  const [filterStok, setFilterStok] = useState<FilterStok>('semua')
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [form, setForm] = useState<FormProduk>(FORM_KOSONG)
  const [formAlert, setFormAlert] = useState<Pesan | null>(null)
  const [fileFoto, setFileFoto] = useState<File | null>(null)
  const [previewFoto, setPreviewFoto] = useState('')
  const [hapusFoto, setHapusFoto] = useState(false)
  const [memprosesFoto, setMemprosesFoto] = useState(false)
  const [statusTargetId, setStatusTargetId] = useState<number | null>(null)

  useEffect(() => {
    if (!previewFoto) return
    return () => URL.revokeObjectURL(previewFoto)
  }, [previewFoto])

  const produk = useMemo(() => sumber.data ?? [], [sumber.data])

  const kategoriList = useMemo(
    () =>
      [...new Set(produk.map((p) => p.kategori).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id')),
    [produk],
  )
  const merekList = useMemo(
    () => [...new Set(produk.map((p) => p.merek).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id')),
    [produk],
  )

  const total = produk.length
  const aktif = produk.filter((p) => p.aktif).length
  const kritis = produk.filter((p) => statusStok(p).kritis !== null).length
  const nilaiStok = produk.reduce((t, p) => t + p.jumlah_fisik * p.harga, 0)

  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase()
    return produk
      .filter((p) => {
        if (filterKategori !== 'semua' && p.kategori !== filterKategori) return false
        if (filterMerek !== 'semua' && p.merek !== filterMerek) return false
        if (filterAktif === 'aktif' && !p.aktif) return false
        if (filterAktif === 'nonaktif' && p.aktif) return false
        if (filterStok !== 'semua') {
          const status = statusStok(p)
          if (filterStok === 'tersedia' && status.label !== 'Tersedia') return false
          if (filterStok === 'menipis' && status.kritis !== 'menipis') return false
          if (filterStok === 'habis' && status.kritis !== 'habis') return false
        }
        if (!q) return true
        return `${p.nama} ${p.merek}`.toLowerCase().includes(q)
      })
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.id - b.id)
  }, [produk, cari, filterKategori, filterMerek, filterAktif, filterStok])

  const adaFilter =
    cari.trim() !== '' ||
    filterKategori !== 'semua' ||
    filterMerek !== 'semua' ||
    filterAktif !== 'semua' ||
    filterStok !== 'semua'

  function resetFilter() {
    setCari('')
    setFilterKategori('semua')
    setFilterMerek('semua')
    setFilterAktif('semua')
    setFilterStok('semua')
  }

  function resetFotoState() {
    setFileFoto(null)
    setPreviewFoto('')
    setHapusFoto(false)
    setMemprosesFoto(false)
  }

  function bukaTambah() {
    setEditing(null)
    setForm({ ...FORM_KOSONG })
    setFormAlert(null)
    resetFotoState()
    setModalOpen(true)
  }

  function bukaEdit(p: Product) {
    setEditing(p)
    setForm(produkKeForm(p))
    setFormAlert(null)
    resetFotoState()
    setModalOpen(true)
  }

  function tutupModal() {
    if (menyimpan || memprosesFoto) return
    setModalOpen(false)
    setEditing(null)
    setFormAlert(null)
    resetFotoState()
  }

  function ubahField(kunci: keyof FormProduk, nilai: string) {
    setForm((sebelumnya) => ({ ...sebelumnya, [kunci]: nilai }))
  }

  async function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/image\/(jpeg|png|webp)/.test(file.type)) {
      setFormAlert({ teks: 'Gunakan foto JPG, PNG, atau WEBP.', ok: false })
      return
    }
    setMemprosesFoto(true)
    setFormAlert(null)
    try {
      const siap = await kompresGambar(file, 1600)
      if (siap.size > 5 * 1024 * 1024) {
        setFormAlert({ teks: 'Ukuran foto setelah kompresi masih lebih dari 5 MB.', ok: false })
        return
      }
      setFileFoto(siap)
      setPreviewFoto(URL.createObjectURL(siap))
      setHapusFoto(false)
    } catch (galat) {
      setFormAlert({ teks: galat instanceof Error ? galat.message : 'Gagal membaca file foto.', ok: false })
    } finally {
      setMemprosesFoto(false)
    }
  }

  function bersihkanFotoModal() {
    if (fileFoto) {
      setFileFoto(null)
      setPreviewFoto('')
      return
    }
    if (editing?.foto_path) {
      setHapusFoto(true)
    }
  }

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (menyimpan || memprosesFoto) return
    const baca = bacaForm(form)
    if (!baca.ok) {
      setFormAlert({ teks: baca.pesan, ok: false })
      return
    }
    setFormAlert(null)
    if (editing) {
      const data = baca.data
      const perubahan: Partial<NilaiProduk> = {}
      if (data.nama !== editing.nama.trim()) perubahan.nama = data.nama
      if (data.merek !== editing.merek.trim()) perubahan.merek = data.merek
      if (data.kategori !== editing.kategori.trim()) perubahan.kategori = data.kategori
      if (data.spesifikasi !== editing.spesifikasi.trim()) perubahan.spesifikasi = data.spesifikasi
      if (data.kegunaan !== editing.kegunaan.trim()) perubahan.kegunaan = data.kegunaan
      if (data.satuan !== editing.satuan.trim()) perubahan.satuan = data.satuan
      if (data.harga !== editing.harga) perubahan.harga = data.harga
      if (data.stok_minimum !== editing.stok_minimum) perubahan.stok_minimum = data.stok_minimum
      const adaPerubahanFoto = Boolean(fileFoto) || (hapusFoto && Boolean(editing.foto_path))
      if (Object.keys(perubahan).length === 0 && !adaPerubahanFoto) {
        setFormAlert({ teks: 'Tidak ada perubahan untuk disimpan.', ok: false })
        return
      }
      const id = editing.id
      let perubahanTeksTersimpan = false
      try {
        await jalankanSimpan(async () => {
          if (Object.keys(perubahan).length > 0) {
            await api.patch<Product>(`/produk/${id}`, perubahan)
            perubahanTeksTersimpan = true
          }
          if (fileFoto) {
            const fd = new FormData()
            fd.set('foto', fileFoto)
            await apiUpload<Product>(`/produk/${id}/foto`, fd)
          } else if (hapusFoto && editing.foto_path) {
            await api.delete<Product>(`/produk/${id}/foto`)
          }
        })
        setNotice({ teks: 'Perubahan produk berhasil disimpan.', ok: true })
        setModalOpen(false)
        setEditing(null)
        setFormAlert(null)
        resetFotoState()
        sumber.reload()
        void refreshRingkasan()
      } catch (galat) {
        if (perubahanTeksTersimpan) {
          sumber.reload()
        }
        setFormAlert({ teks: pesanError(galat), ok: false })
      }
      return
    }

    let baru: Product
    try {
      baru = await jalankanSimpan(() => api.post<Product>('/produk', baca.data))
    } catch (galat) {
      setFormAlert({ teks: pesanError(galat), ok: false })
      return
    }

    if (fileFoto) {
      try {
        const fd = new FormData()
        fd.set('foto', fileFoto)
        await jalankanSimpan(() => apiUpload<Product>(`/produk/${baru.id}/foto`, fd))
      } catch (galat) {
        setModalOpen(false)
        setEditing(null)
        setFormAlert(null)
        resetFotoState()
        sumber.reload()
        void refreshRingkasan()
        setNotice({
          teks: `Produk baru berhasil ditambahkan (stok awal 0), tetapi unggah foto gagal: ${pesanError(galat)} Ulangi lewat tombol Edit.`,
          ok: false,
        })
        return
      }
    }

    setNotice({ teks: 'Produk baru berhasil ditambahkan. Stok awal 0.', ok: true })
    setModalOpen(false)
    setEditing(null)
    setFormAlert(null)
    resetFotoState()
    sumber.reload()
    void refreshRingkasan()
  }

  async function toggleAktif(p: Product) {
    if (mengubahStatus) return
    setStatusTargetId(p.id)
    try {
      await jalankanStatus(() => api.patch<Product>(`/produk/${p.id}`, { aktif: !p.aktif }))
      setNotice({
        teks: p.aktif ? `${p.nama} berhasil dinonaktifkan.` : `${p.nama} berhasil diaktifkan.`,
        ok: true,
      })
      sumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setNotice({ teks: pesanError(galat), ok: false })
    } finally {
      setStatusTargetId(null)
    }
  }

  return (
    <>
      <PageHead
        title="Barang"
        action={
          <button
            type="button"
            className="btn btn-primary"
            onClick={bukaTambah}
            disabled={sumber.loading && !sumber.data}
          >
            <Plus size={16} aria-hidden="true" /> Tambah barang
          </button>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      {sumber.loading && !sumber.data ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat produk…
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

          <Ringkas
            data={[
              { label: 'Barang', nilai: angka(total) },
              { label: 'Aktif', nilai: angka(aktif) },
              { label: 'Stok menipis', nilai: angka(kritis), awas: kritis > 0 },
              { label: 'Nilai stok', nilai: rupiah(nilaiStok) },
            ]}
          />

          <section className="card mb-5 p-4">
            <div>
              <label className="label" htmlFor="produk-cari">
                Cari barang
              </label>
              <div className="relative">
                <Search
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                  aria-hidden="true"
                />
                <input
                  id="produk-cari"
                  className="input pr-10 pl-10"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
                  placeholder="Cari nama atau merek…"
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

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label" htmlFor="produk-filter-kategori">
                  Kategori
                </label>
                <Pilih
                  id="produk-filter-kategori"
                  value={filterKategori}
                  onChange={(e) => setFilterKategori(e.target.value)}
                >
                  <option value="semua">Semua kategori</option>
                  {kategoriList.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </Pilih>
              </div>
              <div>
                <label className="label" htmlFor="produk-filter-merek">
                  Merek
                </label>
                <Pilih
                  id="produk-filter-merek"
                  value={filterMerek}
                  onChange={(e) => setFilterMerek(e.target.value)}
                >
                  <option value="semua">Semua merek</option>
                  {merekList.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Pilih>
              </div>
              <div>
                <label className="label" htmlFor="produk-filter-aktif">
                  Status aktif
                </label>
                <Pilih
                  id="produk-filter-aktif"
                  value={filterAktif}
                  onChange={(e) => setFilterAktif(e.target.value as FilterAktif)}
                >
                  <option value="semua">Semua status</option>
                  <option value="aktif">Aktif</option>
                  <option value="nonaktif">Nonaktif</option>
                </Pilih>
              </div>
              <div>
                <label className="label" htmlFor="produk-filter-stok">
                  Status stok
                </label>
                <Pilih
                  id="produk-filter-stok"
                  value={filterStok}
                  onChange={(e) => setFilterStok(e.target.value as FilterStok)}
                >
                  <option value="semua">Semua stok</option>
                  <option value="tersedia">Tersedia</option>
                  <option value="menipis">Hampir habis</option>
                  <option value="habis">Habis</option>
                </Pilih>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
              <span>
                Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
                <span className="tnum text-[var(--color-ink)]">{angka(total)}</span> produk
              </span>
              {adaFilter ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset filter
                </button>
              ) : null}
            </div>
          </section>

          {hasil.length === 0 ? (
            <Empty
              title={total === 0 ? 'Belum ada produk' : 'Tidak ada produk yang cocok'}
              desc={
                total === 0
                  ? 'Tambahkan barang pertama untuk mulai mengelola katalog dan stok.'
                  : 'Coba kata kunci lain atau longgarkan filter kategori, merek, status, dan stok.'
              }
              action={
                total === 0 ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={bukaTambah}>
                    <Plus size={14} aria-hidden="true" /> Tambah barang
                  </button>
                ) : adaFilter ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="card hidden overflow-hidden md:block">
                <div className="overflow-x-auto p-3">
                  <table className="w-full min-w-[1180px] text-left">
                    <thead>
                      <tr>
                        <th className="th">Produk</th>
                        <th className="th">Satuan</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Harga
                        </th>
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
                          Min
                        </th>
                        <th className="th">Status</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {hasil.map((p) => (
                        <tr key={p.id} className="row-hover">
                          <td className="td">
                            <div className="flex items-center gap-3">
                              <ProductVisual kategori={p.kategori} fotoPath={p.foto_path} alt={p.nama} size="xs" />
                              <div className="min-w-0">
                                <div className="font-medium">{p.nama}</div>
                                <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                                  {p.merek}, {p.kategori}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="td whitespace-nowrap">{p.satuan}</td>
                          <td className="tnum td text-right whitespace-nowrap">{rupiah(p.harga)}</td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.jumlah_fisik)}</td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.jumlah_ditahan)}</td>
                          <td className={cn('tnum td text-right font-semibold whitespace-nowrap', warnaTersedia(p))}>
                            {qtyFmt(p.tersedia)}
                          </td>
                          <td className="tnum td text-right whitespace-nowrap">{qtyFmt(p.stok_minimum)}</td>
                          <td className="td">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StockBadge product={p} />
                              <Badge tone={p.aktif ? 'lime' : 'neutral'}>{p.aktif ? 'Aktif' : 'Nonaktif'}</Badge>
                            </div>
                          </td>
                          <td className="td">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => bukaEdit(p)}
                                aria-label={`Edit barang ${p.nama}`}
                                disabled={menyimpan}
                              >
                                <Pencil size={14} aria-hidden="true" /> Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => void toggleAktif(p)}
                                aria-label={p.aktif ? `Nonaktifkan ${p.nama}` : `Aktifkan ${p.nama}`}
                                disabled={mengubahStatus}
                              >
                                {mengubahStatus && statusTargetId === p.id ? (
                                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                                ) : p.aktif ? (
                                  <PowerOff size={14} aria-hidden="true" />
                                ) : (
                                  <Power size={14} aria-hidden="true" />
                                )}
                                {p.aktif ? 'Nonaktifkan' : 'Aktifkan'}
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
                {hasil.map((p) => (
                  <article key={p.id} className="card p-4">
                    <div className="flex items-start gap-3">
                      <ProductVisual kategori={p.kategori} fotoPath={p.foto_path} alt={p.nama} size="xs" />
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-semibold">{p.nama}</h2>
                        <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                          {p.merek}, {p.kategori}
                        </div>
                      </div>
                      <StockBadge product={p} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">{p.satuan}</Badge>
                      <Badge tone={p.aktif ? 'lime' : 'neutral'}>{p.aktif ? 'Aktif' : 'Nonaktif'}</Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                        <div className="text-[11px] text-[var(--color-dim)]">Harga</div>
                        <div className="tnum mt-1 font-semibold">{rupiah(p.harga)}</div>
                        <div className="text-[11px] text-[var(--color-mute)]">per {p.satuan}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
                        <div className="text-[11px] text-[var(--color-dim)]">Tersedia</div>
                        <div className={cn('tnum mt-1 font-semibold', warnaTersedia(p))}>
                          {qtyFmt(p.tersedia)} {p.satuan}
                        </div>
                        <div className="text-[11px] text-[var(--color-mute)]">Min {qtyFmt(p.stok_minimum)}</div>
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-2 text-center text-xs">
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] text-[var(--color-dim)]">Fisik</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.jumlah_fisik)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] text-[var(--color-dim)]">Ditahan</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.jumlah_ditahan)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] text-[var(--color-dim)]">Tersedia</div>
                        <div className={cn('tnum mt-1 font-semibold', warnaTersedia(p))}>{qtyFmt(p.tersedia)}</div>
                      </div>
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-2">
                        <div className="text-[10px] text-[var(--color-dim)]">Min</div>
                        <div className="tnum mt-1 font-semibold">{qtyFmt(p.stok_minimum)}</div>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-3">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => bukaEdit(p)}
                        aria-label={`Edit barang ${p.nama}`}
                        disabled={menyimpan}
                      >
                        <Pencil size={14} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => void toggleAktif(p)}
                        aria-label={p.aktif ? `Nonaktifkan ${p.nama}` : `Aktifkan ${p.nama}`}
                        disabled={mengubahStatus}
                      >
                        {mengubahStatus && statusTargetId === p.id ? (
                          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        ) : p.aktif ? (
                          <PowerOff size={14} aria-hidden="true" />
                        ) : (
                          <Power size={14} aria-hidden="true" />
                        )}
                        {p.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          <Modal
            open={modalOpen}
            onClose={tutupModal}
            title={editing ? 'Edit barang' : 'Tambah barang'}
            desc={
              editing
                ? `Perbarui data ${editing.nama}.`
                : 'Lengkapi data barang baru. Stok awal 0 dan diisi melalui halaman Stok.'
            }
            wide
          >
            {formAlert ? <Alert message={formAlert.teks} ok={formAlert.ok} /> : null}
            <form onSubmit={kirim} className="space-y-4" noValidate>
              {!editing ? (
                <div className="flex items-start gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-xs leading-relaxed text-[var(--color-mute)]">
                  <Info size={14} className="mt-0.5 shrink-0 text-[var(--color-sky)]" aria-hidden="true" />
                  <span>Produk baru dibuat dengan stok 0. Catat penambahan stok lewat halaman Stok.</span>
                </div>
              ) : null}
              <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5">
                <div className="label mb-2">Foto produk (opsional)</div>
                <div className="flex flex-wrap items-center gap-4">
                  {previewFoto ? (
                    <img
                      src={previewFoto}
                      alt="Pratinjau foto produk"
                      className="size-20 shrink-0 rounded-xl border border-[var(--color-line)] object-cover"
                    />
                  ) : (
                    <ProductVisual
                      kategori={form.kategori || editing?.kategori || 'barang'}
                      fotoPath={hapusFoto ? null : editing?.foto_path}
                      alt={form.nama || editing?.nama}
                      size="xs"
                      className="size-20"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="produk-form-foto"
                        className={cn(
                          'btn btn-outline btn-sm cursor-pointer',
                          (menyimpan || memprosesFoto) && 'pointer-events-none opacity-50',
                        )}
                      >
                        <ImagePlus size={14} aria-hidden="true" />
                        {memprosesFoto
                          ? 'Memproses…'
                          : previewFoto || (editing?.foto_path && !hapusFoto)
                            ? 'Ganti foto'
                            : 'Pilih foto'}
                      </label>
                      <input
                        id="produk-form-foto"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => void pilihFoto(e)}
                        disabled={menyimpan || memprosesFoto}
                      />
                      {fileFoto || (editing?.foto_path && !hapusFoto) ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={bersihkanFotoModal}
                          disabled={menyimpan || memprosesFoto}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Hapus foto
                        </button>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--color-mute)]">
                      Format JPG, PNG, atau WEBP maksimal 5 MB. Jika kosong, katalog menampilkan ikon kategori.
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-nama">
                    Nama produk
                  </label>
                  <input
                    id="produk-form-nama"
                    className="input"
                    value={form.nama}
                    onChange={(e) => ubahField('nama', e.target.value)}
                    placeholder="Contoh: Semen 40 kg"
                    maxLength={500}
                    disabled={menyimpan}
                  />
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-satuan">
                    Satuan
                  </label>
                  <input
                    id="produk-form-satuan"
                    className="input"
                    value={form.satuan}
                    onChange={(e) => ubahField('satuan', e.target.value)}
                    placeholder="Contoh: sak, m3, batang"
                    maxLength={500}
                    disabled={menyimpan}
                  />
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-merek">
                    Merek
                  </label>
                  <Pilih
                    id="produk-form-merek"
                    tambah="merek"
                    value={form.merek}
                    onChange={(e) => ubahField('merek', e.target.value)}
                    disabled={menyimpan}
                  >
                    {merekList.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </Pilih>
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-kategori">
                    Kategori
                  </label>
                  <Pilih
                    id="produk-form-kategori"
                    tambah="kategori"
                    value={form.kategori}
                    onChange={(e) => ubahField('kategori', e.target.value)}
                    disabled={menyimpan}
                  >
                    {kategoriList.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </Pilih>
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-harga">
                    Harga jual (Rp)
                  </label>
                  <input
                    id="produk-form-harga"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    className="input tnum"
                    value={form.harga}
                    onChange={(e) => ubahField('harga', e.target.value)}
                    placeholder="0"
                    disabled={menyimpan}
                  />
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor="produk-form-stok-min">
                    Stok minimum
                  </label>
                  <input
                    id="produk-form-stok-min"
                    type="number"
                    min={0}
                    step={0.001}
                    inputMode="decimal"
                    className="input tnum"
                    value={form.stok_minimum}
                    onChange={(e) => ubahField('stok_minimum', e.target.value)}
                    placeholder="0"
                    disabled={menyimpan}
                  />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label className="label" htmlFor="produk-form-spesifikasi">
                    Spesifikasi
                  </label>
                  <textarea
                    id="produk-form-spesifikasi"
                    className="input min-h-24 resize-y leading-relaxed"
                    value={form.spesifikasi}
                    onChange={(e) => ubahField('spesifikasi', e.target.value)}
                    placeholder="Keterangan teknis singkat produk"
                    maxLength={2000}
                    rows={3}
                    disabled={menyimpan}
                  />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label className="label" htmlFor="produk-form-kegunaan">
                    Kegunaan
                  </label>
                  <textarea
                    id="produk-form-kegunaan"
                    className="input min-h-24 resize-y leading-relaxed"
                    value={form.kegunaan}
                    onChange={(e) => ubahField('kegunaan', e.target.value)}
                    placeholder="Untuk pekerjaan atau kebutuhan apa produk ini"
                    maxLength={2000}
                    rows={3}
                    disabled={menyimpan}
                  />
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
                <button type="button" className="btn btn-ghost" onClick={tutupModal} disabled={menyimpan}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary" disabled={menyimpan}>
                  {menyimpan ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Save size={15} aria-hidden="true" />
                  )}
                  {menyimpan ? 'Menyimpan…' : editing ? 'Simpan perubahan' : 'Tambah barang'}
                </button>
              </div>
            </form>
          </Modal>
        </>
      )}
    </>
  )
}




