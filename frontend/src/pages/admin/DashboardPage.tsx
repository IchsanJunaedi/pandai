import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Brain,
  CheckSquare,
  ClipboardList,
  FileText,
  Package,
  RefreshCw,
  Truck,
  Wallet,
} from '../../components/ikon'
import { Alert, PageHead, Stat } from '../../components/ui'
import { api, getAllPages } from '../../lib/api'
import { useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  CustomerDetail,
  Order,
  Product,
  Rekap,
  Ringkasan,
} from '../../lib/types'
import {
  angka,
  geserHari,
  hariKey,
  orderTotal,
  qtyFmt,
  rupiah,
  sisaWaktu,
  statusStok,
  tanggalPendek,
} from '../../lib/format'
import { OrderCustomer, StockBadge } from './shared'

const WARNA = ['var(--color-lime)', '#70c4ff', '#f0b35b', '#b18cff', '#ff7b7b']

interface DataDasbor {
  seri: { tanggal: string; label: string; rekap: Rekap }[]
  orders: Order[]
  customers: CustomerDetail[]
  products: Product[]
}

function rekapKosong(tanggal: string): Rekap {
  return {
    tanggal,
    penjualan: { jumlah_order: 0, total: 0, kasir: 0, whatsapp: 0, ongkir: 0 },
    uang_masuk: { transfer: 0, toko: 0, pelunasan_bon: 0, total: 0, kode_unik: 0, selisih_lain: 0 },
    refund: 0,
    bon: { baru: 0, koreksi: 0, sisa_semua: 0, lewat_jatuh_tempo: 0 },
    stok_menipis: [],
    kiriman_tertunda: [],
  }
}

