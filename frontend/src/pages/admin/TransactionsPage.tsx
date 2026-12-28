import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  X,
} from '../../components/ikon'
import { Alert, Badge, Empty, PageHead, cn } from '../../components/ui'
import { api, getAllPages } from '../../lib/api'
import {
  METODE,
  ORDER_STATUS,
  ORDER_STATUS_OPTIONS,
  PENGAMBILAN,
  angka,
  hariKey,
  nomorWa,
  rupiah,
  tanggalJam,
} from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import type { CustomerDetail, MetodeBayar, Order, OrderDetail, OrderStatus, Pengambilan } from '../../lib/types'
import { DeliveryBadge, OrderCustomer, OrderProgress, OrderStatusBadge, PaymentBadge } from './shared'
import { Pilih } from '../../components/Pilih'

type FilterStatus = 'semua' | OrderStatus
type FilterMetode = 'semua' | MetodeBayar
type FilterPengambilan = 'semua' | Pengambilan
type FilterSumber = 'semua' | Order['sumber']
type Rentang = 'semua' | 'hari_ini' | '7h' | '30h'
type Urutan = 'terbaru' | 'terlama' | 'total_desc' | 'total_asc'

const RENTANG_URUTAN: Rentang[] = ['semua', 'hari_ini', '7h', '30h']

const RENTANG_LABEL: Record<Rentang, string> = {
  semua: 'Semua waktu',
  hari_ini: 'Hari ini',
  '7h': '7 hari terakhir',
  '30h': '30 hari terakhir',
}

const SUMBER_LABEL: Record<Order['sumber'], string> = {
  whatsapp: 'WhatsApp',
  kasir: 'Kasir',
}

const METODE_URUTAN = Object.keys(METODE) as MetodeBayar[]
const PENGAMBILAN_URUTAN = Object.keys(PENGAMBILAN) as Pengambilan[]

function namaPembeli(order: Order, customer?: CustomerDetail): string {
  return customer?.nama?.trim() || (order.customer_id ? `Pelanggan #${order.customer_id}` : 'Pembeli kasir')
}

function tanggalSekarang(): Date {
  return new Date()
}

