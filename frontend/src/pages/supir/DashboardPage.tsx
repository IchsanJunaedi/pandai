import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  MapPin,
  Navigation,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
  Wallet,
  XCircle,
} from 'lucide-react'
import { Alert, Empty, Modal, PageHead, Stat, cn } from '../../components/ui'
import { DeliveryBadge } from '../admin/shared'
import { api, getAllPages, pesanError } from '../../lib/api'
import { useAsyncData, useActionLoading } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { Delivery, Tugas } from '../../lib/types'
import {
  hariKey,
  jam,
  qtyFmt,
  rupiah,
  tanggalLengkap,
  tanggalPendek,
} from '../../lib/format'

type Tab = 'aktif' | 'selesai' | 'gagal' | 'semua'

const TAB: { id: Tab; label: string }[] = [
  { id: 'aktif', label: 'Aktif' },
  { id: 'selesai', label: 'Selesai' },
  { id: 'gagal', label: 'Gagal' },
  { id: 'semua', label: 'Semua' },
]

function nilaiBarang(t: Tugas): number {
  return t.items.reduce((total, item) => total + item.jumlah * item.harga_satuan, 0)
}

function prioritas(status: Delivery['status']): number {
  if (status === 'dikirim') return 0
  if (status === 'dijadwalkan') return 1
  if (status === 'bukti_masuk') return 2
  if (status === 'gagal') return 3
  if (status === 'diterima') return 4
  return 5
}

function ringkasBarang(t: Tugas): string {
  const first = t.items[0]
  if (!first) return 'Tidak ada data barang'
  const awal = `${qtyFmt(first.jumlah)} ${first.satuan} ${first.nama}${first.merek ? ` (${first.merek})` : ''}`
  return t.items.length > 1 ? `${awal} +${t.items.length - 1} lainnya` : awal
}

