import { Link } from 'react-router-dom'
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