export default function DashboardPage() {
  const { user, ringkasan, refreshRingkasan } = usePandai()
  const [sekarang] = useState(() => new Date())

  const data = useAsyncData<DataDasbor>(async () => {
    const tanggal = Array.from({ length: 14 }, (_, i) => hariKey(geserHari(sekarang, -(13 - i))))
    const [rekapList, orders, customers, products] = await Promise.all([
      Promise.all(
        tanggal.map(async (t) => {
          try {
            return await api.get<Rekap>(`/rekap?tanggal=${t}`)
          } catch {
            return rekapKosong(t)
          }
        }),
      ),
      getAllPages<Order>('/orders'),
      getAllPages<CustomerDetail>('/pelanggan'),
      getAllPages<Product>('/produk'),
    ])
    return {
      seri: rekapList.map((r) => ({
        tanggal: r.tanggal,
        label: tanggalPendek(r.tanggal),
        rekap: r,
      })),
      orders,
      customers,
      products,
    }
  }, [])

  async function muatUlang() {
    data.reload()
    await refreshRingkasan()
  }

  const seri = data.data?.seri ?? []
  const rekap = seri.length > 0 ? seri[seri.length - 1].rekap : rekapKosong(hariKey(sekarang))
  const orders = data.data?.orders ?? []
  const products = data.data?.products ?? []
  const petaCustomer = new Map((data.data?.customers ?? []).map((c) => [c.id, c]))

  const aktif = orders
    .filter((o) => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'draf')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  const kritis = products
    .filter((p) => p.aktif && statusStok(p).kritis !== null)
    .sort((a, b) => a.tersedia - b.tersedia)

  const r: Ringkasan = ringkasan ?? {
    order_menunggu_admin: 0,
    bukti_bayar_perlu_dicek: 0,
    bukti_kirim_perlu_dicek: 0,
    order_perlu_cek_mutasi: 0,
    pertanyaan_belum_dibalas: 0,
    penggantian_diproses: 0,
    pengingat_menunggu: 0,
    restok_menunggu: 0,
    stok_menipis: 0,
    pesan_gagal_terkirim: 0,
  }
  const tindakan =
    r.order_menunggu_admin +
    r.bukti_bayar_perlu_dicek +
    r.bukti_kirim_perlu_dicek +
    r.order_perlu_cek_mutasi
  const perluTindakLain =
    r.pertanyaan_belum_dibalas +
    r.penggantian_diproses +
    r.pengingat_menunggu +
    r.restok_menunggu +
    r.pesan_gagal_terkirim

  const dataGrafik = seri.map(({ label, rekap: item }) => ({
    label,
    penjualan: item.penjualan.total,
    whatsapp: item.penjualan.whatsapp,
    kasir: item.penjualan.kasir,
  }))
  const komposisi = [
    { name: 'Transfer', value: rekap.uang_masuk.transfer },
    { name: 'Toko', value: rekap.uang_masuk.toko },
    { name: 'Pelunasan bon', value: rekap.uang_masuk.pelunasan_bon },
  ].filter((x) => x.value > 0)
  const totalMasuk = rekap.uang_masuk.total

  const antrean: { label: string; nilai: number; to: string; Icon: typeof CheckSquare }[] = [
    { label: 'Persetujuan order', nilai: r.order_menunggu_admin, to: '/admin/persetujuan', Icon: CheckSquare },
    { label: 'Bukti bayar dicek', nilai: r.bukti_bayar_perlu_dicek, to: '/admin/persetujuan', Icon: Wallet },
    { label: 'Bukti kirim dicek', nilai: r.bukti_kirim_perlu_dicek, to: '/admin/persetujuan', Icon: Truck },
    { label: 'Perlu cek rekening', nilai: r.order_perlu_cek_mutasi, to: '/admin/persetujuan', Icon: AlertTriangle },
    { label: 'Pertanyaan belum dibalas', nilai: r.pertanyaan_belum_dibalas, to: '/admin/notifikasi', Icon: Bell },
    { label: 'Penggantian diproses', nilai: r.penggantian_diproses, to: '/admin/penggantian', Icon: RefreshCw },
    { label: 'Pengingat bon menunggu', nilai: r.pengingat_menunggu, to: '/admin/kas', Icon: ClipboardList },
    { label: 'Saran restok menunggu', nilai: r.restok_menunggu, to: '/admin/restok', Icon: Brain },
    { label: 'Pesan gagal terkirim', nilai: r.pesan_gagal_terkirim, to: '/admin/notifikasi', Icon: FileText },
    { label: 'Produk stok menipis', nilai: r.stok_menipis, to: '/admin/stok', Icon: Package },
  ]

  return (
    <>
      <PageHead
        title={`Selamat bertugas, ${user?.nama ?? 'Admin'}.`}
        action={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void muatUlang()} disabled={data.loading}>
              <RefreshCw size={14} className={data.loading ? 'spin-slow' : ''} /> Muat ulang
            </button>
            <Link to="/admin/persetujuan" className="btn btn-primary">
              Buka antrean <ArrowRight size={16} />
            </Link>
          </>
        }
      />

      {data.error ? <Alert message={`Sebagian data gagal dimuat: ${data.error}`} ok={false} /> : null}

      {tindakan > 0 || perluTindakLain > 0 ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-[var(--color-amber)]">
            <AlertTriangle size={17} />
            {tindakan + perluTindakLain} item menunggu tindakan admin.
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {r.order_menunggu_admin > 0 ? <Link to="/admin/persetujuan" className="chip chip-on">{r.order_menunggu_admin} persetujuan</Link> : null}
            {r.bukti_bayar_perlu_dicek > 0 ? <Link to="/admin/persetujuan" className="chip chip-on">{r.bukti_bayar_perlu_dicek} cek bayar</Link> : null}
            {r.bukti_kirim_perlu_dicek > 0 ? <Link to="/admin/persetujuan" className="chip chip-on">{r.bukti_kirim_perlu_dicek} cek bukti</Link> : null}
            {r.order_perlu_cek_mutasi > 0 ? <Link to="/admin/persetujuan" className="chip chip-on">{r.order_perlu_cek_mutasi} cek rekening</Link> : null}
            {perluTindakLain > 0 ? <Link to="/admin/notifikasi" className="chip chip-on">{perluTindakLain} lainnya</Link> : null}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-5">
        <Stat
          label="Penjualan selesai hari ini"
          value={rupiah(rekap.penjualan.total)}
          sub={`${angka(rekap.penjualan.jumlah_order)} order, ongkir ${rupiah(rekap.penjualan.ongkir)}`}
          tone="lime"
        />
        <Stat
          label="Uang masuk hari ini"
          value={rupiah(totalMasuk)}
          sub={`Transfer ${rupiah(rekap.uang_masuk.transfer)}, toko ${rupiah(rekap.uang_masuk.toko)}`}
          tone="sky"
        />
        <Stat
          label="Order menunggu admin"
          value={r.order_menunggu_admin}
          sub={`${r.order_perlu_cek_mutasi} perlu cek rekening`}
          tone="amber"
        />
        <Stat
          label="Produk stok menipis"
          value={r.stok_menipis}
          sub={`${r.restok_menunggu} saran restok menunggu`}
          tone="coral"
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="card p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="eyebrow mb-1">14 hari terakhir</div>
              <h2 className="font-semibold">Tren penjualan selesai</h2>
            </div>
            <div className="flex items-center gap-3 text-xs text-[var(--color-mute)]">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--color-lime)]" /> WhatsApp</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--color-sky)]" /> Kasir</span>
            </div>
          </div>
          <div className="h-64">
            {data.loading && seri.length === 0 ? (
              <div className="grid h-full place-items-center text-sm text-[var(--color-mute)]">Memuat grafik...</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dataGrafik} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradPenjualan" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#70c4ff" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#70c4ff" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradWhatsapp" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-lime)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--color-lime)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-hover)" vertical={false} />
                  <XAxis dataKey="label" interval="equidistantPreserveStart" minTickGap={24} tick={{ fontSize: 11, fill: '#8f95a5' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#8f95a5' }} axisLine={false} tickLine={false} tickFormatter={(v) => angka(Number(v) / 1000) + 'rb'} />
                  <Tooltip
                    contentStyle={{ background: 'var(--color-panel)', border: '1px solid var(--color-line2)', borderRadius: 12, fontSize: 12 }}
                    formatter={(value) => rupiah(Number(value))}
                  />
                  <Area type="monotone" dataKey="whatsapp" name="WhatsApp" stroke="var(--color-lime)" fill="url(#gradWhatsapp)" strokeWidth={2} />
                  <Area type="monotone" dataKey="kasir" name="Kasir" stroke="#70c4ff" fill="url(#gradPenjualan)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="card flex flex-col p-5">
          <div className="mb-4">
            <div className="eyebrow mb-1">Hari ini</div>
            <h2 className="font-semibold">Komposisi uang masuk</h2>
          </div>
          {totalMasuk === 0 ? (
            <div className="grid min-h-40 flex-1 place-items-center pb-8 text-center text-sm text-[var(--color-mute)]">
              Belum ada uang masuk yang tercatat hari ini.
            </div>
          ) : (
            <>
              <div className="relative h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={komposisi} dataKey="value" nameKey="name" innerRadius={62} outerRadius={84} paddingAngle={3} stroke="none">
                      {komposisi.map((item, index) => (
                        <Cell key={item.name} fill={WARNA[index % WARNA.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ background: 'var(--color-panel)', border: '1px solid var(--color-line2)', borderRadius: 12, fontSize: 12 }}
                      formatter={(value) => rupiah(Number(value))}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <div className="max-w-[112px] text-center leading-tight">
                    <div
                      className={`tnum font-semibold tracking-tight ${
                        rupiah(totalMasuk).length >= 13
                          ? 'text-[13px]'
                          : rupiah(totalMasuk).length >= 10
                            ? 'text-sm'
                            : 'text-base'
                      }`}
                    >
                      {rupiah(totalMasuk)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--color-mute)]">total masuk</div>
                  </div>
                </div>
              </div>
              <div className="mt-3 space-y-2 text-sm">
                {komposisi.map((item, index) => (
                  <div key={item.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[var(--color-mute)]">
                      <span className="size-2 rounded-full" style={{ background: WARNA[index % WARNA.length] }} />
                      {item.name}
                    </span>
                    <span className="tnum">{rupiah(item.value)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-[var(--color-line)] pt-2 text-xs text-[var(--color-mute)]">
                  <span>Refund hari ini</span>
                  <span className="tnum">{rupiah(rekap.refund)}</span>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="card flex flex-1 flex-col p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <div className="eyebrow mb-1">Sedang berjalan</div>
                <h2 className="font-semibold">Pesanan aktif</h2>
              </div>
              <Link to="/admin/transaksi" className="btn btn-ghost btn-sm -mr-3">
                Semua transaksi
              </Link>
            </div>
            {data.loading && orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-center text-sm text-[var(--color-mute)]">
                Memuat pesanan...
              </div>
            ) : aktif.length === 0 ? (
              <div className="grid min-h-40 flex-1 place-items-center pb-8 text-center text-sm text-[var(--color-mute)]">
                Belum ada pesanan yang sedang berjalan.
              </div>
            ) : (
              <div className="space-y-3">
                {aktif.slice(0, 6).map((order) => {
                  const sisa = order.batas_waktu ? sisaWaktu(order.batas_waktu) : null
                  return (
                    <div key={order.id} className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4">
                      <OrderCustomer order={order} customer={order.customer_id ? petaCustomer.get(order.customer_id) : null} />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="text-[var(--color-mute)]">
                          {order.sumber === 'kasir' ? 'Kasir' : 'WhatsApp'}, {order.pengambilan === 'antar' ? 'Diantar' : 'Ambil sendiri'}
                          {order.perlu_cek_mutasi ? ', perlu cek rekening' : ''}
                        </span>
                        <span className="tnum font-semibold">{rupiah(orderTotal(order))}</span>
                      </div>
                      {sisa ? (
                        <div className={`mt-2 text-xs ${sisa.detik <= 300 ? 'text-[var(--color-coral)]' : 'text-[var(--color-amber)]'}`}>
                          Batas waktu: {sisa.teks}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="card p-5">
            <div className="mb-4">
              <div className="eyebrow mb-1">Antrean lain</div>
              <h2 className="font-semibold">Tindak lanjut</h2>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {antrean.slice(4).map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  className="card-hover flex flex-col gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3"
                >
                  <span className="flex items-center justify-between gap-2">
                    <item.Icon size={16} className="text-[var(--color-lime)]" />
                    <span className="tnum text-lg font-semibold">{item.nilai}</span>
                  </span>
                  <span className="text-xs leading-snug text-[var(--color-mute)]">{item.label}</span>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="eyebrow mb-1">Dari rekap hari ini</div>
              <h2 className="font-semibold">Stok menipis</h2>
            </div>
            <Link to="/admin/stok" className="btn btn-ghost btn-sm -mr-3">
              Kelola stok
            </Link>
          </div>
          {kritis.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-8 text-center text-sm text-[var(--color-mute)]">
              Semua stok aktif di atas minimum.
            </div>
          ) : (
            <div className="space-y-2">
              {kritis.slice(0, 5).map((p) => (
                <Link
                  key={p.id}
                  to="/admin/stok"
                  className="row-hover flex items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{p.nama}</div>
                    <div className="text-xs text-[var(--color-mute)]">
                      {qtyFmt(p.tersedia)} {p.satuan} tersedia, min {qtyFmt(p.stok_minimum)}
                    </div>
                  </div>
                  <StockBadge product={p} />
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
