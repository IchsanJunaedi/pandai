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
import { Alert, Empty, Modal, cn } from '../../components/ui'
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

  const sumber = useAsyncData<Tugas[]>(() => getAllPages<Tugas>('/supir/tugas'), [])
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
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-dim)]">
            {tanggalLengkap(sekarang)}
          </div>
          <h1 className="display mt-0.5 text-xl font-semibold tracking-[-0.03em] text-[var(--color-ink)]">
            Halo, {user?.nama ?? 'Sopir'}
          </h1>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-icon size-9 shrink-0"
          onClick={sumber.reload}
          disabled={sumber.loading}
          aria-label="Muat ulang tugas"
          title="Muat ulang"
        >
          <RefreshCw size={15} className={sumber.loading ? 'spin-slow' : ''} />
        </button>
      </div>

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {sumber.error ? <Alert message={sumber.error} ok={false} /> : null}

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-mute)]">
            <span className="size-1.5 rounded-full bg-[var(--color-lime)]" />
            Tugas aktif
          </div>
          <div className="tnum display mt-1.5 text-2xl font-bold">{aktif.length}</div>
          <div className="mt-0.5 text-[11px] text-[var(--color-dim)]">{jadwalHariIni} jadwal hari ini</div>
        </div>
        <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-mute)]">
            <span className="size-1.5 rounded-full bg-[var(--color-amber)]" />
            Nilai muatan
          </div>
          <div className="tnum display mt-1.5 truncate text-lg font-bold">{rupiah(nilaiAktif)}</div>
          <div className="mt-0.5 text-[11px] text-[var(--color-dim)]">
            {gagal.length > 0 ? `${gagal.length} gagal kirim` : `${selesai.length} selesai`}
          </div>
        </div>
      </div>

      {sumber.loading && tugas.length === 0 ? (
        <div className="card p-6 text-center text-sm text-[var(--color-mute)]">Memuat tugas...</div>
      ) : null}

      {prioritasTugas ? (
        <section
          className="relative overflow-hidden rounded-2xl border border-[rgba(124,140,255,.32)] p-4"
          style={{
            background:
              'radial-gradient(circle at 95% 10%, rgba(124,140,255,.22), transparent 50%), var(--color-panel)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-lime)]">
              <span className="pulse-dot size-1.5 rounded-full bg-[var(--color-lime)]" />
              Tugas prioritas
            </div>
            <DeliveryBadge delivery={prioritasTugas} />
          </div>

          <h2 className="display mt-2.5 text-lg font-semibold leading-snug">
            {prioritasTugas.nama_customer ?? `Pelanggan ${prioritasTugas.nomor_customer ?? ''}`}
          </h2>

          <div className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--color-mute)]">
            <MapPin size={14} className="mt-0.5 shrink-0 text-[var(--color-lime)]" />
            <span>{prioritasTugas.alamat ?? 'Alamat belum tersedia'}</span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--color-mute)]">
            <span className="mono rounded-lg bg-[var(--color-panel2)] px-2 py-1">Order #{prioritasTugas.order_id}</span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-panel2)] px-2 py-1">
              <CalendarClock size={12} /> {tanggalPendek(prioritasTugas.jadwal)} · {jam(prioritasTugas.jadwal)}
            </span>
          </div>

          <div className="mt-3.5 grid gap-2">
            {prioritasTugas.status === 'dijadwalkan' ? (
              <button
                type="button"
                className="btn btn-primary w-full justify-center py-2.5"
                onClick={() => setKonfirmasi(prioritasTugas)}
              >
                <Navigation size={16} /> Mulai antar sekarang
              </button>
            ) : null}
            <Link
              to={`/sopir/tugas/${prioritasTugas.id}`}
              className={cn(
                'btn w-full justify-center py-2.5',
                prioritasTugas.status === 'dikirim' ? 'btn-primary' : 'btn-outline',
              )}
            >
              {prioritasTugas.status === 'dikirim' ? 'Unggah bukti terima' : 'Buka detail tugas'}
              <ArrowRight size={15} />
            </Link>
          </div>
        </section>
      ) : null}

      <div className="space-y-2.5 pt-1">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {TAB.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn('chip shrink-0', tab === item.id && 'chip-on')}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              <span className="tnum ml-1 opacity-75">{jumlahTab[item.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]" />
          <input
            className="input pl-9 text-sm"
            placeholder="Cari order, pelanggan, alamat..."
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            aria-label="Cari tugas"
          />
        </div>
      </div>

      {!sumber.loading && daftar.length === 0 ? (
        <Empty
          title={cari.trim() ? 'Tidak ada tugas cocok' : tab === 'aktif' ? 'Belum ada tugas aktif' : 'Kosong'}
          desc={
            cari.trim()
              ? 'Coba kata kunci lain atau reset pencarian.'
              : 'Tugas muncul otomatis setelah admin menjadwalkan pengantaran untuk Anda.'
          }
          action={
            cari.trim() ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setCari('')}>
                <RotateCcw size={14} /> Reset pencarian
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-2.5">
          {daftar.map((task) => (
            <article key={task.id} className="card p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="mono text-xs font-medium text-[var(--color-mute)]">Order #{task.order_id}</span>
                  {task.replacement_id ? <span className="chip text-[10px]">Pengganti</span> : null}
                </div>
                <DeliveryBadge delivery={task} />
              </div>

              <h3 className="display mt-2 text-base font-semibold">
                {task.nama_customer ?? `Pelanggan ${task.nomor_customer ?? ''}`}
              </h3>

              <div className="mt-1 flex items-start gap-1.5 text-xs text-[var(--color-mute)]">
                <MapPin size={13} className="mt-0.5 shrink-0" />
                <span className="line-clamp-2">{task.alamat ?? 'Alamat belum tersedia'}</span>
              </div>

              <div className="mt-3 space-y-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5 text-xs text-[var(--color-mute)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Clock3 size={13} className="shrink-0 text-[var(--color-lime)]" />
                    {tanggalPendek(task.jadwal)} · {jam(task.jadwal)}
                  </span>
                  <span className="tnum font-semibold text-[var(--color-ink)]">{rupiah(nilaiBarang(task))}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <PackageCheck size={13} className="shrink-0 text-[var(--color-sky)]" />
                  <span className="truncate">{ringkasBarang(task)}</span>
                </div>
                {task.tiba_dari && task.tiba_sampai ? (
                  <div className="text-[11px] text-[var(--color-sky)]">
                    Perkiraan tiba: {jam(task.tiba_dari)}–{jam(task.tiba_sampai)}
                  </div>
                ) : null}
                {task.catatan_gagal ? (
                  <div className="flex items-start gap-1.5 text-[11px] text-[var(--color-coral)]">
                    <XCircle size={13} className="mt-0.5 shrink-0" />
                    <span>Gagal: {task.catatan_gagal}</span>
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex items-center gap-2">
                {task.status === 'dijadwalkan' ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm flex-1 justify-center"
                    onClick={() => setKonfirmasi(task)}
                  >
                    <Navigation size={14} /> Berangkat
                  </button>
                ) : (
                  <span className="flex flex-1 items-center gap-1.5 text-xs text-[var(--color-mute)]">
                    {task.status === 'dikirim' ? (
                      <>
                        <Truck size={13} className="text-[var(--color-sky)]" /> Dalam pengantaran
                      </>
                    ) : task.status === 'bukti_masuk' ? (
                      <>
                        <Clock3 size={13} className="text-[var(--color-amber)]" /> Menunggu verifikasi
                      </>
                    ) : task.status === 'diterima' ? (
                      <>
                        <CheckCircle2 size={13} className="text-[var(--color-positive)]" /> Selesai
                      </>
                    ) : null}
                  </span>
                )}
                <Link
                  to={`/sopir/tugas/${task.id}`}
                  className={cn(
                    'btn btn-sm justify-center',
                    task.status === 'dikirim' ? 'btn-primary flex-1' : 'btn-outline',
                  )}
                >
                  {task.status === 'dikirim' ? 'Kirim bukti' : 'Detail'}
                  <ArrowRight size={13} />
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
            <div className="space-y-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5 text-sm">
              <div className="flex items-start gap-2">
                <MapPin size={15} className="mt-0.5 shrink-0 text-[var(--color-lime)]" />
                <span>{konfirmasi.alamat ?? 'Alamat belum tersedia'}</span>
              </div>
              <div className="flex items-start gap-2">
                <PackageCheck size={15} className="mt-0.5 shrink-0 text-[var(--color-sky)]" />
                <span>{ringkasBarang(konfirmasi)}</span>
              </div>
              <div className="flex items-start gap-2 text-xs text-[var(--color-mute)]">
                <Wallet size={14} className="mt-0.5 shrink-0 text-[var(--color-amber)]" />
                Pastikan barang sudah sesuai daftar sebelum berangkat.
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-ghost justify-center" onClick={() => setKonfirmasi(null)}>
                Nanti dulu
              </button>
              <button
                type="button"
                className="btn btn-primary justify-center"
                disabled={mengirim}
                onClick={() => void mulaiAntar(konfirmasi)}
              >
                <Navigation size={15} /> {mengirim ? 'Memproses...' : 'Berangkat'}
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  )
}
