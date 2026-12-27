import { Link } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import { Badge } from '../../components/ui'
import {
  DELIVERY_STATUS,
  METODE,
  ORDER_STATUS,
  PAYMENT_STATUS,
  PENGAMBILAN,
  qtyFmt,
  rupiah,
  statusStok,
  tanggalJam,
} from '../../lib/format'
import type {
  AuditLog,
  Customer,
  Delivery,
  Order,
  OrderItem,
  OrderStatus,
  PaymentInfo,
  Product,
} from '../../lib/types'

export function OrderStatusBadge({ order }: { order: Pick<Order, 'status'> }) {
  const meta = ORDER_STATUS[order.status]
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function PaymentBadge({ payment }: { payment: PaymentInfo | null | undefined }) {
  if (!payment) return <Badge tone="neutral">Belum ada tagihan</Badge>
  const meta = PAYMENT_STATUS[payment.status]
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function DeliveryBadge({ delivery }: { delivery: Pick<Delivery, 'status'> }) {
  const meta = DELIVERY_STATUS[delivery.status]
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function StockBadge({ product }: { product: Product }) {
  const meta = statusStok(product)
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function ItemRows({ items, compact = false }: { items: OrderItem[]; compact?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[440px] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-[var(--color-dim)]">
            <th className="pb-2 font-medium">Produk</th>
            <th className="pb-2 text-right font-medium">Qty</th>
            {!compact ? <th className="pb-2 text-right font-medium">Harga</th> : null}
            <th className="pb-2 text-right font-medium">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`${item.product_id}-${item.harga_satuan}`} className="border-t border-[var(--color-line)]">
              <td className="py-2 pr-3">
                <div className="font-medium">{item.nama}</div>
                <div className="text-xs text-[var(--color-mute)]">
                  #{item.product_id} · {item.merek}
                </div>
              </td>
              <td className="tnum py-2 text-right align-top">
                {qtyFmt(item.jumlah)} {item.satuan}
              </td>
              {!compact ? <td className="tnum py-2 text-right align-top">{rupiah(item.harga_satuan)}</td> : null}
              <td className="tnum py-2 text-right align-top font-medium">
                {rupiah(item.jumlah * item.harga_satuan)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function OrderCustomer({
  order,
  customer,
}: {
  order: Pick<Order, 'id' | 'customer_id' | 'sumber' | 'status' | 'metode_bayar' | 'pengambilan'>
  customer?: Pick<Customer, 'nama' | 'nomor_wa'> | null
}) {
  const nama = customer?.nama?.trim() || (order.customer_id ? `Pelanggan #${order.customer_id}` : 'Pembeli kasir')
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <Link to={`/admin/transaksi/${order.id}`} className="font-semibold hover:text-[var(--color-lime)]">
          {nama}
        </Link>
        <div className="mt-0.5 truncate text-xs text-[var(--color-mute)]">
          Order #{order.id}
          {customer?.nomor_wa ? ` · ${customer.nomor_wa}` : order.sumber === 'kasir' ? ' · kasir' : ''}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
        <OrderStatusBadge order={order} />
        <Badge tone="neutral">{METODE[order.metode_bayar]}</Badge>
        <Badge tone="neutral">{PENGAMBILAN[order.pengambilan]}</Badge>
      </div>
    </div>
  )
}

function ringkasNilai(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

export function MiniTimeline({ riwayat, limit = 3 }: { riwayat: AuditLog[]; limit?: number }) {
  const event = riwayat.slice(-limit).reverse()
  return (
    <ol className="space-y-2">
      {event.map((item, index) => {
        const detail = ringkasNilai(item.sesudah)
        return (
          <li key={`${item.created_at}-${item.aksi}-${index}`} className="flex gap-3 text-sm">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-lime)]" />
            <div className="min-w-0">
              <div className="font-medium">{item.aksi.replace(/_/g, ' ')}</div>
              <div className="text-xs text-[var(--color-mute)]">
                {tanggalJam(item.created_at)} · {item.aktor}
              </div>
              {detail ? <div className="mt-0.5 truncate text-xs text-[var(--color-dim)]">{detail}</div> : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const TAHAP_PROGRES: { label: string; status: OrderStatus[] }[] = [
  { label: 'Draf', status: ['draf'] },
  { label: 'Persetujuan', status: ['menunggu_admin'] },
  { label: 'Pembayaran', status: ['menunggu_bayar', 'cek_bayar'] },
  { label: 'Disiapkan', status: ['disiapkan'] },
  { label: 'Pengiriman', status: ['dikirim', 'cek_bukti'] },
  { label: 'Selesai', status: ['selesai'] },
]

function indeksProgres(status: OrderStatus): number {
  if (status === 'batal') return -1
  if (status === 'draf') return 0
  if (status === 'menunggu_admin') return 1
  if (status === 'menunggu_bayar' || status === 'cek_bayar') return 2
  if (status === 'disiapkan') return 3
  if (status === 'dikirim' || status === 'cek_bukti') return 4
  return 5
}

export function OrderProgress({
  order,
  pengiriman = [],
  pembayaran,
}: {
  order: Pick<
    Order,
    | 'status'
    | 'metode_bayar'
    | 'created_at'
    | 'disetujui_pada'
    | 'siap_pada'
    | 'selesai_pada'
    | 'alasan_batal'
  >
  pengiriman?: Delivery[]
  pembayaran?: PaymentInfo | null
}) {
  if (order.status === 'batal') {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] px-3.5 py-3 text-xs text-[var(--color-coral)]">
        <X size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-semibold">Pesanan dibatalkan.</span>
          {order.alasan_batal ? ` Alasan: ${order.alasan_batal}` : ''}
        </span>
      </div>
    )
  }

  const aktif = indeksProgres(order.status)
  const kirimanTerakhir = pengiriman.length > 0 ? pengiriman[pengiriman.length - 1] : null
  const keterangan: (string | null)[] = [
    tanggalJam(order.created_at),
    order.disetujui_pada ? tanggalJam(order.disetujui_pada) : null,
    pembayaran?.lunas_pada
      ? tanggalJam(pembayaran.lunas_pada)
      : order.metode_bayar !== 'transfer'
        ? 'Tanpa transfer'
        : null,
    order.siap_pada ? tanggalJam(order.siap_pada) : null,
    kirimanTerakhir ? tanggalJam(kirimanTerakhir.jadwal) : null,
    order.selesai_pada ? tanggalJam(order.selesai_pada) : null,
  ]

  return (
    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)]/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="eyebrow">Progres pesanan</span>
        <OrderStatusBadge order={order} />
      </div>
      <div className="scroll-thin overflow-x-auto pb-1">
        <div className="relative min-w-[620px] md:min-w-0">
          <div className="absolute top-4 right-4 left-4 h-px bg-[var(--color-line)]" aria-hidden="true" />
          <ol className="relative grid auto-cols-[minmax(92px,1fr)] grid-flow-col gap-2">
            {TAHAP_PROGRES.map((tahap, index) => {
              const selesai = index < aktif || (order.status === 'selesai' && index === aktif)
              const sekarang = index === aktif && order.status !== 'selesai'
              return (
                <li key={tahap.label} className="flex min-w-0 flex-col items-center text-center">
                  <span
                    className={
                      selesai
                        ? 'grid size-8 place-items-center rounded-full border border-[var(--color-lime)] bg-[var(--color-lime)] text-[var(--color-accent-ink)]'
                        : sekarang
                          ? 'grid size-8 place-items-center rounded-full border border-[var(--color-lime)] bg-[rgba(124,140,255,.16)] text-[11px] font-semibold text-[var(--color-lime)] ring-4 ring-[rgba(124,140,255,.1)]'
                          : 'grid size-8 place-items-center rounded-full border border-[var(--color-line2)] bg-[var(--color-panel)] text-[11px] font-medium text-[var(--color-dim)]'
                    }
                    aria-current={sekarang ? 'step' : undefined}
                  >
                    {selesai ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : index + 1}
                  </span>
                  <span
                    className={
                      selesai || sekarang
                        ? 'mt-2 text-[11.5px] font-medium text-[var(--color-ink)]'
                        : 'mt-2 text-[11.5px] text-[var(--color-dim)]'
                    }
                  >
                    {tahap.label}
                  </span>
                  {keterangan[index] ? (
                    <span className="mt-0.5 max-w-[120px] truncate text-[10px] text-[var(--color-dim)]" title={keterangan[index] ?? undefined}>
                      {keterangan[index]}
                    </span>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </div>
  )
}