function OrderDetailPanel({
  orderId,
  detail,
  loading,
  error,
  onClose,
  onReload,
}: {
  orderId: number | null
  detail: OrderDetail | null
  loading: boolean
  error: string
  onClose: () => void
  onReload: () => void
}) {
  if (orderId === null) return null
  const kirimanTerakhir = detail && detail.pengiriman.length > 0 ? detail.pengiriman[detail.pengiriman.length - 1] : null
  return (
    <>
      <button
        type="button"
        aria-label="Tutup detail transaksi"
        className="fixed inset-0 z-40 bg-[var(--overlay-bg)] backdrop-blur-sm xl:hidden"
        onClick={onClose}
      />
      <aside
        className="card-solid fixed inset-y-0 right-0 z-50 w-full max-w-md overflow-y-auto rounded-none border-l border-[var(--color-line)] p-5 xl:static xl:z-auto xl:max-h-[calc(100dvh-7rem)] xl:max-w-none xl:rounded-2xl xl:border xl:shadow-none"
        aria-label={`Detail cepat order #${orderId}`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="eyebrow mb-1">Detail cepat</div>
            <h2 className="display text-xl font-semibold">Order #{orderId}</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Tutup detail">
            <X size={16} />
          </button>
        </div>
        {loading && !detail ? (
          <div className="flex items-center gap-2 py-10 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" /> Memuat detail order...
          </div>
        ) : error && !detail ? (
          <div>
            <Alert message={error} ok={false} />
            <button type="button" className="btn btn-outline btn-sm" onClick={onReload}>
              <RefreshCw size={14} /> Coba lagi
            </button>
          </div>
        ) : detail ? (
          <>
            <OrderCustomer order={detail} customer={detail.customer} />
            <div className="mt-4">
              <OrderProgress order={detail} pengiriman={detail.pengiriman} pembayaran={detail.pembayaran} />
            </div>
            <div className="mt-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="eyebrow">Barang</span>
                <span className="text-[11px] text-[var(--color-dim)]">{detail.items.length} jenis</span>
              </div>
              <div className="space-y-2">
                {detail.items.map((item) => (
                  <div key={`${item.product_id}-${item.harga_satuan}`} className="flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{item.nama}</div>
                      <div className="text-[11px] text-[var(--color-dim)]">{item.merek}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="tnum">{item.jumlah} {item.satuan}</div>
                      <div className="tnum text-[11px] text-[var(--color-mute)]">{rupiah(item.jumlah * item.harga_satuan)}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-[var(--color-line)] pt-2.5 text-sm font-semibold">
                <span>Total</span>
                <span className="tnum">{rupiah(detail.total)}</span>
              </div>
            </div>
            <div className="mt-3 grid gap-2 text-xs">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-line)] px-3 py-2">
                <span className="text-[var(--color-mute)]">Pembayaran</span>
                <PaymentBadge payment={detail.pembayaran} />
              </div>
              {kirimanTerakhir ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-line)] px-3 py-2">
                  <span className="text-[var(--color-mute)]">Pengiriman</span>
                  <DeliveryBadge delivery={kirimanTerakhir} />
                </div>
              ) : null}
              {detail.customer?.nomor_wa ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-line)] px-3 py-2">
                  <span className="text-[var(--color-mute)]">WhatsApp</span>
                  <span className="tnum">{detail.customer.nomor_wa}</span>
                </div>
              ) : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to={`/admin/transaksi/${detail.id}`} className="btn btn-primary btn-sm">
                Buka halaman penuh <ChevronRight size={14} />
              </Link>
              {detail.customer_id !== null ? (
                <Link to={`/admin/chat?pelanggan=${detail.customer_id}`} className="btn btn-outline btn-sm">
                  Chat pelanggan
                </Link>
              ) : null}
            </div>
          </>
        ) : null}
      </aside>
    </>
  )
}

