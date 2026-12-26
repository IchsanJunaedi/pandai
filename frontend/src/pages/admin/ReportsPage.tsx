import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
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
  CalendarDays,
  Download,
  Info,
  Loader2,
  Package,
  Printer,
  RefreshCw,
  TrendingUp,
  Truck,
} from 'lucide-react'
import { Alert, Badge, Empty, PageHead, Stat, cn } from '../../components/ui'
import { api, buildQuery } from '../../lib/api'
import {
  ORDER_STATUS,
  angka,
  geserHari,
  hariKey,
  qtyFmt,
  rupiah,
  tanggalAngka,
  tanggalJam,
  tanggalLengkap,
  tanggalPendek,
  unduhCSV,
} from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import type { Rekap } from '../../lib/types'

type PresetRentang = 7 | 30

interface TitikTren {
  tanggal: string
  label: string
  whatsapp: number
  kasir: number
  total: number
}

interface TotalRentang {
  jumlahOrder: number
  penjualan: number
  whatsapp: number
  kasir: number
  ongkir: number
  uangMasuk: number
  transfer: number
  toko: number
  pelunasanBon: number
  refund: number
  bonBaru: number
}

const PRESET: PresetRentang[] = [7, 30]
const MAKS_HARI = 30
const GAYA_TOOLTIP: CSSProperties = {
  background: 'var(--color-panel)',
  border: '1px solid var(--color-line)',
  borderRadius: 12,
  fontSize: 12,
}

function hariIniLokal(): Date {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0)
}

function daftarTanggal(jumlahHari: number): string[] {
  const jumlah = Math.min(Math.max(1, jumlahHari), MAKS_HARI)
  const anchor = hariIniLokal()
  const hasil: string[] = []
  for (let i = jumlah - 1; i >= 0; i -= 1) {
    hasil.push(hariKey(geserHari(anchor, -i)))
  }
  return hasil
}

function totalRentangNol(): TotalRentang {
  return {
    jumlahOrder: 0,
    penjualan: 0,
    whatsapp: 0,
    kasir: 0,
    ongkir: 0,
    uangMasuk: 0,
    transfer: 0,
    toko: 0,
    pelunasanBon: 0,
    refund: 0,
    bonBaru: 0,
  }
}