export default function DashboardPage() {
  const { user } = usePandai()
  const [tab, setTab] = useState<Tab>('aktif')
  const [cari, setCari] = useState('')
  const [konfirmasi, setKonfirmasi] = useState<Tugas | null>(null)
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)
  const { loading: mengirim, jalankan } = useActionLoading()
  const [sekarang] = useState(() => new Date())

  const sumber = useAsyncData<Tugas[]>(
    () => getAllPages<Tugas>('/supir/tugas'),
    [],
  )
  const tugas = useMemo(
    () =>
      [...(sumber.data ?? [])].sort(
        (a, b) =>
          prioritas(a.status) - prioritas(b.status) || new Date(b.jadwal).getTime() - new Date(a.jadwal).getTime(),
      ),
    [sumber.data],
  )

  const aktif = useMemo(() => tugas.filter((t) => ['dijadwalkan', 'dikirim', 'bukti_masuk'].includes(t.status)), [tugas])
  const selesai = useMemo(() => tugas.filter((t) => t.status === 'diterima'), [tugas])
  const gagal = useMemo(() => tugas.filter((t) => t.status === 'gagal'), [tugas])
  const hariIni = hariKey(sekarang)
  const jadwalHariIni = aktif.filter((t) => hariKey(t.jadwal) === hariIni).length
  const nilaiAktif = aktif.reduce((total, t) => total + nilaiBarang(t), 0)
  const prioritasTugas = useMemo(
    () => aktif.find((t) => t.status === 'dikirim' || t.status === 'dijadwalkan') ?? aktif[0] ?? null,
    [aktif],
  )

  const daftar = useMemo(() => {
    const q = cari.trim().toLowerCase()
    const dasar = tab === 'aktif' ? aktif : tab === 'selesai' ? selesai : tab === 'gagal' ? gagal : tugas
    return dasar.filter((t) => {
      if (!q) return true
      return `${t.order_id} ${t.nama_customer ?? ''} ${t.nomor_customer ?? ''} ${t.alamat ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [tab, aktif, selesai, gagal, tugas, cari])

  async function mulaiAntar(target: Tugas) {
    setNotice(null)
    try {
      await jalankan(() => api.post<Delivery>(`/supir/tugas/${target.id}/berangkat`))
      setNotice({ teks: `Tugas order #${target.order_id} dimulai. Pelanggan sudah dikabari.`, ok: true })
      setKonfirmasi(null)
      sumber.reload()
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    }
  }

  const jumlahTab: Record<Tab, number> = {
    aktif: aktif.length,
    selesai: selesai.length,
    gagal: gagal.length,
    semua: tugas.length,
  }

  return (
    <>
      <PageHead
        eyebrow={`Tugas pengantaran · ${tanggalLengkap(sekarang)}`}
        title={`Siap bertugas, ${user?.nama ?? 'Sopir'}?`}
        desc="Daftar ini berasal langsung dari API supir. Hanya tugas milik akun Anda yang ditampilkan server."
        action={
          <button type="button" className="btn btn-outline btn-sm" onClick={sumber.reload} disabled={sumber.loading}>
            <RefreshCw size={14} className={sumber.loading ? 'spin-slow' : ''} /> Muat ulang
          </button>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {sumber.error ? <Alert message={sumber.error} ok={false} /> : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Tugas aktif" value={aktif.length} sub="Belum selesai" tone="lime" />
        <Stat label="Jadwal hari ini" value={jadwalHariIni} sub="Tugas aktif" tone="sky" />
        <Stat label="Gagal kirim" value={gagal.length} sub="Menunggu keputusan admin" tone="coral" />
        <Stat label="Nilai barang aktif" value={rupiah(nilaiAktif)} sub={`${aktif.length} tugas`} tone="amber" />
      </div>

      {sumber.loading && tugas.length === 0 ? (
        <div className="card mt-5 p-8 text-center text-sm text-[var(--color-mute)]">Memuat tugas dari server...</div>
      ) : null}

      {prioritasTugas ? (
        <section
          className="card-solid relative mt-5 overflow-hidden p-5 md:p-6"
          style={{ background: 'radial-gradient(circle at 92% 15%, rgba(124,140,255,.16), transparent 38%), var(--color-panel)' }}
        >
          <div className="eyebrow mb-2 flex items-center gap-2 text-[var(--color-lime)]">
            <span className="pulse-dot size-1.5 rounded-full bg-[var(--color-lime)]" />
            Tugas prioritas
          </div>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <h2 className="display text-2xl font-semibold md:text-3xl">
                {prioritasTugas.nama_customer ?? `Pelanggan ${prioritasTugas.nomor_customer ?? ''}`}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--color-mute)]">
                <span className="mono">Order #{prioritasTugas.order_id}</span>
                {prioritasTugas.replacement_id ? <span>· penggantian #{prioritasTugas.replacement_id}</span> : null}
                <span>·</span>
                <span className="flex items-center gap-1.5">
                  <MapPin size={14} /> {prioritasTugas.alamat ?? 'Alamat belum tersedia'}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <DeliveryBadge delivery={prioritasTugas} />
                {prioritasTugas.replacement_id ? <span className="chip chip-on">Barang pengganti</span> : null}
                <span className="chip">
                  <CalendarClock size={13} /> {tanggalPendek(prioritasTugas.jadwal)} · {jam(prioritasTugas.jadwal)}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {prioritasTugas.status === 'dijadwalkan' ? (
                <button type="button" className="btn btn-primary" onClick={() => setKonfirmasi(prioritasTugas)}>
                  <Navigation size={16} /> Mulai antar
                </button>
              ) : null}
              <Link to={`/sopir/tugas/${prioritasTugas.id}`} className="btn btn-outline">
                Buka tugas <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {TAB.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn('chip', tab === item.id && 'chip-on')}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              <span className="tnum ml-1 opacity-70">{jumlahTab[item.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-72">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]" />
          <input
            className="input pl-9"
            placeholder="Cari order, pelanggan, alamat..."
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            aria-label="Cari tugas"
          />
        </div>
      </div>

      {!sumber.loading && daftar.length === 0 ? (
        <div className="mt-4">
          <Empty
            title={cari.trim() ? 'Tidak ada tugas yang cocok' : tab === 'aktif' ? 'Belum ada tugas aktif' : 'Belum ada tugas di tab ini'}
            desc={
              cari.trim()
                ? 'Coba kata kunci lain atau reset pencarian.'
                : 'Tugas muncul setelah admin menyiapkan order dan memilih akun Anda sebagai supir.'
            }
            action={
              cari.trim() ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setCari('')}>
                  <RotateCcw size={14} /> Reset pencarian
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-3">
          {daftar.map((task) => (
            <article key={task.id} className="card card-hover p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono text-xs text-[var(--color-mute)]">Order #{task.order_id}</span>
                    <DeliveryBadge delivery={task} />
                    {task.replacement_id ? <span className="chip">Penggantian</span> : null}
                  </div>
                  <h3 className="display mt-2 text-xl font-semibold">
                    {task.nama_customer ?? `Pelanggan ${task.nomor_customer ?? ''}`}
                  </h3>
                  <div className="mt-1 flex items-start gap-1.5 text-sm text-[var(--color-mute)]">
                    <MapPin size={14} className="mt-0.5 shrink-0" />
                    <span>{task.alamat ?? 'Alamat belum tersedia'}</span>
                  </div>
                </div>
                <div className="tnum text-right">
                  <div className="text-xs uppercase tracking-wider text-[var(--color-dim)]">Nilai barang</div>
                  <div className="display text-lg font-semibold">{rupiah(nilaiBarang(task))}</div>
                </div>
              </div>

              <div className="mt-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm sm:grid-cols-2">
                <div className="flex items-center gap-2 text-[var(--color-mute)]">
                  <Clock3 size={15} className="shrink-0 text-[var(--color-lime)]" />
                  {tanggalPendek(task.jadwal)} · {jam(task.jadwal)}
                </div>
                <div className="flex items-center gap-2 text-[var(--color-mute)]">
                  <PackageCheck size={15} className="shrink-0 text-[var(--color-sky)]" />
                  {ringkasBarang(task)}
                </div>
                {task.tiba_dari && task.tiba_sampai ? (
                  <div className="text-xs text-[var(--color-sky)] sm:col-span-2">
                    Perkiraan tiba: {jam(task.tiba_dari)}–{jam(task.tiba_sampai)}
                  </div>
                ) : null}
                {task.catatan_gagal ? (
                  <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--color-coral)] sm:col-span-2">
                    <XCircle size={14} className="mt-0.5 shrink-0" />
                    Alasan gagal: {task.catatan_gagal}. Menunggu jadwal ulang dari admin.
                  </div>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                {task.status === 'dijadwalkan' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setKonfirmasi(task)}>
                    <Navigation size={15} /> Mulai antar
                  </button>
                ) : task.status === 'dikirim' ? (
                  <span className="flex items-center gap-1.5 text-xs text-[var(--color-sky)]">
                    <Truck size={14} /> Sedang dalam pengantaran
                  </span>
                ) : task.status === 'bukti_masuk' ? (
                  <span className="flex items-center gap-1.5 text-xs text-[var(--color-amber)]">
                    <Clock3 size={14} /> Menunggu verifikasi admin
                  </span>
                ) : task.status === 'diterima' ? (
                  <span className="flex items-center gap-1.5 text-xs text-[var(--color-positive)]">
                    <CheckCircle2 size={14} /> Pengantaran selesai
                  </span>
                ) : (
                  <span />
                )}
                <Link to={`/sopir/tugas/${task.id}`} className="btn btn-outline btn-sm">
                  {task.status === 'dikirim' ? 'Kirim bukti' : task.status === 'diterima' ? 'Lihat ringkasan' : 'Lihat tugas'}
                  <ArrowRight size={14} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={konfirmasi !== null}
        onClose={() => setKonfirmasi(null)}
        title="Mulai pengantaran?"
        desc={konfirmasi ? `Order #${konfirmasi.order_id} · ${konfirmasi.nama_customer ?? konfirmasi.nomor_customer ?? ''}` : undefined}
      >
        {konfirmasi ? (
          <>
            <div className="space-y-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm">
              <div className="flex items-start gap-2">
                <MapPin size={16} className="mt-0.5 shrink-0 text-[var(--color-lime)]" />
                <span>{konfirmasi.alamat ?? 'Alamat belum tersedia'}</span>
              </div>
              <div className="flex items-start gap-2">
                <PackageCheck size={16} className="mt-0.5 shrink-0 text-[var(--color-sky)]" />
                <span>{ringkasBarang(konfirmasi)}</span>
              </div>
              <div className="flex items-start gap-2 text-xs text-[var(--color-mute)]">
                <Wallet size={14} className="mt-0.5 shrink-0 text-[var(--color-amber)]" />
                Pastikan barang sudah sesuai sebelum berangkat. Aksi ini tidak bisa dibatalkan dari halaman supir.
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setKonfirmasi(null)}>
                Belum sekarang
              </button>
              <button type="button" className="btn btn-primary" disabled={mengirim} onClick={() => void mulaiAntar(konfirmasi)}>
                <Navigation size={16} /> {mengirim ? 'Memproses...' : 'Ya, berangkat'}
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  )
}