export default function TransactionsPage() {
  const orderSumber = useAsyncData<Order[]>(() => getAllPages<Order>('/orders'), [])
  const pelangganSumber = useAsyncData<CustomerDetail[]>(() => getAllPages<CustomerDetail>('/pelanggan'), [])
  const [searchParams, setSearchParams] = useSearchParams()
  const paramPelanggan = Number(searchParams.get('customer_id'))
  const filterPelangganId = Number.isInteger(paramPelanggan) && paramPelanggan > 0 ? paramPelanggan : null

  const [cari, setCari] = useState('')
  const [status, setStatus] = useState<FilterStatus>('semua')
  const [metode, setMetode] = useState<FilterMetode>('semua')
  const [pengambilan, setPengambilan] = useState<FilterPengambilan>('semua')
  const [sumber, setSumber] = useState<FilterSumber>('semua')
  const [rentang, setRentang] = useState<Rentang>('semua')
  const [hanyaCekMutasi, setHanyaCekMutasi] = useState(false)
  const [urutan, setUrutan] = useState<Urutan>('terbaru')
  const [bukaLain, setBukaLain] = useState(false)

  const paramOrder = Number(searchParams.get('order_id'))
  const detailOrderId = Number.isInteger(paramOrder) && paramOrder > 0 ? paramOrder : null
  const detailSumber = useAsyncData<OrderDetail | null>(
    () => (detailOrderId ? api.get<OrderDetail>(`/orders/${detailOrderId}`) : Promise.resolve(null)),
    [detailOrderId],
  )

  const orders = useMemo(() => orderSumber.data ?? [], [orderSumber.data])
  const pelanggan = useMemo(() => pelangganSumber.data ?? [], [pelangganSumber.data])
  const petaPelanggan = useMemo(() => {
    const peta = new Map<number, CustomerDetail>()
    for (const item of pelanggan) peta.set(item.id, item)
    return peta
  }, [pelanggan])

  const pelangganFilter = filterPelangganId !== null ? petaPelanggan.get(filterPelangganId) : undefined
  const hariIni = hariKey(tanggalSekarang())
  const kunciRentang = useMemo(() => {
    if (rentang === 'semua') return null
    if (rentang === 'hari_ini') return new Set([hariIni])
    const jumlah = rentang === '7h' ? 7 : 30
    const dasar = new Date(`${hariIni}T12:00:00`)
    const kumpulan = new Set<string>()
    for (let i = 0; i < jumlah; i += 1) {
      const d = new Date(dasar)
      d.setDate(dasar.getDate() - i)
      kumpulan.add(hariKey(d))
    }
    return kumpulan
  }, [rentang, hariIni])

  const ringkas = useMemo(() => {
    let aktif = 0
    let selesai = 0
    let batal = 0
    let nilai = 0
    for (const order of orders) {
      if (order.status === 'selesai') {
        selesai += 1
        nilai += order.total
      } else if (order.status === 'batal') {
        batal += 1
      } else if (order.status !== 'draf') {
        aktif += 1
        nilai += order.total
      }
    }
    return { semua: orders.length, aktif, selesai, batal, nilai }
  }, [orders])

  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase()
    const qAngka = q.replace(/[^0-9]/g, '')
    return orders
      .filter((order) => {
        if (filterPelangganId !== null && order.customer_id !== filterPelangganId) return false
        if (status !== 'semua' && order.status !== status) return false
        if (metode !== 'semua' && order.metode_bayar !== metode) return false
        if (pengambilan !== 'semua' && order.pengambilan !== pengambilan) return false
        if (sumber !== 'semua' && order.sumber !== sumber) return false
        if (kunciRentang && !kunciRentang.has(hariKey(order.created_at))) return false
        if (hanyaCekMutasi && !order.perlu_cek_mutasi) return false
        if (!q) return true
        const customer = order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
        const nomor = customer?.nomor_wa ?? ''
        const teks = `order #${order.id} #${order.id} ${customer?.nama ?? ''} ${nomor} ${nomorWa(nomor)}`.toLowerCase()
        if (teks.includes(q)) return true
        return qAngka.length >= 3 && nomorWa(nomor).includes(qAngka)
      })
      .sort((a, b) => {
        if (urutan === 'terlama') {
          const beda = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          return beda !== 0 ? beda : a.id - b.id
        }
        if (urutan === 'total_desc') return b.total - a.total || b.id - a.id
        if (urutan === 'total_asc') return a.total - b.total || a.id - b.id
        const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        return beda !== 0 ? beda : b.id - a.id
      })
  }, [orders, petaPelanggan, cari, status, metode, pengambilan, sumber, kunciRentang, hanyaCekMutasi, filterPelangganId, urutan])

  const memuatAwal =
    (orderSumber.loading && orderSumber.data === null) || (pelangganSumber.loading && pelangganSumber.data === null)
  const sedangMemuat = orderSumber.loading || pelangganSumber.loading
  const galatAwal =
    !memuatAwal &&
    ((orderSumber.error !== '' && orderSumber.data === null) ||
      (pelangganSumber.error !== '' && pelangganSumber.data === null))
  const adaGalatParsial =
    !memuatAwal && !galatAwal && (orderSumber.error !== '' || pelangganSumber.error !== '')
  const pesanGalat = [orderSumber.error, pelangganSumber.error].filter((pesan) => pesan !== '').join(' ')

  const jumlahLain = [metode !== 'semua', pengambilan !== 'semua', sumber !== 'semua', hanyaCekMutasi, urutan !== 'terbaru'].filter(
    Boolean,
  ).length

  const adaFilter =
    cari.trim() !== '' ||
    status !== 'semua' ||
    metode !== 'semua' ||
    pengambilan !== 'semua' ||
    sumber !== 'semua' ||
    rentang !== 'semua' ||
    hanyaCekMutasi ||
    filterPelangganId !== null

  function hapusFilterPelanggan() {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('customer_id')
        return next
      },
      { replace: true },
    )
  }

  function bukaDetail(id: number) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('order_id', String(id))
        return next
      },
      { replace: true },
    )
  }

  function tutupDetail() {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('order_id')
        return next
      },
      { replace: true },
    )
  }

  function muatUlang() {
    orderSumber.reload()
    pelangganSumber.reload()
    detailSumber.reload()
  }

  function reset() {
    setCari('')
    setStatus('semua')
    setMetode('semua')
    setPengambilan('semua')
    setSumber('semua')
    setRentang('semua')
    setHanyaCekMutasi(false)
    hapusFilterPelanggan()
  }

  return (
    <>
      <PageHead
        title="Transaksi"
        action={
          <>
            <button type="button" className="btn btn-outline" onClick={muatUlang} disabled={sedangMemuat}>
              {sedangMemuat ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              Muat ulang
            </button>
            <Link to="/admin/kasir" className="btn btn-primary">
              <ShoppingCart size={16} aria-hidden="true" /> Buka kasir
            </Link>
          </>
        }
      />

      {memuatAwal ? (
        <div
          role="status"
          className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]"
        >
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat transaksi…
        </div>
      ) : galatAwal ? (
        <div className="card p-5">
          <Alert message={pesanGalat || 'Gagal memuat data transaksi.'} ok={false} />
          <button type="button" className="btn btn-outline" onClick={muatUlang}>
            <RefreshCw size={15} aria-hidden="true" /> Coba lagi
          </button>
        </div>
      ) : (
        <>
          {adaGalatParsial ? <Alert message={pesanGalat || 'Sebagian data gagal dimuat.'} ok={false} /> : null}

          <dl
            className="card card-nada grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:flex sm:flex-wrap sm:gap-x-10"
            style={{ '--nada': 'var(--color-lime)' } as CSSProperties}
          >
            {[
              ['Pesanan', angka(ringkas.semua)],
              ['Aktif', angka(ringkas.aktif)],
              ['Selesai', angka(ringkas.selesai)],
              ['Batal', angka(ringkas.batal)],
              ['Nilai aktif dan selesai', rupiah(ringkas.nilai)],
            ].map(([label, nilai]) => (
              <div key={label} className="last:col-span-2 sm:last:ml-auto sm:last:text-right">
                <dt className="text-xs text-[var(--color-mute)]">{label}</dt>
                <dd className="tnum mt-1 text-xl font-semibold">{nilai}</dd>
              </div>
            ))}
          </dl>

          <div className="my-5">
            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
              <div className="relative col-span-2 min-w-0 sm:min-w-52 sm:flex-1">
                <Search
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                  aria-hidden="true"
                />
                <input
                  id="transaksi-cari"
                  className="input pr-10 pl-10"
                  placeholder="Cari nama, nomor WA, atau order"
                  aria-label="Cari transaksi"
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
              <Pilih
                id="transaksi-status"
                className="sm:w-40"
                aria-label="Status pesanan"
                value={status}
                onChange={(e) => setStatus(e.target.value as FilterStatus)}
              >
                <option value="semua">Semua status</option>
                {ORDER_STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {ORDER_STATUS[s].label}
                  </option>
                ))}
              </Pilih>
              <Pilih
                id="transaksi-rentang"
                className="sm:w-40"
                aria-label="Rentang tanggal"
                value={rentang}
                onChange={(e) => setRentang(e.target.value as Rentang)}
              >
                {RENTANG_URUTAN.map((r) => (
                  <option key={r} value={r}>
                    {RENTANG_LABEL[r]}
                  </option>
                ))}
              </Pilih>
              <button
                type="button"
                className="input pilih col-span-2 sm:!w-auto"
                onClick={() => setBukaLain((x) => !x)}
                aria-expanded={bukaLain}
                aria-controls="transaksi-filter-lain"
              >
                <span className="flex-1 text-left">Filter lain{jumlahLain > 0 ? ` (${jumlahLain})` : ''}</span>
                <ChevronDown size={16} className={cn('pilih-panah', bukaLain && 'rotate-180')} aria-hidden="true" />
              </button>
            </div>

            {bukaLain ? (
              <div id="transaksi-filter-lain" className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="label" htmlFor="transaksi-metode">
                    Metode bayar
                  </label>
                  <Pilih
                    id="transaksi-metode"
                    value={metode}
                    onChange={(e) => setMetode(e.target.value as FilterMetode)}
                  >
                    <option value="semua">Semua metode</option>
                    {METODE_URUTAN.map((m) => (
                      <option key={m} value={m}>
                        {METODE[m]}
                      </option>
                    ))}
                  </Pilih>
                </div>
                <div>
                  <label className="label" htmlFor="transaksi-pengambilan">
                    Pengambilan
                  </label>
                  <Pilih
                    id="transaksi-pengambilan"
                    value={pengambilan}
                    onChange={(e) => setPengambilan(e.target.value as FilterPengambilan)}
                  >
                    <option value="semua">Semua pengambilan</option>
                    {PENGAMBILAN_URUTAN.map((p) => (
                      <option key={p} value={p}>
                        {PENGAMBILAN[p]}
                      </option>
                    ))}
                  </Pilih>
                </div>
                <div>
                  <label className="label" htmlFor="transaksi-sumber">
                    Sumber pesanan
                  </label>
                  <Pilih
                    id="transaksi-sumber"
                    value={sumber}
                    onChange={(e) => setSumber(e.target.value as FilterSumber)}
                  >
                    <option value="semua">Semua sumber</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="kasir">Kasir</option>
                  </Pilih>
                </div>
                <div>
                  <label className="label" htmlFor="transaksi-urutan">
                    Urutkan
                  </label>
                  <Pilih
                    id="transaksi-urutan"
                    value={urutan}
                    onChange={(e) => setUrutan(e.target.value as Urutan)}
                  >
                    <option value="terbaru">Terbaru</option>
                    <option value="terlama">Terlama</option>
                    <option value="total_desc">Total terbesar</option>
                    <option value="total_asc">Total terkecil</option>
                  </Pilih>
                </div>
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm sm:col-span-2 lg:col-span-4">
                  <input
                    id="transaksi-cek-mutasi"
                    type="checkbox"
                    className="size-4 accent-[var(--color-lime)]"
                    checked={hanyaCekMutasi}
                    onChange={(e) => setHanyaCekMutasi(e.target.checked)}
                  />
                  Hanya yang perlu cek mutasi
                </label>
              </div>
            ) : null}

            {adaFilter ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--color-mute)]">
                {filterPelangganId !== null ? (
                  <button type="button" className="chip chip-on" onClick={hapusFilterPelanggan} aria-label="Hapus filter pelanggan">
                    Pelanggan: {pelangganFilter?.nama?.trim() || pelangganFilter?.nomor_wa || `#${filterPelangganId}`}
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
                <span>
                  <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
                  <span className="tnum text-[var(--color-ink)]">{angka(orders.length)}</span> transaksi
                </span>
                <button type="button" className="underline underline-offset-4 hover:text-[var(--color-ink)]" onClick={reset}>
                  Reset filter
                </button>
              </div>
            ) : null}
          </div>

          <div className={cn(detailOrderId !== null && 'grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]')}>
            <div className="min-w-0">
          {hasil.length === 0 ? (
            <Empty
              title={orders.length === 0 ? 'Belum ada transaksi' : 'Tidak ada transaksi yang cocok'}
              desc={
                orders.length === 0
                  ? 'Pesanan dari WhatsApp dan penjualan kasir akan muncul di sini.'
                  : 'Coba kata kunci lain atau longgarkan filternya.'
              }
              action={
                adaFilter ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={reset}>
                    <RotateCcw size={14} aria-hidden="true" /> Reset filter
                  </button>
                ) : orders.length === 0 ? (
                  <Link to="/admin/kasir" className="btn btn-primary btn-sm">
                    <ShoppingCart size={14} aria-hidden="true" /> Buka kasir
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="card hidden overflow-hidden md:block">
                <div className="overflow-x-auto p-3">
                  <table className="w-full min-w-[900px] text-left">
                    <thead>
                      <tr>
                        <th className="th">Pelanggan</th>
                        <th className="th">Status</th>
                        <th className="th">Bayar</th>
                        <th className="th">Kirim</th>
                        <th className="th">Sumber</th>
                        <th className="th">Waktu</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {hasil.map((order) => {
                        const customer =
                          order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
                        return (
                          <tr
                            key={order.id}
                            className={cn('row-hover cursor-pointer', detailOrderId === order.id && 'bg-[rgba(var(--aksen),.06)]')}
                            onClick={() => bukaDetail(order.id)}
                          >
                            <td className="td">
                              <button
                                type="button"
                                className="text-left font-semibold"
                                aria-label={`Lihat detail transaksi #${order.id}`}
                              >
                                {namaPembeli(order, customer)}
                              </button>
                              <div className="mt-0.5 text-xs whitespace-nowrap text-[var(--color-mute)]">
                                Order #{order.id}
                                {customer?.nomor_wa ? `, ${customer.nomor_wa}` : ''}
                              </div>
                            </td>
                            <td className="td">
                              <div className="flex flex-wrap gap-1.5">
                                <OrderStatusBadge order={order} />
                                {order.perlu_cek_mutasi ? <Badge tone="amber">Perlu cek mutasi</Badge> : null}
                              </div>
                            </td>
                            <td className="td whitespace-nowrap">{METODE[order.metode_bayar]}</td>
                            <td className="td whitespace-nowrap">{PENGAMBILAN[order.pengambilan]}</td>
                            <td className="td whitespace-nowrap">{SUMBER_LABEL[order.sumber]}</td>
                            <td className="td whitespace-nowrap text-[var(--color-mute)]">
                              {tanggalJam(order.created_at)}
                            </td>
                            <td className="tnum td text-right font-semibold whitespace-nowrap">{rupiah(order.total)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-3 md:hidden">
                {hasil.map((order) => {
                  const customer = order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
                  return (
                    <button
                      key={order.id}
                      type="button"
                      className="card block w-full p-4 text-left"
                      onClick={() => bukaDetail(order.id)}
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 font-semibold">{namaPembeli(order, customer)}</span>
                        <span className="tnum shrink-0 font-semibold">{rupiah(order.total)}</span>
                      </span>
                      <span className="mt-1 block text-xs text-[var(--color-mute)]">
                        Order #{order.id}, {tanggalJam(order.created_at)}
                      </span>
                      <span className="mt-1 block text-xs text-[var(--color-mute)]">
                        {SUMBER_LABEL[order.sumber]}, {METODE[order.metode_bayar]}, {PENGAMBILAN[order.pengambilan]}
                      </span>
                      <span className="mt-3 flex flex-wrap gap-1.5">
                        <OrderStatusBadge order={order} />
                        {order.perlu_cek_mutasi ? <Badge tone="amber">Perlu cek mutasi</Badge> : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
            </div>
            <OrderDetailPanel
              orderId={detailOrderId}
              detail={detailSumber.data}
              loading={detailSumber.loading}
              error={detailSumber.error}
              onClose={tutupDetail}
              onReload={detailSumber.reload}
            />
          </div>
        </>
      )}
    </>
  )
}