function RekapTanggal({ rekap, hariIni }: { rekap: Rekap; hariIni: string }) {
  const komposisi = [
    { nama: 'Transfer bank', nilai: rekap.uang_masuk.transfer, warna: '#70c4ff' },
    { nama: 'Tunai toko', nilai: rekap.uang_masuk.toko, warna: '#7c8cff' },
    { nama: 'Pelunasan bon', nilai: rekap.uang_masuk.pelunasan_bon, warna: '#f0b35b' },
  ]
  const totalKomposisi = komposisi.reduce((total, item) => total + item.nilai, 0)
  const adaAktivitas =
    rekap.penjualan.jumlah_order > 0 ||
    rekap.penjualan.total > 0 ||
    rekap.uang_masuk.total > 0 ||
    rekap.refund > 0 ||
    rekap.bon.baru > 0

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="display text-2xl font-semibold">Rekap {tanggalLengkap(rekap.tanggal)}</h2>
          <p className="mt-1 text-sm text-[var(--color-mute)]">
            {rekap.tanggal === hariIni ? 'Rekap resmi hari ini.' : 'Rekap resmi tanggal terpilih.'}
          </p>
        </div>
        <Badge tone={rekap.tanggal === hariIni ? 'lime' : 'sky'}>
          {rekap.tanggal === hariIni ? 'Hari ini' : 'Tanggal terpilih'}
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat
          label="Penjualan"
          value={rupiah(rekap.penjualan.total)}
          tone="lime"
          sub={`${angka(rekap.penjualan.jumlah_order)} order selesai · WhatsApp ${rupiah(rekap.penjualan.whatsapp)} · kasir ${rupiah(rekap.penjualan.kasir)}`}
        />
        <Stat
          label="Uang masuk"
          value={rupiah(rekap.uang_masuk.total)}
          tone="sky"
          sub={`Transfer ${rupiah(rekap.uang_masuk.transfer)} · toko ${rupiah(rekap.uang_masuk.toko)} · pelunasan bon ${rupiah(rekap.uang_masuk.pelunasan_bon)}`}
        />
        <Stat
          label="Kode unik & selisih"
          value={rupiah(rekap.uang_masuk.kode_unik)}
          tone="violet"
          sub={`Selisih lain ${rupiah(rekap.uang_masuk.selisih_lain)}`}
        />
        <Stat
          label="Refund"
          value={rupiah(rekap.refund)}
          tone={rekap.refund > 0 ? 'coral' : 'lime'}
          sub={rekap.refund > 0 ? 'Uang dikembalikan ke pelanggan' : 'Tidak ada refund pada tanggal ini'}
        />
        <Stat
          label="Bon baru"
          value={rupiah(rekap.bon.baru)}
          tone="amber"
          sub={`Sisa semua ${rupiah(rekap.bon.sisa_semua)} · lewat tempo ${rupiah(rekap.bon.lewat_jatuh_tempo)}`}
        />
        <Stat
          label="Ongkir"
          value={rupiah(rekap.penjualan.ongkir)}
          tone="sky"
          sub="Ongkir dari pesanan selesai"
        />
      </div>

      {!adaAktivitas ? (
        <div className="mt-4 rounded-2xl border border-dashed border-[var(--color-line2)] px-4 py-4 text-sm text-[var(--color-mute)]">
          Tidak ada penjualan, uang masuk, refund, atau bon baru yang tercatat pada tanggal ini.
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <section className="card p-5">
          <h3 className="display text-xl font-semibold">Komposisi uang masuk</h3>
          <p className="mt-1 text-sm text-[var(--color-mute)]">
            Porsi transfer, tunai toko, dan pelunasan bon pada tanggal terpilih.
          </p>
          {totalKomposisi > 0 ? (
            <>
              <div className="mt-2 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={komposisi}
                      dataKey="nilai"
                      nameKey="nama"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={3}
                    >
                      {komposisi.map((row) => (
                        <Cell key={row.nama} fill={row.warna} stroke="none" />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={GAYA_TOOLTIP}
                      formatter={(value) => [rupiah(Number(value ?? 0)), 'Nilai']}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 space-y-2">
                {komposisi.map((row) => {
                  const persen = totalKomposisi > 0 ? Math.round((row.nilai / totalKomposisi) * 100) : 0
                  return (
                    <div key={row.nama} className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: row.warna }} />
                        <span className="truncate">{row.nama}</span>
                        <span className="tnum text-xs text-[var(--color-dim)]">{persen}%</span>
                      </span>
                      <span className="tnum shrink-0 text-[var(--color-mute)]">{rupiah(row.nilai)}</span>
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-12 text-center text-sm text-[var(--color-mute)]">
              Belum ada uang masuk pada tanggal ini.
            </div>
          )}
        </section>

        <section className="card p-5">
          <h3 className="display text-xl font-semibold">Rincian uang masuk</h3>
          <p className="mt-1 text-sm text-[var(--color-mute)]">
            Komponen penerimaan uang pada tanggal terpilih.
          </p>
          <dl className="mt-4 divide-y divide-[var(--color-line)] text-sm">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--color-mute)]">Transfer bank</dt>
              <dd className="tnum font-medium">{rupiah(rekap.uang_masuk.transfer)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--color-mute)]">Tunai toko</dt>
              <dd className="tnum font-medium">{rupiah(rekap.uang_masuk.toko)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--color-mute)]">Pelunasan bon</dt>
              <dd className="tnum font-medium">{rupiah(rekap.uang_masuk.pelunasan_bon)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="font-medium">Total uang masuk</dt>
              <dd className="tnum font-semibold text-[var(--color-lime)]">{rupiah(rekap.uang_masuk.total)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--color-mute)]">Kode unik</dt>
              <dd className="tnum font-medium">{rupiah(rekap.uang_masuk.kode_unik)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--color-mute)]">Selisih lain</dt>
              <dd className="tnum font-medium">{rupiah(rekap.uang_masuk.selisih_lain)}</dd>
            </div>
          </dl>
          <div className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[var(--color-dim)]">
            <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Kode unik dan selisih lain sudah termasuk di dalam penerimaan, bukan tambahan total.</span>
          </div>
        </section>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <section className="card p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(240,179,91,.2)] bg-[rgba(240,179,91,.1)] text-[var(--color-amber)]">
                <Package size={19} aria-hidden="true" />
              </span>
              <div>
                <h3 className="display text-xl font-semibold">Stok menipis</h3>
                <p className="mt-1 text-sm text-[var(--color-mute)]">Kondisi stok saat ini menurut server.</p>
              </div>
            </div>
            <Badge tone={rekap.stok_menipis.length > 0 ? 'amber' : 'lime'}>
              {angka(rekap.stok_menipis.length)} produk
            </Badge>
          </div>
          {rekap.stok_menipis.length > 0 ? (
            <ul className="scroll-thin max-h-80 space-y-2 overflow-auto pr-1">
              {rekap.stok_menipis.map((item) => (
                <li
                  key={item.product_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{item.nama}</div>
                    <div className="truncate text-xs text-[var(--color-mute)]">
                      {item.merek} · #{item.product_id}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={cn(
                        'tnum font-medium',
                        item.tersedia <= 0 ? 'text-[var(--color-coral)]' : 'text-[var(--color-amber)]',
                      )}
                    >
                      {qtyFmt(item.tersedia)} {item.satuan}
                    </div>
                    <div className="tnum text-xs text-[var(--color-mute)]">
                      Min {qtyFmt(item.stok_minimum)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-center text-sm text-[var(--color-mute)]">
              Tidak ada stok menipis saat ini.
            </div>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.1)] text-[var(--color-sky)]">
                <Truck size={19} aria-hidden="true" />
              </span>
              <div>
                <h3 className="display text-xl font-semibold">Kiriman tertunda</h3>
                <p className="mt-1 text-sm text-[var(--color-mute)]">Kiriman antar yang siap namun belum berangkat.</p>
              </div>
            </div>
            <Badge tone={rekap.kiriman_tertunda.length > 0 ? 'amber' : 'lime'}>
              {angka(rekap.kiriman_tertunda.length)} order
            </Badge>
          </div>
          {rekap.kiriman_tertunda.length > 0 ? (
            <ul className="scroll-thin max-h-80 space-y-2 overflow-auto pr-1">
              {rekap.kiriman_tertunda.map((item) => {
                const meta = ORDER_STATUS[item.status]
                return (
                  <li
                    key={item.order_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/admin/transaksi/${item.order_id}`}
                        className="font-medium hover:text-[var(--color-lime)]"
                      >
                        Order #{item.order_id}
                      </Link>
                      <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                        {item.jadwal ? `Jadwal ${tanggalJam(item.jadwal)}` : 'Belum dijadwalkan'}
                      </div>
                    </div>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-10 text-center text-sm text-[var(--color-mute)]">
              Tidak ada kiriman tertunda saat ini.
            </div>
          )}
        </section>
      </div>
    </>
  )
}

export default function ReportsPage() {
  const [hariIni] = useState<string>(() => hariKey(new Date()))
  const [tanggalPilih, setTanggalPilih] = useState<string>(() => hariKey(new Date()))
  const [preset, setPreset] = useState<PresetRentang>(7)
  const [waktuCetak] = useState<string>(() => tanggalJam(new Date()))

  const rekapHari = useAsyncData<Rekap>(() => {
    if (!tanggalPilih) return Promise.reject(new Error('Pilih tanggal rekap terlebih dahulu.'))
    return api.get<Rekap>(`/rekap${buildQuery({ tanggal: tanggalPilih })}`)
  }, [tanggalPilih])

  const rekapRentang = useAsyncData<Rekap[]>(() => {
    const tanggal = daftarTanggal(preset)
    return Promise.all(tanggal.map((t) => api.get<Rekap>(`/rekap${buildQuery({ tanggal: t })}`)))
  }, [preset])

  const rekap = rekapHari.data && rekapHari.data.tanggal === tanggalPilih ? rekapHari.data : null
  const dataRentangMentah = rekapRentang.data
  const dataRentang = useMemo(() => {
    if (!dataRentangMentah || dataRentangMentah.length !== preset) return null
    return [...dataRentangMentah].sort((a, b) => a.tanggal.localeCompare(b.tanggal))
  }, [dataRentangMentah, preset])

  const tanggalRentang = useMemo(() => daftarTanggal(preset), [preset])
  const labelRentang = `${tanggalAngka(tanggalRentang[0])} – ${tanggalAngka(tanggalRentang[tanggalRentang.length - 1])}`

  const seri = useMemo<TitikTren[]>(() => {
    if (!dataRentang) return []
    return dataRentang.map((item) => ({
      tanggal: item.tanggal,
      label: tanggalPendek(item.tanggal),
      whatsapp: item.penjualan.whatsapp,
      kasir: item.penjualan.kasir,
      total: item.penjualan.total,
    }))
  }, [dataRentang])

  const totalRentang = useMemo<TotalRentang>(() => {
    const total = totalRentangNol()
    if (!dataRentang) return total
    for (const item of dataRentang) {
      total.jumlahOrder += item.penjualan.jumlah_order
      total.penjualan += item.penjualan.total
      total.whatsapp += item.penjualan.whatsapp
      total.kasir += item.penjualan.kasir
      total.ongkir += item.penjualan.ongkir
      total.uangMasuk += item.uang_masuk.total
      total.transfer += item.uang_masuk.transfer
      total.toko += item.uang_masuk.toko
      total.pelunasanBon += item.uang_masuk.pelunasan_bon
      total.refund += item.refund
      total.bonBaru += item.bon.baru
    }
    return total
  }, [dataRentang])

  function muatUlang() {
    rekapHari.reload()
    rekapRentang.reload()
  }

  function eksporCSV() {
    if (!dataRentang || dataRentang.length === 0) return
    const rows: (string | number)[][] = [
      [
        'Tanggal',
        'Jumlah order',
        'Penjualan',
        'WhatsApp',
        'Kasir',
        'Ongkir',
        'Uang masuk',
        'Transfer',
        'Toko',
        'Pelunasan bon',
        'Refund',
        'Bon baru',
        'Sisa bon',
      ],
      ...dataRentang.map((item) => [
        item.tanggal,
        item.penjualan.jumlah_order,
        item.penjualan.total,
        item.penjualan.whatsapp,
        item.penjualan.kasir,
        item.penjualan.ongkir,
        item.uang_masuk.total,
        item.uang_masuk.transfer,
        item.uang_masuk.toko,
        item.uang_masuk.pelunasan_bon,
        item.refund,
        item.bon.baru,
        item.bon.sisa_semua,
      ]),
      [
        'Total',
        totalRentang.jumlahOrder,
        totalRentang.penjualan,
        totalRentang.whatsapp,
        totalRentang.kasir,
        totalRentang.ongkir,
        totalRentang.uangMasuk,
        totalRentang.transfer,
        totalRentang.toko,
        totalRentang.pelunasanBon,
        totalRentang.refund,
        totalRentang.bonBaru,
        '',
      ],
    ]
    const awal = dataRentang[0]?.tanggal ?? hariIni
    const akhir = dataRentang[dataRentang.length - 1]?.tanggal ?? hariIni
    unduhCSV(`laporan-${awal}-${akhir}.csv`, rows)
  }

  function cetakLaporan() {
    window.print()
  }

  return (
    <>
      <PageHead
        eyebrow="Laporan"
        title="Laporan toko"
        desc="Rekap resmi harian penjualan, uang masuk, bon, stok menipis, dan kiriman tertunda langsung dari server."
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-outline"
              onClick={muatUlang}
              disabled={rekapHari.loading || rekapRentang.loading}
            >
              {rekapHari.loading || rekapRentang.loading ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              Muat ulang
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={eksporCSV}
              disabled={!dataRentang || dataRentang.length === 0}
            >
              <Download size={15} aria-hidden="true" /> Ekspor CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={cetakLaporan}>
              <Printer size={15} aria-hidden="true" /> Cetak
            </button>
          </div>
        }
      />

      <section className="card no-print mb-5 p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
              <label className="label" htmlFor="laporan-tanggal">
                Tanggal rekap resmi
              </label>
              <input
                id="laporan-tanggal"
                type="date"
                className="input"
                value={tanggalPilih}
                onChange={(e) => setTanggalPilih(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setTanggalPilih(hariIni)}
              disabled={tanggalPilih === hariIni}
            >
              <CalendarDays size={15} aria-hidden="true" /> Hari ini
            </button>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium tracking-[.13em] text-[var(--color-dim)] uppercase">
              <TrendingUp size={14} aria-hidden="true" /> Rentang tren & tabel harian
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih rentang hari">
              {PRESET.map((jumlah) => (
                <button
                  key={jumlah}
                  type="button"
                  className={cn('chip', preset === jumlah && 'chip-on')}
                  onClick={() => setPreset(jumlah)}
                  aria-pressed={preset === jumlah}
                >
                  {jumlah} hari terakhir
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-3 text-xs text-[var(--color-mute)]">
          Rekap resmi dihitung untuk satu tanggal. Tren dan tabel harian memuat {preset} hari terakhir berakhir hari
          ini ({labelRentang}), maksimal {MAKS_HARI} hari.
        </p>
      </section>

      <div className="mb-4 hidden print:block">
        <div className="text-sm font-semibold">Laporan toko</div>
        <div className="mt-0.5 text-xs text-[var(--color-mute)]">
          Rekap {tanggalPilih ? tanggalAngka(tanggalPilih) : '-'} · tren {preset} hari ({labelRentang}) · dicetak{' '}
          {waktuCetak}
        </div>
      </div>

      {rekapHari.error && rekap ? <Alert message={rekapHari.error} ok={false} /> : null}

      {rekapHari.loading && !rekap ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat rekap {tanggalPilih || 'tanggal terpilih'}…
        </div>
      ) : rekapHari.error && !rekap ? (
        <Empty
          title="Gagal memuat rekap"
          desc={rekapHari.error}
          action={
            <button type="button" className="btn btn-outline btn-sm" onClick={rekapHari.reload}>
              <RefreshCw size={14} aria-hidden="true" /> Coba lagi
            </button>
          }
        />
      ) : rekap ? (
        <RekapTanggal rekap={rekap} hariIni={hariIni} />
      ) : null}

      <section className="card mt-5 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="display flex items-center gap-2 text-xl font-semibold">
              <TrendingUp size={18} className="text-[var(--color-lime)]" aria-hidden="true" /> Tren penjualan {preset}{' '}
              hari
            </h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Penjualan selesai harian WhatsApp dan kasir, {labelRentang}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-mute)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[var(--color-lime)]" /> WhatsApp
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[var(--color-sky)]" /> Kasir
            </span>
          </div>
        </div>

        {rekapRentang.loading && !dataRentang ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-12 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat {preset} hari rekap…
          </div>
        ) : rekapRentang.error && !dataRentang ? (
          <div>
            <Alert message={rekapRentang.error} ok={false} />
            <button type="button" className="btn btn-outline btn-sm" onClick={rekapRentang.reload}>
              <RefreshCw size={14} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : dataRentang ? (
          <>
            {rekapRentang.error ? <Alert message={rekapRentang.error} ok={false} /> : null}
            {totalRentang.penjualan > 0 ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={seri} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="trenWhatsapp" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#7c8cff" stopOpacity={0.32} />
                        <stop offset="100%" stopColor="#7c8cff" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="trenKasir" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#70c4ff" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#70c4ff" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--surface-hover)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#8f95a5', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={16}
                    />
                    <YAxis
                      tick={{ fill: '#8f95a5', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value) => angka(Number(value))}
                    />
                    <Tooltip
                      contentStyle={GAYA_TOOLTIP}
                      labelStyle={{ color: 'var(--color-ink)' }}
                      formatter={(value) => rupiah(Number(value ?? 0))}
                    />
                    <Area
                      type="monotone"
                      name="WhatsApp"
                      dataKey="whatsapp"
                      stroke="#7c8cff"
                      strokeWidth={2}
                      fill="url(#trenWhatsapp)"
                    />
                    <Area
                      type="monotone"
                      name="Kasir"
                      dataKey="kasir"
                      stroke="#70c4ff"
                      strokeWidth={2}
                      fill="url(#trenKasir)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-12 text-center text-sm text-[var(--color-mute)]">
                Belum ada penjualan selesai pada {preset} hari terakhir.
              </div>
            )}
          </>
        ) : null}
      </section>

      <section className="card mt-5 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="display text-xl font-semibold">Rekap harian {preset} hari</h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Rincian penjualan dan uang masuk per hari, {labelRentang}. Sisa bon adalah kondisi saat ini.
            </p>
          </div>
          <Badge tone="neutral">{angka(dataRentang?.length ?? 0)} hari</Badge>
        </div>

        {rekapRentang.loading && !dataRentang ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-12 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat tabel rekap harian…
          </div>
        ) : rekapRentang.error && !dataRentang ? (
          <div>
            <Alert message={rekapRentang.error} ok={false} />
            <button type="button" className="btn btn-outline btn-sm" onClick={rekapRentang.reload}>
              <RefreshCw size={14} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : dataRentang && dataRentang.length > 0 ? (
          <>
            {rekapRentang.error ? <Alert message={rekapRentang.error} ok={false} /> : null}
            <div className="scroll-thin max-h-[560px] overflow-auto print:max-h-none print:overflow-visible">
              <table className="w-full min-w-[1260px] text-left">
                <thead className="sticky top-0 z-10 bg-[var(--color-panel)]">
                  <tr>
                    <th className="th pt-3">Tanggal</th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Jumlah order
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Penjualan
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      WhatsApp
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Kasir
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Ongkir
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Uang masuk
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Transfer
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Toko
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Pelunasan bon
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Refund
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Bon baru
                    </th>
                    <th className="th pt-3" style={{ textAlign: 'right' }}>
                      Sisa bon
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dataRentang.map((item) => (
                    <tr key={item.tanggal} className="row-hover">
                      <td className="td whitespace-nowrap">
                        <div className="font-medium">{tanggalAngka(item.tanggal)}</div>
                        <div className="mono mt-0.5 text-[11px] text-[var(--color-dim)]">{item.tanggal}</div>
                      </td>
                      <td className="tnum td text-right">{angka(item.penjualan.jumlah_order)}</td>
                      <td className="tnum td text-right font-medium whitespace-nowrap">
                        {rupiah(item.penjualan.total)}
                      </td>
                      <td className="tnum td text-right whitespace-nowrap text-[var(--color-mute)]">
                        {rupiah(item.penjualan.whatsapp)}
                      </td>
                      <td className="tnum td text-right whitespace-nowrap text-[var(--color-mute)]">
                        {rupiah(item.penjualan.kasir)}
                      </td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.penjualan.ongkir)}</td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.uang_masuk.total)}</td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.uang_masuk.transfer)}</td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.uang_masuk.toko)}</td>
                      <td className="tnum td text-right whitespace-nowrap">
                        {rupiah(item.uang_masuk.pelunasan_bon)}
                      </td>
                      <td
                        className={cn(
                          'tnum td text-right whitespace-nowrap',
                          item.refund > 0 && 'text-[var(--color-coral)]',
                        )}
                      >
                        {rupiah(item.refund)}
                      </td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.bon.baru)}</td>
                      <td className="tnum td text-right whitespace-nowrap">{rupiah(item.bon.sisa_semua)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[var(--color-panel2)]">
                    <td className="td font-semibold">Total</td>
                    <td className="tnum td text-right font-semibold">{angka(totalRentang.jumlahOrder)}</td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.penjualan)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.whatsapp)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.kasir)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.ongkir)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.uangMasuk)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.transfer)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.toko)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.pelunasanBon)}
                    </td>
                    <td
                      className={cn(
                        'tnum td text-right font-semibold whitespace-nowrap',
                        totalRentang.refund > 0 && 'text-[var(--color-coral)]',
                      )}
                    >
                      {rupiah(totalRentang.refund)}
                    </td>
                    <td className="tnum td text-right font-semibold whitespace-nowrap">
                      {rupiah(totalRentang.bonBaru)}
                    </td>
                    <td className="td text-right text-[var(--color-dim)]">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </>
  )
}
