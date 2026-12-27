import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CornerDownLeft,
  Loader2,
  Package,
  Receipt,
  Search,
  Users,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { getAllPages } from '../lib/api'
import { ORDER_STATUS, rupiah, waTampil } from '../lib/format'
import type { CustomerDetail, Order, Product } from '../lib/types'

export interface PalettePage {
  to: string
  label: string
  group: string
  icon: LucideIcon
}

interface PaletteResult {
  key: string
  kind: 'nav' | 'order' | 'customer' | 'product'
  title: string
  subtitle?: string
  meta?: string
  to: string
  Icon: LucideIcon
}

interface DataCari {
  orders: Order[]
  customers: CustomerDetail[]
  products: Product[]
}

const KELOMPOK: { kind: PaletteResult['kind']; label: string }[] = [
  { kind: 'nav', label: 'Navigasi' },
  { kind: 'order', label: 'Order' },
  { kind: 'customer', label: 'Pelanggan' },
  { kind: 'product', label: 'Produk' },
]

export function CommandPalette({
  open,
  onClose,
  pages,
}: {
  open: boolean
  onClose: () => void
  pages: PalettePage[]
}) {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [kueri, setKueri] = useState('')
  const [aktif, setAktif] = useState(0)
  const [data, setData] = useState<DataCari | null>(null)
  const [memuatData, setMemuatData] = useState(false)

  useEffect(() => {
    if (!open) return
    setKueri('')
    setAktif(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open || data) return
    let aktifFetch = true
    setMemuatData(true)
    Promise.all([
      getAllPages<Order>('/orders'),
      getAllPages<CustomerDetail>('/pelanggan'),
      getAllPages<Product>('/produk'),
    ])
      .then(([orders, customers, products]) => {
        if (aktifFetch) setData({ orders, customers, products })
      })
      .catch(() => {
        if (aktifFetch) setData({ orders: [], customers: [], products: [] })
      })
      .finally(() => {
        if (aktifFetch) setMemuatData(false)
      })
    return () => {
      aktifFetch = false
    }
  }, [open, data])

  const hasil = useMemo<PaletteResult[]>(() => {
    const q = kueri.trim().toLowerCase()
    const qDigit = q.replace(/[^0-9]/g, '')
    const cocok = (...nilai: (string | null | undefined)[]) =>
      !q || nilai.some((item) => (item ?? '').toLowerCase().includes(q)) ||
      (qDigit.length >= 2 && nilai.some((item) => (item ?? '').replace(/[^0-9]/g, '').includes(qDigit)))

    const navigasi: PaletteResult[] = pages
      .filter((page) => cocok(page.label, page.group, page.to))
      .slice(0, q ? 8 : 12)
      .map((page) => ({
        key: `nav-${page.to}`,
        kind: 'nav',
        title: page.label,
        subtitle: page.group,
        to: page.to,
        Icon: page.icon,
      }))

    if (!q || !data) return navigasi

    const petaPelanggan = new Map(data.customers.map((item) => [item.id, item]))
    const orders: PaletteResult[] = data.orders
      .filter((order) => {
        const customer = order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
        return cocok(`#${order.id}`, String(order.id), customer?.nama, customer?.nomor_wa, ORDER_STATUS[order.status].label)
      })
      .slice(0, 5)
      .map((order) => {
        const customer = order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
        const nama = customer?.nama?.trim() || (customer ? waTampil(customer.nomor_wa) : 'Pembeli kasir')
        return {
          key: `order-${order.id}`,
          kind: 'order' as const,
          title: `Order #${order.id} · ${nama}`,
          subtitle: ORDER_STATUS[order.status].label,
          meta: rupiah(order.total),
          to: `/admin/transaksi/${order.id}`,
          Icon: Receipt,
        }
      })

    const customers: PaletteResult[] = data.customers
      .filter((item) => cocok(item.nama, item.nomor_wa, item.alamat))
      .slice(0, 5)
      .map((item) => ({
        key: `customer-${item.id}`,
        kind: 'customer' as const,
        title: item.nama?.trim() || waTampil(item.nomor_wa),
        subtitle: waTampil(item.nomor_wa),
        meta: item.tunggakan > 0 ? `Tunggakan ${rupiah(item.tunggakan)}` : `${item.jumlah_order} order`,
        to: `/admin/chat?pelanggan=${item.id}`,
        Icon: Users,
      }))

    const products: PaletteResult[] = data.products
      .filter((item) => cocok(item.nama, item.merek, item.kategori))
      .slice(0, 5)
      .map((item) => ({
        key: `product-${item.id}`,
        kind: 'product' as const,
        title: item.nama,
        subtitle: `${item.merek} · ${item.kategori}`,
        meta: rupiah(item.harga),
        to: '/admin/barang',
        Icon: Package,
      }))

    return [...navigasi, ...orders, ...customers, ...products]
  }, [pages, kueri, data])

  useEffect(() => {
    setAktif(0)
  }, [kueri, data])

  if (!open) return null

  function pilih(result: PaletteResult) {
    onClose()
    navigate(result.to)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAktif((prev) => (hasil.length === 0 ? 0 : (prev + 1) % hasil.length))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAktif((prev) => (hasil.length === 0 ? 0 : (prev - 1 + hasil.length) % hasil.length))
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const terpilih = hasil[aktif]
      if (terpilih) pilih(terpilih)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] overflow-y-auto bg-[var(--overlay-bg)] px-4 pt-[10vh] pb-8 backdrop-blur-sm"
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        className="pop mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--color-line2)] bg-[var(--color-panel)] shadow-[0_30px_80px_-24px_rgba(0,0,0,.95)]"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Pencarian perintah"
      >
        <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-4 py-3">
          <Search size={17} className="shrink-0 text-[var(--color-dim)]" aria-hidden="true" />
          <input
            ref={inputRef}
            className="w-full bg-transparent text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-dim)]"
            placeholder="Cari menu, order, pelanggan, produk, atau aksi…"
            value={kueri}
            onChange={(e) => setKueri(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Kata kunci pencarian"
            autoComplete="off"
          />
          {memuatData ? <Loader2 size={14} className="animate-spin text-[var(--color-dim)]" aria-hidden="true" /> : null}
          <kbd className="hidden shrink-0 rounded-md border border-[var(--color-line2)] bg-[var(--color-panel2)] px-1.5 py-0.5 text-[10px] text-[var(--color-dim)] sm:inline">
            Esc
          </kbd>
          <button
            type="button"
            className="btn btn-ghost btn-icon size-7 shrink-0 sm:hidden"
            onClick={onClose}
            aria-label="Tutup pencarian"
          >
            <X size={14} />
          </button>
        </div>

        <div className="scroll-thin max-h-[56vh] overflow-y-auto p-2">
          {hasil.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[var(--color-mute)]">
              Tidak ditemukan hasil untuk “{kueri}”.
            </div>
          ) : (
            KELOMPOK.map((kelompok) => {
              const itemKelompok = hasil.filter((item) => item.kind === kelompok.kind)
              if (itemKelompok.length === 0) return null
              return (
                <div key={kelompok.kind} className="mb-1.5">
                  <div className="px-3 pt-2 pb-1 text-[10px] font-semibold tracking-[0.14em] text-[var(--color-dim)] uppercase">
                    {kelompok.label}
                  </div>
                  {itemKelompok.map((item) => {
                    const indeksHasil = hasil.indexOf(item)
                    const aktifItem = indeksHasil === aktif
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={
                          aktifItem
                            ? 'flex w-full items-center gap-3 rounded-lg border border-[rgba(124,140,255,.22)] bg-[rgba(124,140,255,.12)] px-3 py-2.5 text-left'
                            : 'flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left hover:bg-[var(--surface-hover)]'
                        }
                        onMouseEnter={() => setAktif(indeksHasil)}
                        onClick={() => pilih(item)}
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-mute)]">
                          <item.Icon size={15} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-[var(--color-ink)]">
                            {item.title}
                          </span>
                          {item.subtitle ? (
                            <span className="block truncate text-[11.5px] text-[var(--color-mute)]">
                              {item.subtitle}
                            </span>
                          ) : null}
                        </span>
                        {item.meta ? (
                          <span className="hidden shrink-0 text-[11px] text-[var(--color-dim)] sm:inline">{item.meta}</span>
                        ) : null}
                        <ArrowRight
                          size={14}
                          className={aktifItem ? 'shrink-0 text-[var(--color-lime)]' : 'shrink-0 text-[var(--color-dim)]'}
                          aria-hidden="true"
                        />
                      </button>
                    )
                  })}
                </div>
              )
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-line)] px-4 py-2.5 text-[10.5px] text-[var(--color-dim)]">
          <span className="inline-flex items-center gap-3">
            <span><kbd className="rounded border border-[var(--color-line)] px-1">↑</kbd> <kbd className="rounded border border-[var(--color-line)] px-1">↓</kbd> navigasi</span>
            <span className="inline-flex items-center gap-1"><CornerDownLeft size={11} /> buka</span>
          </span>
          <span>Pencarian data admin</span>
        </div>
      </div>
    </div>
  )
}
