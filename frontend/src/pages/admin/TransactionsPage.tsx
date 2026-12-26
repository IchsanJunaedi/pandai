import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react'
import { Alert, Badge, Empty, PageHead, Stat } from '../../components/ui'
import { getAllPages } from '../../lib/api'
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
import type { CustomerDetail, MetodeBayar, Order, OrderStatus, Pengambilan } from '../../lib/types'
import { OrderCustomer } from './shared'

type FilterStatus = 'semua' | OrderStatus
type FilterMetode = 'semua' | MetodeBayar
type FilterPengambilan = 'semua' | Pengambilan
type FilterSumber = 'semua' | Order['sumber']
type Rentang = 'semua' | 'hari_ini' | '7h' | '30h'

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

function tanggalSekarang(): Date {
  return new Date()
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
        const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        return beda !== 0 ? beda : b.id - a.id
      })
  }, [orders, petaPelanggan, cari, status, metode, pengambilan, sumber, kunciRentang, hanyaCekMutasi, filterPelangganId])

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

  function muatUlang() {
    orderSumber.reload()
    pelangganSumber.reload()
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
        eyebrow="Buku transaksi"
        title="Semua pesanan"
        desc="Telusuri pesanan WhatsApp dan penjualan kasir langsung dari server, lalu buka detail untuk menindaklanjuti."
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
            <Link to="/admin/persetujuan" className="btn btn-ghost">
              Antrean tindakan
            </Link>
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

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Stat label="Total order" value={angka(ringkas.semua)} sub="Seluruh riwayat transaksi" />
            <Stat label="Aktif" value={angka(ringkas.aktif)} tone="sky" sub="Bukan draf, selesai, atau batal" />
            <Stat label="Selesai" value={angka(ringkas.selesai)} tone="lime" sub="Pesanan tuntas" />
            <Stat label="Batal" value={angka(ringkas.batal)} tone="coral" sub="Dibatalkan atau ditolak" />
            <Stat
              label="Nilai order aktif & selesai"
              value={rupiah(ringkas.nilai)}
              tone="amber"
              sub="Akumulasi total order aktif dan selesai"
            />
          </div>

          <div className="card mt-5 mb-5 p-4">
            <div>
              <label className="label" htmlFor="transaksi-cari">
                Cari transaksi
              </label>
              <div className="relative">
                <Search
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                  aria-hidden="true"
                />
                <input
                  id="transaksi-cari"
                  className="input pr-10 pl-10"
                  placeholder="Cari ID order, nama pelanggan, atau nomor WA…"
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

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div>
                <label className="label" htmlFor="transaksi-status">
                  Status pesanan
                </label>
                <select
                  id="transaksi-status"
                  className="input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as FilterStatus)}
                >
                  <option value="semua">Semua status</option>
                  {ORDER_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {ORDER_STATUS[s].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="transaksi-metode">
                  Metode bayar
                </label>
                <select
                  id="transaksi-metode"
                  className="input"
                  value={metode}
                  onChange={(e) => setMetode(e.target.value as FilterMetode)}
                >
                  <option value="semua">Semua metode</option>
                  {METODE_URUTAN.map((m) => (
                    <option key={m} value={m}>
                      {METODE[m]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="transaksi-pengambilan">
                  Pengambilan
                </label>
                <select
                  id="transaksi-pengambilan"
                  className="input"
                  value={pengambilan}
                  onChange={(e) => setPengambilan(e.target.value as FilterPengambilan)}
                >
                  <option value="semua">Semua pengambilan</option>
                  {PENGAMBILAN_URUTAN.map((p) => (
                    <option key={p} value={p}>
                      {PENGAMBILAN[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="transaksi-sumber">
                  Sumber pesanan
                </label>
                <select
                  id="transaksi-sumber"
                  className="input"
                  value={sumber}
                  onChange={(e) => setSumber(e.target.value as FilterSumber)}
                >
                  <option value="semua">Semua sumber</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="kasir">Kasir</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="transaksi-rentang">
                  Rentang tanggal
                </label>
                <select
                  id="transaksi-rentang"
                  className="input"
                  value={rentang}
                  onChange={(e) => setRentang(e.target.value as Rentang)}
                >
                  {RENTANG_URUTAN.map((r) => (
                    <option key={r} value={r}>
                      {RENTANG_LABEL[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="label">Penanda</span>
                <label
                  htmlFor="transaksi-cek-mutasi"
                  className="flex min-h-[43px] cursor-pointer items-center gap-2 rounded-[14px] border border-[var(--color-line2)] bg-[rgba(255,255,255,.035)] px-3.5 text-sm"
                >
                  <input
                    id="transaksi-cek-mutasi"
                    type="checkbox"
                    className="size-4 accent-[var(--color-lime)]"
                    checked={hanyaCekMutasi}
                    onChange={(e) => setHanyaCekMutasi(e.target.checked)}
                  />
                  <AlertTriangle size={14} className="shrink-0 text-[var(--color-amber)]" aria-hidden="true" />
                  <span>Perlu cek mutasi</span>
                </label>
              </div>
            </div>

            {filterPelangganId !== null ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="chip chip-on">
                  Pelanggan: {pelangganFilter?.nama?.trim() || `#${filterPelangganId}`}
                  {pelangganFilter?.nomor_wa ? ` · ${pelangganFilter.nomor_wa}` : ''}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={hapusFilterPelanggan}>
                  <X size={14} aria-hidden="true" /> Hapus filter pelanggan
                </button>
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
              <span>
                Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
                <span className="tnum text-[var(--color-ink)]">{angka(orders.length)}</span> transaksi
              </span>
              {adaFilter ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset filter
                </button>
              ) : null}
            </div>
          </div>

          {hasil.length === 0 ? (
            <Empty
              title={orders.length === 0 ? 'Belum ada transaksi' : 'Tidak ada transaksi yang cocok'}
              desc={
                orders.length === 0
                  ? 'Pesanan dari WhatsApp dan penjualan kasir akan muncul di sini.'
                  : 'Coba kata kunci lain atau longgarkan filter status, metode, pengambilan, sumber, rentang tanggal, dan penanda.'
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
                        <th className="th" style={{ textAlign: 'right' }}>
                          Total
                        </th>
                        <th className="th">Sumber</th>
                        <th className="th">Waktu</th>
                        <th className="th" style={{ textAlign: 'right' }}>
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {hasil.map((order) => {
                        const customer =
                          order.customer_id !== null ? petaPelanggan.get(order.customer_id) : undefined
                        return (
                          <tr key={order.id} className="row-hover">
                            <td className="td">
                              <OrderCustomer order={order} customer={customer} />
                            </td>
                            <td className="tnum td text-right font-semibold whitespace-nowrap">
                              {rupiah(order.total)}
                            </td>
                            <td className="td">
                              <div className="flex flex-col items-start gap-1.5">
                                <Badge tone={order.sumber === 'kasir' ? 'lime' : 'sky'}>
                                  {SUMBER_LABEL[order.sumber]}
                                </Badge>
                                {order.perlu_cek_mutasi ? (
                                  <Badge tone="amber">
                                    <AlertTriangle size={11} aria-hidden="true" /> Perlu cek mutasi
                                  </Badge>
                                ) : null}
                              </div>
                            </td>
                            <td className="td whitespace-nowrap text-[var(--color-mute)]">
                              {tanggalJam(order.created_at)}
                            </td>
                            <td className="td text-right">
                              <Link
                                to={`/admin/transaksi/${order.id}`}
                                className="btn btn-ghost btn-sm"
                                aria-label={`Buka detail transaksi #${order.id}`}
                              >
                                Detail <ChevronRight size={15} aria-hidden="true" />
                              </Link>
                            </td>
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
                    <article key={order.id} className="card p-4">
                      <OrderCustomer order={order} customer={customer} />
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <Badge tone={order.sumber === 'kasir' ? 'lime' : 'sky'}>
                          {SUMBER_LABEL[order.sumber]}
                        </Badge>
                        {order.perlu_cek_mutasi ? (
                          <Badge tone="amber">
                            <AlertTriangle size={11} aria-hidden="true" /> Perlu cek mutasi
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3">
                        <span className="text-xs text-[var(--color-mute)]">{tanggalJam(order.created_at)}</span>
                        <div className="flex items-center gap-2">
                          <span className="tnum text-base font-semibold">{rupiah(order.total)}</span>
                          <Link
                            to={`/admin/transaksi/${order.id}`}
                            className="btn btn-ghost btn-sm"
                            aria-label={`Buka detail transaksi #${order.id}`}
                          >
                            Buka <ArrowRight size={14} aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}
