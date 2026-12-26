import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  CreditCard,
  FileText,
  Forward,
  Image,
  Loader2,
  Receipt,
  RefreshCw,
  Reply,
  RotateCcw,
  Send,
  UserCheck,
  Wallet,
  XCircle,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { FileImage, useFileUrl } from '../../components/FileImage'
import { Alert, Badge, Empty, Modal, PageHead, Stat, TONE_STYLE, cn } from '../../components/ui'
import { api, buildQuery, pesanError } from '../../lib/api'
import { angka, labelKey, tanggalJam, waTampil } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { Notification, Page, Tone } from '../../lib/types'

type TabNotif = 'semua' | 'belum_dibalas' | 'gagal'

const PER_HALAMAN = 50

const TAB: { key: TabNotif; label: string; Icon: LucideIcon }[] = [
  { key: 'semua', label: 'Semua', Icon: Bell },
  { key: 'belum_dibalas', label: 'Perlu dibalas', Icon: Reply },
  { key: 'gagal', label: 'Gagal', Icon: AlertTriangle },
]

const JENIS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Semua jenis' },
  { value: 'foto_customer', label: 'Foto customer' },
  { value: 'diteruskan', label: 'Diteruskan' },
  { value: 'order_baru', label: 'Order baru' },
  { value: 'order_batal', label: 'Order batal' },
  { value: 'cek_pembayaran', label: 'Cek pembayaran' },
  { value: 'cek_bukti', label: 'Cek bukti' },
  { value: 'gagal_kirim', label: 'Gagal kirim' },
  { value: 'balasan_ai', label: 'Balasan AI' },
  { value: 'balasan_admin', label: 'Balasan admin' },
  { value: 'tagihan', label: 'Tagihan' },
  { value: 'pengingat_bon', label: 'Pengingat bon' },
]

const JENIS_META: Record<string, { label: string; tone: Tone; Icon: LucideIcon }> = {
  foto_customer: { label: 'Foto customer', tone: 'violet', Icon: Image },
  diteruskan: { label: 'Diteruskan', tone: 'amber', Icon: Forward },
  order_baru: { label: 'Order baru', tone: 'lime', Icon: ClipboardList },
  order_batal: { label: 'Order batal', tone: 'coral', Icon: XCircle },
  cek_pembayaran: { label: 'Cek pembayaran', tone: 'sky', Icon: CreditCard },
  cek_bukti: { label: 'Cek bukti', tone: 'amber', Icon: Receipt },
  gagal_kirim: { label: 'Gagal kirim', tone: 'coral', Icon: AlertTriangle },
  balasan_ai: { label: 'Balasan AI', tone: 'violet', Icon: Bot },
  balasan_admin: { label: 'Balasan admin', tone: 'sky', Icon: UserCheck },
  tagihan: { label: 'Tagihan', tone: 'amber', Icon: Receipt },
  pengingat_bon: { label: 'Pengingat bon', tone: 'amber', Icon: Wallet },
}

const STATUS_KIRIM: Record<string, { label: string; tone: Tone }> = {
  antre: { label: 'Antre', tone: 'amber' },
  mengirim: { label: 'Mengirim', tone: 'sky' },
  terkirim: { label: 'Terkirim', tone: 'lime' },
  simulasi: { label: 'Simulasi', tone: 'violet' },
  gagal: { label: 'Gagal', tone: 'coral' },
}

function metaJenis(jenis: string): { label: string; tone: Tone; Icon: LucideIcon } {
  const meta = JENIS_META[jenis]
  if (meta) return meta
  const teks = labelKey(jenis)
  return {
    label: teks ? teks.charAt(0).toUpperCase() + teks.slice(1) : 'Lainnya',
    tone: 'neutral',
    Icon: Bell,
  }
}

function metaStatus(status: string): { label: string; tone: Tone } {
  return STATUS_KIRIM[status] ?? { label: labelKey(status || 'tidak diketahui'), tone: 'neutral' }
}

