import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  Minus,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react'
import { Alert, Badge, Modal, PageHead, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import { angka, hariKey, jam, qtyFmt, rupiah, tanggalJam } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { HasilKasir, Order, Product } from '../../lib/types'
import { OrderStatusBadge, StockBadge } from './shared'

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
  const { refreshRingkasan } = usePandai()
  const produkSumber = useAsyncData<Product[]>(() => getAllPages<Product>('/produk'), [])
  const orderSumber = useAsyncData<Order[]>(() => getAllPages<Order>('/orders'), [])
  const { loading: menjual, jalankan: jalankanJual } = useActionLoading()

  const [cari, setCari] = useState('')
  const [kategori, setKategori] = useState('semua')
  const [cart, setCart] = useState<Record<number, number>>({})
  const [draftQty, setDraftQty] = useState<Record<number, string>>({})
  const [uang, setUang] = useState('')
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [receipt, setReceipt] = useState<HasilKasir | null>(null)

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
  const total = subtotalNilai

  const uangNilai = useMemo(() => {
    const bersih = uang.trim()
    if (!/^\d+$/.test(bersih)) return null
    const nilai = Number(bersih)
    if (!Number.isSafeInteger(nilai) || nilai > MAKS_UANG) return null
    return nilai
  }, [uang])

  const uangCukup = uangNilai !== null && items.length > 0 && uangNilai >= total
  const kembalian = uangCukup ? uangNilai - total : 0
  const bisaKirim = items.length > 0 && uangCukup && !menjual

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
  } else if (uang.trim() === '') {
    pesanBantuan = 'Isi uang diterima minimal sebesar total tagihan.'
  } else if (uangNilai === null) {
    pesanBantuan = 'Uang diterima harus berupa bilangan bulat yang valid.'
  } else if (uangNilai < total) {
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
    setNotice(null)
  }

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (menjual) return
    if (items.length === 0) {
      setNotice({ teks: 'Keranjang masih kosong. Tambahkan produk terlebih dahulu.', ok: false })
      return
    }
    if (uangNilai === null) {
      setNotice({ teks: 'Uang diterima harus berupa bilangan bulat yang valid.', ok: false })
      return
    }
    if (uangNilai < total) {
      setNotice({ teks: `Uang diterima kurang ${rupiah(total - uangNilai)}.`, ok: false })
      return
    }
    setNotice(null)
    try {
      const hasil = await jalankanJual(() =>
        api.post<HasilKasir>('/kasir/penjualan', { items, uang_diterima: uangNilai }),
      )
      setReceipt(hasil)
      setCart({})
      setDraftQty({})
      setUang('')
      produkSumber.reload()
      orderSumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setNotice({ teks: pesanError(galat), ok: false })
    }
  }

  return (
    <>
      <PageHead
        eyebrow="Kasir toko"
        title="Kasir penjualan"
        desc="Catat penjualan tunai langsung di toko dari katalog produk nyata. Transaksi kasir selesai seketika dan stok langsung terpotong."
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
            <Link to="/admin/transaksi" className="btn btn-ghost">
              <Receipt size={16} aria-hidden="true" /> Semua transaksi
            </Link>
          </>
        }
      />

      <section className="card mb-5 p-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(124,140,255,.2)] bg-[rgba(124,140,255,.1)] text-[var(--color-lime)]">
            <Info size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="display text-lg font-semibold">Penjualan langsung di toko</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
              Transaksi kasir langsung selesai, dibayar tunai di toko, dan stok fisik langsung dipotong dari stok
              tersedia. Nota dihitung otomatis oleh backend.
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--color-mute)]">
              <span className="chip">
                <CheckCircle2 size={13} className="text-[var(--color-positive)]" aria-hidden="true" /> Langsung selesai
              </span>
              <span className="chip">
                <Banknote size={13} className="text-[var(--color-amber)]" aria-hidden="true" /> Bayar di toko
              </span>
              <span className="chip">
                <Package size={13} className="text-[var(--color-sky)]" aria-hidden="true" /> Stok fisik dipotong
              </span>
              <span className="chip">
                <Receipt size={13} className="text-[var(--color-violet)]" aria-hidden="true" /> Nota dari backend
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <section className="card p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="display text-xl font-semibold">Katalog produk</h2>
              <p className="mt-1 text-sm text-[var(--color-mute)]">
                Hanya produk aktif. Stok yang ditampilkan adalah stok tersedia setelah pesanan lain ditahan.
              </p>
            </div>
            <Badge tone="neutral">{memuatProduk ? 'Memuat…' : `${angka(katalog.length)} produk`}</Badge>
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
              <select
                id="kasir-kategori"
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

          {adaFilter ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-mute)]">
              <span>
                Filter aktif · <span className="tnum text-[var(--color-ink)]">{angka(katalog.length)}</span> produk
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
                    <article
                      key={p.id}
                      className="flex flex-col rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold">{p.nama}</h3>
                          <p className="mt-0.5 truncate text-xs text-[var(--color-mute)]">
                            {p.merek} · {p.kategori}
                          </p>
                        </div>
                        <StockBadge product={p} />
                      </div>
                      <div className="mt-3 flex items-baseline justify-between gap-2">
                        <span className="tnum text-base font-semibold">{rupiah(p.harga)}</span>
                        <span className="text-xs text-[var(--color-mute)]">/ {p.satuan}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                        <span
                          className={
                            habis
                              ? 'text-[var(--color-coral)]'
                              : stock < p.stok_minimum
                                ? 'text-[var(--color-amber)]'
                                : 'text-[var(--color-mute)]'
                          }
                        >
                          Stok tersedia <span className="tnum">{qtyFmt(stock)}</span> {p.satuan}
                        </span>
                        {diKeranjang > 0 ? (
                          <span className="tnum text-[var(--color-lime)]">
                            {qtyFmt(diKeranjang)} di keranjang
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className={cn('btn btn-sm mt-3 w-full justify-center', habis ? 'btn-outline' : 'btn-primary')}
                        disabled={habis || maksimal || menjual}
                        onClick={() => tambah(p)}
                        aria-label={
                          habis
                            ? `${p.nama} ${p.merek} stok habis`
                            : `Tambah ${p.nama} ${p.merek} ke keranjang`
                        }
                      >
                        {habis ? (
                          'Stok habis'
                        ) : maksimal ? (
                          'Jumlah maksimal'
                        ) : (
                          <>
                            <Plus size={14} aria-hidden="true" /> Tambah ke keranjang
                          </>
                        )}
                      </button>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <section className="card p-5">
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
              Keranjang masih kosong. Pilih produk dari katalog untuk mulai transaksi.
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
                          {product.merek} · {rupiah(product.harga)} / {product.satuan}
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
              {uang.trim() === '' ? (
                <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                  Masukkan uang tunai yang diterima dari pembeli dalam rupiah bulat.
                </p>
              ) : uangNilai === null ? (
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

            <div className="space-y-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-mute)]">Subtotal</span>
                <span className="tnum">{rupiah(subtotalNilai)}</span>
              </div>
              <div className="flex justify-between gap-3 border-t border-[var(--color-line)] pt-2.5 text-base font-semibold">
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
                  {items.length > 0 ? `Selesaikan transaksi · ${rupiah(total)}` : 'Selesaikan transaksi'}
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
                ? 'Transaksi kasir terbaru dari server'
                : `${angka(kasirHariIni.total)} transaksi kasir hari ini · menampilkan ${angka(kasirHariIni.terbaru.length)} terbaru`}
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
                    {jam(order.created_at)} · kasir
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
        desc={receipt ? `Order #${receipt.id} · selesai` : undefined}
      >
        {receipt ? (
          <>
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-[rgba(79,209,161,.24)] bg-[rgba(79,209,161,.08)] p-4">
              <CheckCircle2 size={24} className="shrink-0 text-[var(--color-positive)]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="mono text-lg font-semibold">Order #{receipt.id}</div>
                <div className="text-xs text-[var(--color-mute)]">
                  Selesai · {tanggalJam(receipt.created_at)}
                </div>
              </div>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[var(--color-mute)]">Total belanja</dt>
                <dd className="tnum font-semibold">{rupiah(receipt.total)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[var(--color-mute)]">Kembalian</dt>
                <dd className="tnum font-semibold text-[var(--color-positive)]">{rupiah(receipt.kembalian)}</dd>
              </div>
            </dl>
            <div className="mt-4">
              <div className="label">Nota</div>
              <pre className="scroll-thin max-h-80 overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                {receipt.nota}
              </pre>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={transaksiBaru} autoFocus>
                Transaksi baru
              </button>
              <Link to={`/admin/transaksi/${receipt.id}`} className="btn btn-primary">
                Lihat detail transaksi <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  )
}
