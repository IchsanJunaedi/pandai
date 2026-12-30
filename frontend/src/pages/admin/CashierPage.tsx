import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  FileText,
  Loader2,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from '../../components/ikon'
import { Alert, Badge, Modal, PageHead, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import { angka, hariKey, jam, qtyFmt, rupiah, tanggalJam, waTampil } from '../../lib/format'
import { useActionLoading, useAsyncData, useKunciTransaksi } from '../../lib/hooks'
import { cetakNotaPdf, cetakStrukThermal, type DataNotaPdf, type InfoTokoNota } from '../../lib/notaPdf'
import { usePandai } from '../../lib/store'
import type { CustomerDetail, HasilKasir, Order, OrderItem, Pengambilan, Product, TarifOngkir } from '../../lib/types'
import { OrderStatusBadge } from './shared'
import { Pilih } from '../../components/Pilih'

interface Pesan {
  teks: string
  ok: boolean
}

const SATUAN_PECAHAN = new Set(['kg', 'm3'])
const MAKS_PRODUK = 50
const MAKS_UANG = 10 ** 12

function bolehPecahan(product: Product): boolean {
  return SATUAN_PECAHAN.has(product.satuan)
}

function bulat3(nilai: number): number {
  return Math.round(nilai * 1000) / 1000
}

function stokTersedia(product: Product): number {
  return Math.max(0, bulat3(product.tersedia))
}

function batasQty(product: Product): number {
  const stok = stokTersedia(product)
  if (bolehPecahan(product)) return stok
  return Math.floor(stok)
}

function formatQtyInput(nilai: number): string {
  return Number.isInteger(nilai) ? String(nilai) : String(bulat3(nilai))
}

function tanggalSekarang(): Date {
  return new Date()
}

function subtotalItem(qty: number, harga: number): number {
  return Math.floor((Math.round(qty * 1000) * harga + 500) / 1000)
}

function parseQty(raw: string, pecahan: boolean): number | null {
  const bersih = raw.trim().replace(',', '.')
  if (bersih === '') return null
  if (pecahan) {
    if (!/^\d+(\.\d{0,3})?$/.test(bersih)) return null
  } else if (!/^\d+$/.test(bersih)) {
    return null
  }
  const nilai = Number(bersih)
  return Number.isFinite(nilai) ? nilai : null
}

export default function CashierPage() {
  const { user, refreshRingkasan } = usePandai()
  const produkSumber = useAsyncData<Product[]>(() => getAllPages<Product>('/produk'), [])
  const orderSumber = useAsyncData<Order[]>(() => getAllPages<Order>('/orders'), [])
  const pelangganSumber = useAsyncData<CustomerDetail[]>(() => getAllPages<CustomerDetail>('/pelanggan'), [])
  const ongkirSumber = useAsyncData<TarifOngkir>(() => api.get<TarifOngkir>('/ongkir'), [])
  const tokoSumber = useAsyncData<InfoTokoNota>(() => api.get<InfoTokoNota>('/publik/beranda'), [])
  const { loading: menjual, jalankan: jalankanJual } = useActionLoading()

  const [cari, setCari] = useState('')
  const [kategori, setKategori] = useState('semua')
  const [cart, setCart] = useState<Record<number, number>>({})
  const [draftQty, setDraftQty] = useState<Record<number, string>>({})
  const [pengambilan, setPengambilan] = useState<Pengambilan>('ambil')
  const [caraBayar, setCaraBayar] = useState<'toko' | 'transfer'>('toko')
  const [pakaiDp, setPakaiDp] = useState(false)
  const [uang, setUang] = useState('')
  const [dpInput, setDpInput] = useState('')
  const [ongkirInput, setOngkirInput] = useState('')
  const [alamat, setAlamat] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [namaCustomer, setNamaCustomer] = useState('')
  const [nomorWa, setNomorWa] = useState('')
  const [tampilPelangganOpsional, setTampilPelangganOpsional] = useState(false)
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [receipt, setReceipt] = useState<{
    hasil: HasilKasir
    items: OrderItem[]
    uangDiterima: number | null
    nominalDp: number | null
    pelangganNama: string | null
    pelangganWa: string | null
  } | null>(null)
  const [waKirimNota, setWaKirimNota] = useState('')
  const [mengirimNota, setMengirimNota] = useState(false)
  const [pesanNotaWa, setPesanNotaWa] = useState<Pesan | null>(null)

  useEffect(() => {
    if (!receipt) return
    const tangani = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReceipt(null)
    }
    window.addEventListener('keydown', tangani)
    return () => window.removeEventListener('keydown', tangani)
  }, [receipt])

  const produk = useMemo(() => produkSumber.data ?? [], [produkSumber.data])
  const produkAktif = useMemo(() => produk.filter((p) => p.aktif), [produk])
  const kategoriList = useMemo(
    () =>
      [...new Set(produkAktif.map((p) => p.kategori).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'id'),
      ),
    [produkAktif],
  )

  const katalog = useMemo(() => {
    const q = cari.trim().toLowerCase()
    return produkAktif
      .filter((p) => {
        if (kategori !== 'semua' && p.kategori !== kategori) return false
        if (!q) return true
        return `${p.nama} ${p.merek}`.toLowerCase().includes(q)
      })
      .sort(
        (a, b) =>
          a.nama.localeCompare(b.nama, 'id') ||
          a.merek.localeCompare(b.merek, 'id') ||
          a.id - b.id,
      )
  }, [produkAktif, cari, kategori])

  const cartRows = useMemo(() => {
    const rows: { product: Product; qty: number; stock: number; maks: number; pecahan: boolean }[] = []
    for (const p of produk) {
      if (!p.aktif) continue
      const raw = cart[p.id]
      if (raw === undefined || raw <= 0) continue
      const stock = stokTersedia(p)
      const maks = batasQty(p)
      if (maks <= 0) continue
      const pecahan = bolehPecahan(p)
      const qty = pecahan ? bulat3(Math.min(raw, maks)) : Math.floor(Math.min(raw, maks))
      if (qty <= 0) continue
      rows.push({ product: p, qty, stock, maks, pecahan })
    }
    return rows.sort(
      (a, b) =>
        a.product.nama.localeCompare(b.product.nama, 'id') ||
        a.product.merek.localeCompare(b.product.merek, 'id') ||
        a.product.id - b.product.id,
    )
  }, [cart, produk])

  const items = useMemo(
    () => cartRows.map(({ product, qty }) => ({ product_id: product.id, jumlah: qty })),
    [cartRows],
  )

  const subtotalNilai = useMemo(
    () => cartRows.reduce((total, { product, qty }) => total + subtotalItem(qty, product.harga), 0),
    [cartRows],
  )
  const ongkirBawaan = ongkirSumber.data?.dasar ?? null
  const ongkirNilai = useMemo(() => {
    if (pengambilan === 'ambil') return 0
    const bersih = ongkirInput.trim()
    if (bersih === '') return ongkirBawaan
    if (!/^\d+$/.test(bersih)) return null
    const n = Number(bersih)
    return Number.isSafeInteger(n) && n <= MAKS_UANG ? n : null
  }, [pengambilan, ongkirInput, ongkirBawaan])

  const total = subtotalNilai + (ongkirNilai ?? 0)

  const uangNilai = useMemo(() => {
    const bersih = uang.trim()
    if (!/^\d+$/.test(bersih)) return null
    const nilai = Number(bersih)
    if (!Number.isSafeInteger(nilai) || nilai > MAKS_UANG) return null
    return nilai
  }, [uang])

  const dpNilai = useMemo(() => {
    const bersih = dpInput.trim()
    if (!/^\d+$/.test(bersih)) return null
    const nilai = Number(bersih)
    if (!Number.isSafeInteger(nilai) || nilai <= 0 || nilai > MAKS_UANG) return null
    return nilai
  }, [dpInput])

  const pelangganDipilih = useMemo(
    () => (pelangganSumber.data ?? []).find((c) => String(c.id) === customerId) ?? null,
    [pelangganSumber.data, customerId],
  )

  const uangCukup = pakaiDp || caraBayar !== 'toko' || (uangNilai !== null && items.length > 0 && uangNilai >= total)
  const dpValid = !pakaiDp || (dpNilai !== null && dpNilai > 0 && dpNilai < total)
  const kembalian = !pakaiDp && caraBayar === 'toko' && uangNilai !== null && uangNilai >= total ? uangNilai - total : 0
  const sisaDp = pakaiDp && dpNilai !== null && dpNilai < total ? total - dpNilai : 0
  const alamatValid = pengambilan === 'ambil' || alamat.trim() !== ''
  const ongkirValid = pengambilan === 'ambil' || ongkirNilai !== null
  const pelangganWajib = pakaiDp || pengambilan === 'antar'
  const pelangganValid = !pelangganWajib || customerId !== '' || nomorWa.trim() !== ''
  const perluBoxPelanggan = pelangganWajib || tampilPelangganOpsional
  const bisaKirim =
    items.length > 0 && uangCukup && dpValid && alamatValid && ongkirValid && pelangganValid && !menjual

  const hariIni = hariKey(tanggalSekarang())
  const kasirHariIni = useMemo(() => {
    const daftar = (orderSumber.data ?? [])
      .filter((order) => order.sumber === 'kasir' && hariKey(order.created_at) === hariIni)
      .sort((a, b) => {
        const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        return beda !== 0 ? beda : b.id - a.id
      })
    return { total: daftar.length, terbaru: daftar.slice(0, 5) }
  }, [orderSumber.data, hariIni])

  const memuatProduk = produkSumber.loading && produkSumber.data === null
  const memuatOrder = orderSumber.loading && orderSumber.data === null
  const galatProduk = produkSumber.error !== '' && produkSumber.data === null
  const galatOrder = orderSumber.error !== '' && orderSumber.data === null
  const sedangMemuat = produkSumber.loading || orderSumber.loading
  const adaFilter = cari.trim() !== '' || kategori !== 'semua'
  const jumlahAktif = produkAktif.length

  let pesanBantuan = ''
  if (items.length === 0) {
    pesanBantuan = 'Tambahkan minimal satu produk ke keranjang.'
  } else if (!alamatValid) {
    pesanBantuan = 'Isi alamat pengantaran terlebih dahulu.'
  } else if (!ongkirValid) {
    pesanBantuan = 'Ongkir harus berupa bilangan bulat yang valid.'
  } else if (!pelangganValid) {
    pesanBantuan =
      pengambilan === 'antar'
        ? 'Pilih pelanggan atau isi nomor WhatsApp untuk kabar pengantaran.'
        : 'Pilih pelanggan atau isi nomor WhatsApp untuk transaksi DP.'
  } else if (pakaiDp && dpInput.trim() === '') {
    pesanBantuan = 'Isi nominal DP (harus lebih dari 0 dan kurang dari total).'
  } else if (pakaiDp && !dpValid) {
    pesanBantuan = 'Nominal DP harus kurang dari total. Untuk bayar lunas, matikan opsi DP.'
  } else if (!pakaiDp && caraBayar === 'toko' && uang.trim() === '') {
    pesanBantuan = 'Isi uang diterima minimal sebesar total tagihan.'
  } else if (!pakaiDp && caraBayar === 'toko' && uangNilai === null) {
    pesanBantuan = 'Uang diterima harus berupa bilangan bulat yang valid.'
  } else if (!pakaiDp && caraBayar === 'toko' && uangNilai !== null && uangNilai < total) {
    pesanBantuan = `Uang diterima kurang ${rupiah(total - uangNilai)}.`
  }

  function muatUlang() {
    produkSumber.reload()
    orderSumber.reload()
  }

  function resetFilter() {
    setCari('')
    setKategori('semua')
  }

  function hapusDraft(productId: number) {
    setDraftQty((prev) => {
      if (!(productId in prev)) return prev
      const next = { ...prev }
      delete next[productId]
      return next
    })
  }

  function hapus(productId: number) {
    setCart((prev) => {
      if (!(productId in prev)) return prev
      const next = { ...prev }
      delete next[productId]
      return next
    })
    hapusDraft(productId)
    setNotice(null)
  }

  function ubahQty(product: Product, qty: number) {
    hapusDraft(product.id)
    const maks = batasQty(product)
    if (maks <= 0 || !Number.isFinite(qty)) {
      hapus(product.id)
      return
    }
    const dibatasi = Math.max(0, Math.min(maks, qty))
    const clamped = bolehPecahan(product) ? bulat3(dibatasi) : Math.floor(dibatasi)
    if (clamped <= 0) {
      hapus(product.id)
      return
    }
    setNotice(null)
    setCart((prev) => ({ ...prev, [product.id]: clamped }))
  }

  function tambah(product: Product) {
    if (menjual) return
    const maks = batasQty(product)
    if (maks <= 0) return
    const row = cartRows.find((item) => item.product.id === product.id)
    if (!row && cartRows.length >= MAKS_PRODUK) {
      setNotice({ teks: `Maksimal ${MAKS_PRODUK} produk berbeda dalam satu transaksi kasir.`, ok: false })
      return
    }
    const current = row?.qty ?? 0
    const target = bolehPecahan(product) ? bulat3(current + 1) : Math.floor(current + 1)
    ubahQty(product, target)
  }

  function ubahQtyInput(product: Product, raw: string) {
    if (menjual) return
    setDraftQty((prev) => ({ ...prev, [product.id]: raw }))
    const nilai = parseQty(raw, bolehPecahan(product))
    if (nilai === null) return
    const maks = batasQty(product)
    if (maks <= 0 || nilai <= 0) {
      hapusDraft(product.id)
      setCart((prev) => {
        if (!(product.id in prev)) return prev
        const next = { ...prev }
        delete next[product.id]
        return next
      })
      setNotice(null)
      return
    }
    const clamped = bolehPecahan(product)
      ? bulat3(Math.min(nilai, maks))
      : Math.floor(Math.min(nilai, maks))
    if (clamped <= 0) {
      hapusDraft(product.id)
      setCart((prev) => {
        if (!(product.id in prev)) return prev
        const next = { ...prev }
        delete next[product.id]
        return next
      })
      return
    }
    setNotice(null)
    setCart((prev) => ({ ...prev, [product.id]: clamped }))
    if (nilai > maks) {
      setDraftQty((prev) => ({ ...prev, [product.id]: formatQtyInput(maks) }))
    }
  }

  function selesaiInput(product: Product) {
    hapusDraft(product.id)
  }

  function qtyDiKeranjang(productId: number): number {
    return cartRows.find((row) => row.product.id === productId)?.qty ?? 0
  }

  function kosongkanCart() {
    if (menjual) return
    setCart({})
    setDraftQty({})
    setNotice(null)
  }

  function isiUangPas() {
    if (items.length === 0 || menjual) return
    setUang(String(total))
    setNotice(null)
  }

  function transaksiBaru() {
    setReceipt(null)
    setCart({})
    setDraftQty({})
    setUang('')
    setDpInput('')
    setOngkirInput('')
    setAlamat('')
    setCustomerId('')
    setNamaCustomer('')
    setNomorWa('')
    setTampilPelangganOpsional(false)
    setPengambilan('ambil')
    setCaraBayar('toko')
    setPakaiDp(false)
    setWaKirimNota('')
    setPesanNotaWa(null)
    setNotice(null)
  }

  const kunciJual = useKunciTransaksi()

  function buatDataNotaReceipt(): DataNotaPdf | null {
    if (!receipt) return null
    const { hasil, nominalDp } = receipt
    return {
      orderId: hasil.id,
      createdAt: hasil.created_at,
      selesaiPada: hasil.selesai_pada,
      metodeBayar: hasil.metode_bayar,
      pengambilan: hasil.pengambilan,
      sumber: 'kasir',
      statusOrder: hasil.status,
      statusBayar: hasil.metode_bayar === 'bon' ? null : 'lunas',
      pelangganNama: receipt.pelangganNama,
      pelangganWa: receipt.pelangganWa,
      alamat: hasil.alamat,
      refMutasi: null,
      items: receipt.items,
      ongkir: hasil.ongkir,
      total: hasil.total,
      uangDiterima: receipt.uangDiterima,
      kembalian: hasil.kembalian,
      sudahDibayar: hasil.metode_bayar === 'bon' ? (nominalDp ?? 0) : null,
      sisaBon: hasil.metode_bayar === 'bon' ? Math.max(0, hasil.total - (nominalDp ?? 0)) : null,
      adminNama: user?.nama ?? null,
      toko: tokoSumber.data ?? { nama_toko: 'Toko Material' },
    }
  }

  async function kirimNotaKeWa() {
    if (!receipt || mengirimNota) return
    const tujuan = waKirimNota.trim() || receipt.pelangganWa || ''
    if (!tujuan) {
      setPesanNotaWa({ teks: 'Masukkan nomor WhatsApp tujuan terlebih dahulu.', ok: false })
      return
    }
    setMengirimNota(true)
    setPesanNotaWa(null)
    try {
      const res = await api.post<{ ok: boolean; tujuan: string }>(`/orders/${receipt.hasil.id}/nota/kirim`, {
        nomor_wa: tujuan,
      })
      setPesanNotaWa({ teks: `Nota dijadwalkan dikirim ke WhatsApp ${waTampil(res.tujuan)}.`, ok: true })
    } catch (e) {
      setPesanNotaWa({ teks: pesanError(e), ok: false })
    } finally {
      setMengirimNota(false)
    }
  }

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (menjual) return
    if (items.length === 0) {
      setNotice({ teks: 'Keranjang masih kosong. Tambahkan produk terlebih dahulu.', ok: false })
      return
    }
    if (!alamatValid) {
      setNotice({ teks: 'Alamat pengantaran wajib diisi untuk pesanan yang diantar.', ok: false })
      return
    }
    if (!ongkirValid) {
      setNotice({ teks: 'Ongkir harus berupa bilangan bulat yang valid.', ok: false })
      return
    }
    if (!pelangganValid) {
      setNotice({ teks: 'Pilih pelanggan atau isi nomor WhatsApp untuk pesanan diantar atau DP.', ok: false })
      return
    }
    if (!pakaiDp && caraBayar === 'toko') {
      if (uangNilai === null) {
        setNotice({ teks: 'Uang diterima harus berupa bilangan bulat yang valid.', ok: false })
        return
      }
      if (uangNilai < total) {
        setNotice({ teks: `Uang diterima kurang ${rupiah(total - uangNilai)}.`, ok: false })
        return
      }
    }
    if (pakaiDp && !dpValid) {
      setNotice({ teks: 'Nominal DP harus lebih dari 0 dan kurang dari total belanja.', ok: false })
      return
    }
    setNotice(null)
    const snapshotItems: OrderItem[] = cartRows.map(({ product, qty }) => ({
      product_id: product.id,
      nama: product.nama,
      merek: product.merek,
      satuan: product.satuan,
      jumlah: qty,
      harga_satuan: product.harga,
    }))
    const metodeKirim = pakaiDp ? 'bon' : caraBayar
    const payload: Record<string, unknown> = {
      items,
      metode_bayar: metodeKirim,
      pengambilan,
    }
    if (!pakaiDp && caraBayar === 'toko') payload.uang_diterima = uangNilai
    if (pakaiDp && dpNilai) payload.nominal_dp = dpNilai
    if (pengambilan === 'antar') {
      payload.alamat = alamat.trim()
      payload.ongkir = ongkirNilai
    }
    if (customerId) payload.customer_id = Number(customerId)
    if (namaCustomer.trim()) payload.nama_customer = namaCustomer.trim()
    if (nomorWa.trim()) payload.nomor_wa = nomorWa.trim()

    try {
      const hasil = await jalankanJual(() =>
        api.post<HasilKasir>('/kasir/penjualan', { ...payload, kunci: kunciJual.ambil(payload) }),
      )
      kunciJual.selesai()
      const waPel = pelangganDipilih?.nomor_wa ?? (nomorWa.trim() || null)
      const namaPel = pelangganDipilih?.nama ?? (namaCustomer.trim() || null)
      setReceipt({
        hasil,
        items: snapshotItems,
        uangDiterima: !pakaiDp && caraBayar === 'toko' ? uangNilai : null,
        nominalDp: pakaiDp ? dpNilai : null,
        pelangganNama: namaPel,
        pelangganWa: waPel,
      })
      setWaKirimNota(waPel ?? '')
      setPesanNotaWa(null)
      setCart({})
      setDraftQty({})
      setUang('')
      setDpInput('')
      setOngkirInput('')
      setAlamat('')
      produkSumber.reload()
      orderSumber.reload()
      pelangganSumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setNotice({ teks: pesanError(galat), ok: false })
    }
  }

  return (
    <>
      <PageHead
        title="Kasir penjualan"
        action={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={muatUlang}
              disabled={sedangMemuat || menjual}
            >
              {sedangMemuat ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              Muat ulang
            </button>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <section className="card min-w-0 p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 className="display text-xl font-semibold">Pilih barang</h2>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label className="label" htmlFor="kasir-cari">
                Cari produk
              </label>
              <div className="relative">
                <Search
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                  aria-hidden="true"
                />
                <input
                  id="kasir-cari"
                  className="input pr-10 pl-10"
                  placeholder="Cari nama atau merek…"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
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
            <div className="sm:w-52">
              <label className="label" htmlFor="kasir-kategori">
                Kategori
              </label>
              <Pilih
                id="kasir-kategori"
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
              >
                <option value="semua">Semua kategori</option>
                {kategoriList.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </Pilih>
            </div>
          </div>

          {adaFilter ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-mute)]">
              <span>
                Tampil: <span className="tnum text-[var(--color-ink)]">{angka(katalog.length)}</span> produk
                cocok
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
                <RotateCcw size={14} aria-hidden="true" /> Reset filter
              </button>
            </div>
          ) : null}

          {produkSumber.error && produkSumber.data !== null ? (
            <div className="mt-3">
              <Alert message={produkSumber.error} ok={false} />
            </div>
          ) : null}

          <div className="mt-4">
            {memuatProduk ? (
              <div
                role="status"
                className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-sm text-[var(--color-mute)]"
              >
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat produk…
              </div>
            ) : galatProduk ? (
              <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-4">
                <Alert message={produkSumber.error} ok={false} />
                <button type="button" className="btn btn-outline btn-sm" onClick={produkSumber.reload}>
                  <RefreshCw size={14} aria-hidden="true" /> Coba lagi
                </button>
              </div>
            ) : katalog.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-center text-sm text-[var(--color-mute)]">
                <div className="font-medium text-[var(--color-ink)]">
                  {jumlahAktif === 0 ? 'Belum ada produk aktif' : 'Produk tidak ditemukan'}
                </div>
                <p className="mt-1">Coba kata kunci lain atau reset filter kategori.</p>
                {adaFilter ? (
                  <button type="button" className="btn btn-outline btn-sm mt-3" onClick={resetFilter}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {katalog.map((p) => {
                  const stock = stokTersedia(p)
                  const maks = batasQty(p)
                  const habis = maks <= 0
                  const diKeranjang = qtyDiKeranjang(p.id)
                  const maksimal = !habis && diKeranjang >= maks
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="flex flex-col rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5 text-left transition-colors hover:border-[var(--color-line2)] hover:bg-[var(--color-panel3)] disabled:cursor-not-allowed disabled:opacity-55"
                      disabled={habis || maksimal || menjual}
                      onClick={() => tambah(p)}
                      aria-label={habis ? `${p.nama} ${p.merek} stok habis` : `Tambah ${p.nama} ${p.merek} ke keranjang`}
                    >
                      <span className="text-sm font-semibold">{p.nama}</span>
                      <span className="mt-0.5 text-xs text-[var(--color-mute)]">{p.merek}</span>
                      <span className="mt-auto pt-3">
                        <span className="tnum text-base font-semibold">{rupiah(p.harga)}</span>
                        <span className="text-xs text-[var(--color-mute)]"> / {p.satuan}</span>
                      </span>
                      <span className="mt-1 flex w-full flex-wrap justify-between gap-x-2 text-xs">
                        <span
                          className={
                            habis
                              ? 'text-[var(--color-coral)]'
                              : stock < p.stok_minimum
                                ? 'text-[var(--color-amber)]'
                                : 'text-[var(--color-mute)]'
                          }
                        >
                          {habis ? 'Stok habis' : `Stok ${qtyFmt(stock)}${stock < p.stok_minimum ? ', hampir habis' : ''}`}
                        </span>
                        {diKeranjang > 0 ? (
                          <span className="tnum text-[var(--color-lime)]">{qtyFmt(diKeranjang)} di keranjang</span>
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <section className="card min-w-0 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShoppingCart size={18} className="text-[var(--color-lime)]" aria-hidden="true" />
              <h2 className="display text-xl font-semibold">Keranjang</h2>
              <Badge tone="neutral">{cartRows.length} item</Badge>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={kosongkanCart}
              disabled={cartRows.length === 0 || menjual}
            >
              <Trash2 size={14} aria-hidden="true" /> Kosongkan
            </button>
          </div>

          {cartRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-8 text-center text-sm text-[var(--color-mute)]">
              Keranjang masih kosong. Klik barang untuk menambahkan.
            </div>
          ) : (
            <div className="space-y-2.5">
              {cartRows.map(({ product, qty, stock, maks, pecahan }) => {
                const draft = draftQty[product.id]
                const draftInvalid =
                  draft !== undefined && draft.trim() !== '' && parseQty(draft, pecahan) === null
                const nilaiInput = draft ?? formatQtyInput(qty)
                return (
                  <div
                    key={product.id}
                    className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{product.nama}</div>
                        <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                          {product.merek}, {rupiah(product.harga)} / {product.satuan}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => hapus(product.id)}
                        disabled={menjual}
                        aria-label={`Hapus ${product.nama} ${product.merek} dari keranjang`}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          className="btn btn-outline btn-icon"
                          onClick={() => ubahQty(product, qty - 1)}
                          disabled={menjual}
                          aria-label={`Kurangi jumlah ${product.nama} ${product.merek}`}
                        >
                          <Minus size={14} aria-hidden="true" />
                        </button>
                        <div className="w-20 shrink-0">
                          <label className="sr-only" htmlFor={`qty-${product.id}`}>
                            Jumlah {product.nama} {product.merek}
                          </label>
                          <input
                            id={`qty-${product.id}`}
                            type="text"
                            inputMode={pecahan ? 'decimal' : 'numeric'}
                            className={cn(
                              'input text-center',
                              draftInvalid && 'border-[rgba(255,123,123,.6)]',
                            )}
                            value={nilaiInput}
                            onChange={(e) => ubahQtyInput(product, e.target.value)}
                            onBlur={() => selesaiInput(product)}
                            disabled={menjual}
                            aria-invalid={draftInvalid}
                            aria-describedby={draftInvalid ? `qty-error-${product.id}` : undefined}
                            autoComplete="off"
                          />
                        </div>
                        <span className="text-xs text-[var(--color-mute)]">{product.satuan}</span>
                        <button
                          type="button"
                          className="btn btn-outline btn-icon"
                          onClick={() => ubahQty(product, qty + 1)}
                          disabled={menjual || qty >= maks}
                          aria-label={`Tambah jumlah ${product.nama} ${product.merek}`}
                        >
                          <Plus size={14} aria-hidden="true" />
                        </button>
                      </div>
                      <span className="tnum text-sm font-semibold">
                        {rupiah(subtotalItem(qty, product.harga))}
                      </span>
                    </div>
                    {draftInvalid ? (
                      <p id={`qty-error-${product.id}`} className="mt-1.5 text-xs text-[var(--color-coral)]">
                        Jumlah harus{' '}
                        {pecahan ? 'angka positif dengan maksimal 3 angka desimal' : 'berupa bilangan bulat'}.
                      </p>
                    ) : null}
                    <div className="mt-1.5 text-xs text-[var(--color-mute)]">
                      Stok tersedia <span className="tnum">{qtyFmt(stock)}</span> {product.satuan}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <form className="mt-5 space-y-4 border-t border-[var(--color-line)] pt-4" onSubmit={kirim} noValidate>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={cn('btn btn-sm justify-center', pengambilan === 'ambil' ? 'btn-primary' : 'btn-outline')}
                onClick={() => setPengambilan('ambil')}
                disabled={menjual}
              >
                Ambil sendiri
              </button>
              <button
                type="button"
                className={cn('btn btn-sm justify-center', pengambilan === 'antar' ? 'btn-primary' : 'btn-outline')}
                onClick={() => setPengambilan('antar')}
                disabled={menjual}
              >
                <Truck size={14} aria-hidden="true" /> Diantar
              </button>
            </div>

            <div>
              <div className="label">Metode bayar</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['toko', 'Tunai'],
                    ['transfer', 'Transfer'],
                  ] as const
                ).map(([kode, label]) => (
                  <button
                    key={kode}
                    type="button"
                    className={cn('btn btn-sm justify-center', caraBayar === kode ? 'btn-primary' : 'btn-outline')}
                    onClick={() => setCaraBayar(kode)}
                    disabled={menjual}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--color-mute)] select-none hover:text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  className="size-3.5 rounded accent-[var(--color-lime)]"
                  checked={pakaiDp}
                  onChange={(e) => {
                    setPakaiDp(e.target.checked)
                    if (!e.target.checked) setDpInput('')
                    if (notice) setNotice(null)
                  }}
                  disabled={menjual}
                />
                Bayar sebagian dulu (DP / uang muka)
              </label>
            </div>

            {pengambilan === 'antar' ? (
              <div className="space-y-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5">
                <div>
                  <label className="label" htmlFor="kasir-alamat">
                    Alamat pengantaran <span className="text-[var(--color-coral)]">*</span>
                  </label>
                  <input
                    id="kasir-alamat"
                    className="input"
                    value={alamat}
                    onChange={(e) => setAlamat(e.target.value)}
                    placeholder="Contoh: Jl. Raya Leuwisadeng No. 10"
                    disabled={menjual}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="kasir-ongkir">
                    Ongkos kirim (Rp)
                  </label>
                  <input
                    id="kasir-ongkir"
                    type="text"
                    inputMode="numeric"
                    className="input tnum"
                    value={ongkirInput}
                    onChange={(e) => setOngkirInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                    placeholder={ongkirBawaan === null ? 'Contoh: 20000' : `Kosongkan untuk ${rupiah(ongkirBawaan)}`}
                    disabled={menjual}
                  />
                </div>
              </div>
            ) : null}

            {perluBoxPelanggan ? (
              <div className="space-y-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--color-ink)]">
                    Data pelanggan{' '}
                    {pelangganWajib ? (
                      <span className="text-[var(--color-coral)]">*</span>
                    ) : (
                      <span className="font-normal text-[var(--color-mute)]">(opsional)</span>
                    )}
                  </div>
                  {!pelangganWajib ? (
                    <button
                      type="button"
                      className="text-xs text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                      onClick={() => {
                        setTampilPelangganOpsional(false)
                        setCustomerId('')
                        setNamaCustomer('')
                        setNomorWa('')
                      }}
                    >
                      Sembunyikan
                    </button>
                  ) : null}
                </div>
                <Pilih
                  value={customerId}
                  onChange={(e) => {
                    const id = e.target.value
                    setCustomerId(id)
                    const c = (pelangganSumber.data ?? []).find((x) => String(x.id) === id)
                    if (c) {
                      setNamaCustomer(c.nama ?? '')
                      setNomorWa(c.nomor_wa)
                      if (!alamat && c.alamat) setAlamat(c.alamat)
                    }
                  }}
                  disabled={menjual}
                  aria-label="Pilih pelanggan terdaftar"
                >
                  <option value="">Pembeli baru</option>
                  {(pelangganSumber.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama ? `${c.nama} (${waTampil(c.nomor_wa)})` : waTampil(c.nomor_wa)}
                      {c.limit_bon > 0 ? `, limit bon ${rupiah(c.limit_bon)}` : ''}
                    </option>
                  ))}
                </Pilih>
                {!customerId ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className="input text-sm"
                      value={namaCustomer}
                      onChange={(e) => setNamaCustomer(e.target.value)}
                      placeholder="Nama pembeli"
                      disabled={menjual}
                    />
                    <input
                      className="input text-sm"
                      value={nomorWa}
                      onChange={(e) => setNomorWa(e.target.value)}
                      placeholder={pelangganWajib ? 'No. WA wajib (628...)' : 'No. WA (628...)'}
                      disabled={menjual}
                      required={pelangganWajib}
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="text-xs font-medium text-[var(--color-mute)] underline-offset-4 hover:text-[var(--color-ink)] hover:underline"
                onClick={() => setTampilPelangganOpsional(true)}
              >
                + Tambah nama / nomor WA pembeli (opsional)
              </button>
            )}

            {pakaiDp ? (
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="kasir-dp">
                    Nominal DP ({caraBayar === 'transfer' ? 'Transfer' : 'Tunai'}){' '}
                    <span className="text-[var(--color-coral)]">*</span>
                  </label>
                  <input
                    id="kasir-dp"
                    type="text"
                    inputMode="numeric"
                    className="input tnum"
                    value={dpInput}
                    onChange={(e) => {
                      setDpInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 13))
                      if (notice) setNotice(null)
                    }}
                    placeholder="Contoh: 500000"
                    autoComplete="off"
                    disabled={menjual}
                  />
                  {dpInput.trim() !== '' && dpNilai !== null && dpNilai >= total ? (
                    <p className="mt-1.5 text-xs text-[var(--color-amber)]">
                      Nominal DP harus kurang dari total. Untuk bayar lunas, matikan opsi DP.
                    </p>
                  ) : dpNilai !== null && dpNilai < total ? (
                    <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                      Sisa tagihan <span className="tnum font-semibold text-[var(--color-ink)]">{rupiah(sisaDp)}</span>{' '}
                      akan tercatat otomatis di menu Bon &amp; Pengingat.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                      Pembayaran DP langsung masuk laporan hari ini; sisanya tercatat di Bon &amp; Pengingat.
                    </p>
                  )}
                </div>
              </div>
            ) : caraBayar === 'toko' ? (
              <div>
                <label className="label" htmlFor="kasir-uang">
                  Uang diterima <span className="text-[var(--color-coral)]">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="kasir-uang"
                    type="text"
                    inputMode="numeric"
                    className="input tnum"
                    value={uang}
                    onChange={(e) => {
                      setUang(e.target.value.replace(/[^0-9]/g, '').slice(0, 13))
                      if (notice) setNotice(null)
                    }}
                    placeholder="Contoh: 100000"
                    autoComplete="off"
                    disabled={menjual}
                    required
                    aria-required="true"
                    aria-invalid={uang.trim() !== '' && uangNilai === null}
                  />
                  <button
                    type="button"
                    className="btn btn-outline shrink-0"
                    onClick={isiUangPas}
                    disabled={items.length === 0 || menjual}
                  >
                    Uang pas
                  </button>
                </div>
                {uang.trim() === '' ? null : uangNilai === null ? (
                  <p className="mt-1.5 text-xs text-[var(--color-coral)]">
                    Nominal uang diterima tidak valid. Maksimal Rp1.000.000.000.000.
                  </p>
                ) : items.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                    Tambahkan produk untuk menghitung total tagihan.
                  </p>
                ) : uangNilai < total ? (
                  <p className="mt-1.5 text-xs text-[var(--color-amber)]">
                    Kurang {rupiah(total - uangNilai)} dari total tagihan.
                  </p>
                ) : (
                  <p className="mt-1.5 text-sm font-medium text-[var(--color-positive)]">
                    Kembalian <span className="tnum">{rupiah(kembalian)}</span>
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-lg border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5 text-xs text-[var(--color-mute)]">
                Pastikan dana transfer atau QRIS sudah masuk ke rekening toko sebelum menyelesaikan transaksi.
              </p>
            )}

            <div className="space-y-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm">
              {pengambilan === 'antar' ? (
                <>
                  <div className="flex justify-between gap-3 text-xs text-[var(--color-mute)]">
                    <span>Subtotal barang</span>
                    <span className="tnum">{rupiah(subtotalNilai)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-xs text-[var(--color-mute)]">
                    <span>Ongkos kirim</span>
                    <span className="tnum">{rupiah(ongkirNilai ?? 0)}</span>
                  </div>
                </>
              ) : null}
              <div className="flex justify-between gap-3 text-base font-semibold">
                <span>Total</span>
                <span className="tnum">{rupiah(total)}</span>
              </div>
            </div>

            <div role="alert">{notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}</div>

            <button type="submit" className="btn btn-primary btn-lg w-full justify-center" disabled={!bisaKirim}>
              {menjual ? (
                <>
                  <Loader2 size={17} className="animate-spin" aria-hidden="true" /> Memproses transaksi…
                </>
              ) : (
                <>
                  <Check size={17} aria-hidden="true" />{' '}
                  {items.length > 0 ? `Selesaikan transaksi ${rupiah(total)}` : 'Selesaikan transaksi'}
                </>
              )}
            </button>
            {!bisaKirim && !menjual ? (
              <p className="text-center text-xs text-[var(--color-mute)]">{pesanBantuan}</p>
            ) : null}
          </form>
        </section>
      </div>

      <section className="card mt-5 p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="display text-xl font-semibold">Transaksi kasir hari ini</h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              {orderSumber.data === null
                ? 'Transaksi kasir terbaru'
                : `${angka(kasirHariIni.total)} transaksi kasir hari ini, menampilkan ${angka(kasirHariIni.terbaru.length)} terbaru`}
            </p>
          </div>
          <Link to="/admin/transaksi" className="btn btn-ghost btn-sm">
            Semua transaksi
          </Link>
        </div>

        {orderSumber.error && orderSumber.data !== null ? <Alert message={orderSumber.error} ok={false} /> : null}

        {memuatOrder ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-8 text-sm text-[var(--color-mute)]"
          >
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat transaksi kasir…
          </div>
        ) : galatOrder ? (
          <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-4">
            <Alert message={orderSumber.error} ok={false} />
            <button type="button" className="btn btn-outline btn-sm" onClick={orderSumber.reload}>
              <RefreshCw size={14} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : kasirHariIni.terbaru.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-8 text-center text-sm text-[var(--color-mute)]">
            Belum ada transaksi kasir hari ini.
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {kasirHariIni.terbaru.map((order) => (
              <Link
                key={order.id}
                to={`/admin/transaksi/${order.id}`}
                className="row-hover flex items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono text-sm font-medium">Order #{order.id}</span>
                    <OrderStatusBadge order={order} />
                  </div>
                  <div className="mt-1 truncate text-xs text-[var(--color-mute)]">
                    {jam(order.created_at)}, kasir
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="tnum text-sm font-semibold">{rupiah(order.total)}</span>
                  <ChevronRight size={16} className="text-[var(--color-dim)]" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={receipt !== null}
        onClose={() => setReceipt(null)}
        title="Transaksi berhasil"
        desc={
          receipt
            ? `Order #${receipt.hasil.id}, ${receipt.hasil.pengambilan === 'antar' ? 'masuk antrean pengantaran' : 'selesai'}`
            : undefined
        }
      >
        {receipt ? (
          <>
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-[rgba(79,209,161,.24)] bg-[rgba(79,209,161,.08)] p-4">
              <CheckCircle2 size={24} className="shrink-0 text-[var(--color-positive)]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="mono text-lg font-semibold">Order #{receipt.hasil.id}</div>
                <div className="text-xs text-[var(--color-mute)]">
                  {receipt.hasil.pengambilan === 'antar' ? 'Disiapkan, tinggal jadwalkan supir' : 'Selesai'},{' '}
                  {tanggalJam(receipt.hasil.created_at)}
                </div>
              </div>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[var(--color-mute)]">Total belanja</dt>
                <dd className="tnum font-semibold">{rupiah(receipt.hasil.total)}</dd>
              </div>
              {receipt.hasil.metode_bayar === 'toko' ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--color-mute)]">Kembalian</dt>
                  <dd className="tnum font-semibold text-[var(--color-positive)]">
                    {rupiah(receipt.hasil.kembalian)}
                  </dd>
                </div>
              ) : receipt.nominalDp ? (
                <>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-mute)]">DP dibayar</dt>
                    <dd className="tnum font-semibold text-[var(--color-positive)]">
                      {rupiah(receipt.nominalDp)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-mute)]">Sisa tagihan</dt>
                    <dd className="tnum font-semibold text-[var(--color-amber)]">
                      {rupiah(Math.max(0, receipt.hasil.total - receipt.nominalDp))}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm justify-center"
                onClick={() => {
                  const d = buatDataNotaReceipt()
                  if (d) cetakNotaPdf(d)
                }}
              >
                <FileText size={14} aria-hidden="true" /> Cetak / PDF (A4)
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm justify-center"
                onClick={() => {
                  const d = buatDataNotaReceipt()
                  if (d) cetakStrukThermal(d)
                }}
              >
                <Printer size={14} aria-hidden="true" /> Struk Thermal 80mm
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
              <div className="mb-2 text-xs font-semibold text-[var(--color-ink)]">Kirim nota ke WhatsApp</div>
              <div className="flex gap-2">
                <input
                  className="input text-xs"
                  value={waKirimNota}
                  onChange={(e) => setWaKirimNota(e.target.value)}
                  placeholder="Nomor WA (mis. 62812...)"
                  disabled={mengirimNota}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm shrink-0"
                  onClick={() => void kirimNotaKeWa()}
                  disabled={mengirimNota}
                >
                  <Send size={13} aria-hidden="true" /> {mengirimNota ? 'Mengirim…' : 'Kirim WA'}
                </button>
              </div>
              {pesanNotaWa ? (
                <div className="mt-2">
                  <Alert message={pesanNotaWa.teks} ok={pesanNotaWa.ok} />
                </div>
              ) : null}
            </div>

            <div className="mt-4">
              <div className="label">Pratinjau teks nota</div>
              <pre className="scroll-thin max-h-48 overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                {receipt.hasil.nota}
              </pre>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={transaksiBaru} autoFocus>
                Transaksi baru
              </button>
              <Link to={`/admin/transaksi/${receipt.hasil.id}`} className="btn btn-primary">
                {receipt.hasil.pengambilan === 'antar' ? 'Jadwalkan supir' : 'Detail transaksi'}{' '}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  )
}