function apakahGambar(path: string): boolean {
  if (/^data:image\//i.test(path)) return true
  const tanpaKueri = path.split(/[?#]/)[0]?.toLowerCase() ?? ''
  return /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/.test(tanpaKueri)
}

function bisaDibalas(n: Notification): boolean {
  return (n.jenis === 'foto_customer' || n.jenis === 'diteruskan') && n.dibalas_pada === null
}

function LampiranTautan({ path, label }: { path: string; label: string }) {
  const { url, loading, error } = useFileUrl(path)
  if (loading) {
    return <span className="text-xs text-[var(--color-mute)]">Memuat lampiran...</span>
  }
  if (error || !url) {
    return <span className="text-xs text-[var(--color-coral)]">{error || 'Lampiran tidak tersedia.'}</span>
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
      <FileText size={14} /> {label}
    </a>
  )
}

function PaginationNotif({
  halaman,
  totalHalaman,
  total,
  perHalaman,
  loading,
  onPrev,
  onNext,
}: {
  halaman: number
  totalHalaman: number
  total: number
  perHalaman: number
  loading: boolean
  onPrev: () => void
  onNext: () => void
}) {
  const awal = total === 0 ? 0 : (halaman - 1) * perHalaman + 1
  const akhir = Math.min(total, halaman * perHalaman)
  return (
    <nav
      aria-label="Navigasi halaman notifikasi"
      className="card mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-xs leading-relaxed text-[var(--color-mute)]">
        Menampilkan{' '}
        <span className="tnum text-[var(--color-ink)]">
          {angka(awal)}–{angka(akhir)}
        </span>{' '}
        dari <span className="tnum text-[var(--color-ink)]">{angka(total)}</span> notifikasi · halaman{' '}
        <span className="tnum text-[var(--color-ink)]">{angka(halaman)}</span> dari{' '}
        <span className="tnum text-[var(--color-ink)]">{angka(totalHalaman)}</span>
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-outline btn-sm flex-1 sm:flex-none"
          onClick={onPrev}
          disabled={loading || halaman <= 1}
        >
          <ChevronLeft size={15} aria-hidden="true" /> Sebelumnya
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm flex-1 sm:flex-none"
          onClick={onNext}
          disabled={loading || halaman >= totalHalaman}
        >
          Berikutnya <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}

export default function NotificationsPage() {
  const { ringkasan, refreshRingkasan } = usePandai()
  const [tab, setTab] = useState<TabNotif>('semua')
  const [jenis, setJenis] = useState('')
  const [jenisCustom, setJenisCustom] = useState('')
  const [halaman, setHalaman] = useState(1)
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)
  const [balasTarget, setBalasTarget] = useState<Notification | null>(null)
  const [balasan, setBalasan] = useState('')
  const [balasError, setBalasError] = useState('')
  const aksi = useActionLoading()

  const sumber = useAsyncData<Page<Notification>>(() => {
    const query = buildQuery({
      halaman,
      per_halaman: PER_HALAMAN,
      jenis: jenis || undefined,
      status_kirim: tab === 'gagal' ? 'gagal' : undefined,
      belum_dibalas: tab === 'belum_dibalas' ? true : undefined,
    })
    return api.get<Page<Notification>>(`/notifikasi${query}`)
  }, [halaman, tab, jenis])

  const data = sumber.data
  const daftar = data?.data ?? []
  const total = data?.total ?? 0
  const totalHalaman = data ? Math.max(1, Math.ceil(data.total / Math.max(1, data.per_halaman))) : 1
  const halamanTampil = data?.halaman ?? halaman
  const perHalamanTampil = data?.per_halaman ?? PER_HALAMAN
  const halamanDiLuarJangkauan = Boolean(
    data && data.data.length === 0 && data.total > 0 && halaman > totalHalaman,
  )
  const adaFilter = tab !== 'semua' || jenis !== ''

  function muatUlang() {
    sumber.reload()
    void refreshRingkasan()
  }

  function pilihTab(nilai: TabNotif) {
    setTab(nilai)
    setHalaman(1)
  }

  function pilihJenis(nilai: string) {
    setJenis(nilai)
    setJenisCustom('')
    setHalaman(1)
  }

  function terapkanJenisCustom(e: FormEvent) {
    e.preventDefault()
    const bersih = jenisCustom.trim()
    setJenis(bersih)
    setJenisCustom(bersih)
    setHalaman(1)
  }

  function resetFilter() {
    setTab('semua')
    setJenis('')
    setJenisCustom('')
    setHalaman(1)
  }

  function bukaBalas(n: Notification) {
    setBalasTarget(n)
    setBalasan('')
    setBalasError('')
    setNotice(null)
  }

  function tutupBalas() {
    if (aksi.loading) return
    setBalasTarget(null)
    setBalasan('')
    setBalasError('')
  }

  async function kirimBalasan(e: FormEvent) {
    e.preventDefault()
    if (!balasTarget || aksi.loading) return
    const teks = balasan.trim()
    if (!teks) {
      setBalasError('Pesan balasan wajib diisi.')
      return
    }
    if (teks.length > 500) {
      setBalasError('Pesan balasan maksimal 500 karakter.')
      return
    }
    setBalasError('')
    const target = balasTarget
    try {
      await aksi.jalankan(() => api.post<Notification>(`/notifikasi/${target.id}/balas`, { pesan: teks }))
      setNotice({
        teks: `Balasan untuk ${waTampil(target.tujuan)} berhasil dikirim ke WhatsApp pelanggan.`,
        ok: true,
      })
      setBalasTarget(null)
      setBalasan('')
      setBalasError('')
      if (data && data.data.length === 1 && halaman > 1) {
        setHalaman(halaman - 1)
      } else {
        sumber.reload()
      }
      void refreshRingkasan()
    } catch (err) {
      setBalasError(pesanError(err))
    }
  }

  return (
    <>
      <PageHead
        eyebrow="Komunikasi"
        title="Notifikasi & antrean pesan"
        desc="Pantau pesan WhatsApp otomatis, tagihan, pengingat bon, dan pertanyaan customer. Balasan admin untuk pertanyaan atau foto yang diteruskan dikirim ke WhatsApp pelanggan."
        action={
          <button
            type="button"
            className="btn btn-outline"
            onClick={muatUlang}
            disabled={sumber.loading}
            aria-label="Segarkan notifikasi"
          >
            <RefreshCw size={15} className={cn(sumber.loading && 'animate-spin')} /> Segarkan
          </button>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {sumber.error && data ? <Alert message={sumber.error} ok={false} /> : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Perlu dibalas"
          value={ringkasan ? angka(ringkasan.pertanyaan_belum_dibalas) : '—'}
          tone="amber"
          sub="Pertanyaan dan foto customer"
        />
        <Stat
          label="Pesan gagal"
          value={ringkasan ? angka(ringkasan.pesan_gagal_terkirim) : '—'}
          tone="coral"
          sub="Pengiriman WhatsApp gagal"
        />
        <Stat
          label="Hasil filter"
          value={data ? angka(data.total) : '—'}
          tone="sky"
          sub={adaFilter ? 'Sesuai filter server' : 'Semua notifikasi'}
        />
        <Stat
          label="Halaman ini"
          value={data ? angka(daftar.length) : '—'}
          tone="violet"
          sub={`Halaman ${angka(halamanTampil)} dari ${angka(totalHalaman)}`}
        />
      </div>

      <section className="card mb-5 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="eyebrow mr-1">Status</span>
          {TAB.map((item) => {
            const Icon = item.Icon
            return (
              <button
                key={item.key}
                type="button"
                className={cn('chip text-[11.5px]', tab === item.key && 'chip-on')}
                onClick={() => pilihTab(item.key)}
                aria-pressed={tab === item.key}
              >
                <Icon size={13} aria-hidden="true" /> {item.label}
              </button>
            )
          })}
          <button
            type="button"
            className="btn btn-ghost btn-sm ml-auto"
            onClick={muatUlang}
            disabled={sumber.loading}
          >
            <RefreshCw size={13} className={cn(sumber.loading && 'animate-spin')} /> Muat ulang
          </button>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)_auto] lg:items-end">
          <div>
            <label className="label" htmlFor="notif-jenis">
              Jenis notifikasi
            </label>
            <select
              id="notif-jenis"
              className="input"
              value={jenis}
              onChange={(e) => pilihJenis(e.target.value)}
              disabled={sumber.loading && !data}
            >
              {JENIS_OPTIONS.map((opsi) => (
                <option key={opsi.value || 'semua'} value={opsi.value}>
                  {opsi.label}
                </option>
              ))}
              {jenis && !JENIS_OPTIONS.some((opsi) => opsi.value === jenis) ? (
                <option value={jenis}>Jenis: {jenis}</option>
              ) : null}
            </select>
          </div>
          <form onSubmit={terapkanJenisCustom} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label className="label" htmlFor="notif-jenis-custom">
                Atau ketik jenis lain
              </label>
              <input
                id="notif-jenis-custom"
                className="input"
                value={jenisCustom}
                onChange={(e) => setJenisCustom(e.target.value)}
                placeholder="Contoh: order_disetujui"
              />
            </div>
            <button type="submit" className="btn btn-outline">
              Terapkan
            </button>
          </form>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={resetFilter}
            disabled={!adaFilter}
          >
            <RotateCcw size={13} /> Reset filter
          </button>
        </div>

        <p className="mt-3 border-t border-[var(--color-line)] pt-3 text-xs leading-relaxed text-[var(--color-mute)]">
          Filter dan paginasi diproses di server dengan {PER_HALAMAN} notifikasi per halaman. Balasan admin
          dikirim ke WhatsApp pelanggan.
        </p>
      </section>

      {sumber.loading && !data ? (
        <div className="space-y-3" aria-live="polite" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <div key={key} className="card p-5">
              <div className="skeleton h-5 w-48 rounded-lg" />
              <div className="skeleton mt-3 h-4 w-36 rounded-lg" />
              <div className="skeleton mt-4 h-16 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : sumber.error && !data ? (
        <div className="card flex flex-col items-center p-6 text-center">
          <Alert message={sumber.error} ok={false} />
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={muatUlang}
            disabled={sumber.loading}
          >
            <RefreshCw size={14} /> Coba lagi
          </button>
        </div>
      ) : halamanDiLuarJangkauan ? (
        <Empty
          title="Halaman ini sudah tidak berisi data"
          desc={`Data terbaru hanya mencakup ${angka(totalHalaman)} halaman. Kembali ke halaman pertama untuk melihat notifikasi terbaru.`}
          action={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setHalaman(1)}
            >
              <RotateCcw size={14} /> Ke halaman pertama
            </button>
          }
        />
      ) : daftar.length === 0 ? (
        <Empty
          title={adaFilter ? 'Tidak ada notifikasi yang cocok' : 'Belum ada notifikasi'}
          desc={
            adaFilter
              ? 'Coba ubah tab status, jenis notifikasi, atau kata kunci jenis lainnya.'
              : 'Pesan WhatsApp otomatis, tagihan, pengingat, dan pertanyaan customer akan muncul di sini.'
          }
          action={
            adaFilter ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                <RotateCcw size={14} /> Reset filter
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-3" aria-live="polite" aria-busy={sumber.loading}>
            {daftar.map((n) => {
              const meta = metaJenis(n.jenis)
              const statusMeta = metaStatus(n.status_kirim)
              const Icon = meta.Icon
              const dapatDibalas = bisaDibalas(n)
              return (
                <article key={n.id} className="card p-4 md:p-5">
                  <div className="flex items-start gap-3.5">
                    <span
                      className="grid size-10 shrink-0 place-items-center rounded-2xl border"
                      style={TONE_STYLE[meta.tone]}
                      aria-hidden="true"
                    >
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                          {n.ref_type === 'order' && n.ref_id !== null ? (
                            <Link
                              to={`/admin/transaksi/${n.ref_id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-sky)] transition-colors hover:text-[var(--color-lime)]"
                            >
                              Order #{n.ref_id} <ArrowUpRight size={12} />
                            </Link>
                          ) : null}
                          {n.ref_type === 'penggantian' && n.ref_id !== null ? (
                            <Link
                              to={`/admin/penggantian?order_id=${n.ref_id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-sky)] transition-colors hover:text-[var(--color-lime)]"
                            >
                              Penggantian #{n.ref_id} <ArrowUpRight size={12} />
                            </Link>
                          ) : null}
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-[var(--color-mute)]">
                          <Clock size={13} aria-hidden="true" /> {tanggalJam(n.created_at)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-mute)]">
                        <span>
                          Tujuan:{' '}
                          <span className="text-[var(--color-ink)]" title={n.tujuan}>
                            {waTampil(n.tujuan)}
                          </span>
                        </span>
                        <span>
                          Customer:{' '}
                          <span className="tnum text-[var(--color-ink)]">
                            {n.customer_id !== null ? `#${n.customer_id}` : '—'}
                          </span>
                        </span>
                        <span>
                          Percobaan:{' '}
                          <span className="tnum text-[var(--color-ink)]">{n.percobaan}x</span>
                        </span>
                        {n.dibalas_pada ? (
                          <span className="inline-flex items-center gap-1 text-[var(--color-positive)]">
                            <Reply size={12} aria-hidden="true" /> Dibalas {tanggalJam(n.dibalas_pada)}
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-3 text-sm leading-relaxed break-words whitespace-pre-wrap">
                        {n.isi}
                      </p>

                      {n.galat ? (
                        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--color-coral)]">
                          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>
                            <span className="font-semibold">Galat pengiriman:</span> {n.galat}
                          </span>
                        </div>
                      ) : null}

                      {n.lampiran ? (
                        <div className="mt-3">
                          <div className="mb-1.5 text-[10px] font-semibold tracking-[.12em] text-[var(--color-dim)] uppercase">
                            Lampiran
                          </div>
                          {apakahGambar(n.lampiran) ? (
                            <FileImage
                              path={n.lampiran}
                              alt={`Lampiran notifikasi #${n.id}`}
                              className="max-h-80 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] object-contain"
                            />
                          ) : (
                            <LampiranTautan path={n.lampiran} label="Buka lampiran" />
                          )}
                        </div>
                      ) : null}

                      {dapatDibalas || n.dibalas_pada ? (
                        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] pt-3">
                          {dapatDibalas ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => bukaBalas(n)}
                            >
                              <Reply size={14} /> Balas via WhatsApp
                            </button>
                          ) : n.dibalas_pada ? (
                            <span className="text-xs text-[var(--color-positive)]">
                              Sudah dibalas pada {tanggalJam(n.dibalas_pada)}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          {data && data.total > 0 ? (
            <PaginationNotif
              halaman={halamanTampil}
              totalHalaman={totalHalaman}
              total={total}
              perHalaman={perHalamanTampil}
              loading={sumber.loading}
              onPrev={() => setHalaman((h) => Math.max(1, h - 1))}
              onNext={() => setHalaman((h) => Math.min(totalHalaman, h + 1))}
            />
          ) : null}
        </>
      )}

      <Modal
        open={balasTarget !== null}
        onClose={tutupBalas}
        title="Balas melalui WhatsApp"
        desc={
          balasTarget
            ? `Ke ${balasTarget.customer_id !== null ? `customer #${balasTarget.customer_id}` : 'pelanggan'} · ${waTampil(balasTarget.tujuan)}`
            : undefined
        }
      >
        {balasTarget ? (
          <form onSubmit={kirimBalasan} className="space-y-4" noValidate>
            {balasError ? <Alert message={balasError} ok={false} /> : null}
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
              <div className="text-xs text-[var(--color-mute)]">Pesan customer</div>
              <p className="mt-1 leading-relaxed break-words whitespace-pre-wrap">{balasTarget.isi}</p>
            </div>
            <div>
              <label className="label" htmlFor="notif-balasan">
                Jawaban admin
              </label>
              <textarea
                id="notif-balasan"
                className="input min-h-32"
                value={balasan}
                onChange={(e) => {
                  setBalasan(e.target.value)
                  if (balasError) setBalasError('')
                }}
                placeholder="Tulis jawaban untuk pelanggan..."
                maxLength={500}
                disabled={aksi.loading}
                autoFocus
              />
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[var(--color-mute)]">
                <span className="inline-flex items-start gap-1.5">
                  <Send size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Jawaban dikirim ke WhatsApp pelanggan.
                </span>
                <span className="tnum shrink-0">{balasan.trim().length}/500</span>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={tutupBalas}
                disabled={aksi.loading}
              >
                Batal
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={aksi.loading || balasan.trim().length === 0 || balasan.trim().length > 500}
              >
                {aksi.loading ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Kirim
                balasan
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  )
}
