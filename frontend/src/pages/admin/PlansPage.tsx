import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Brain,
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  Info,
  MessageCircle,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  UserRound,
  X,
} from 'lucide-react'
import { Alert, Badge, Empty, Modal, PageHead, Stat, cn } from '../../components/ui'
import { api, getAllPages } from '../../lib/api'
import { useAsyncData } from '../../lib/hooks'
import {
  ORDER_STATUS,
  angka,
  nomorWa,
  rupiah,
  tanggalJam,
  waLink,
  waTampil,
} from '../../lib/format'
import type { LangkahRencana, Rencana, RencanaDetail, Tone } from '../../lib/types'

type FilterStatus = 'semua' | Rencana['status']

interface KelompokVersi {
  versi: number
  langkah: LangkahRencana[]
}

const STATUS_RENCANA: Record<Rencana['status'], { label: string; tone: Tone }> = {
  aktif: { label: 'Aktif', tone: 'sky' },
  selesai: { label: 'Selesai', tone: 'lime' },
  dihentikan: { label: 'Dihentikan', tone: 'coral' },
}

const STATUS_LANGKAH: Record<LangkahRencana['status'], { label: string; tone: Tone }> = {
  menunggu: { label: 'Menunggu', tone: 'amber' },
  selesai: { label: 'Selesai', tone: 'lime' },
  gagal: { label: 'Gagal', tone: 'coral' },
  diubah: { label: 'Diubah', tone: 'violet' },
}

const TAB_STATUS: { kunci: FilterStatus; label: string }[] = [
  { kunci: 'semua', label: 'Semua' },
  { kunci: 'aktif', label: 'Aktif' },
  { kunci: 'selesai', label: 'Selesai' },
  { kunci: 'dihentikan', label: 'Dihentikan' },
]

function labelJenis(value: string): string {
  const teks = value.replace(/_/g, ' ')
  return teks.charAt(0).toUpperCase() + teks.slice(1)
}

function namaPelanggan(r: Pick<Rencana, 'nama_customer' | 'customer_id'>): string {
  const nama = r.nama_customer?.trim()
  return nama ? nama : `Pelanggan #${r.customer_id}`
}

function formatHasil(hasil: unknown): string {
  if (hasil === null || hasil === undefined) return 'null'
  if (typeof hasil === 'string') {
    try {
      const terurai: unknown = JSON.parse(hasil)
      if (typeof terurai === 'string') return terurai
      return JSON.stringify(terurai, null, 2)
    } catch {
      return hasil
    }
  }
  try {
    const teks = JSON.stringify(hasil, null, 2)
    return teks ?? String(hasil)
  } catch {
    return String(hasil)
  }
}

function useLayarLebar(): boolean {
  const [lebar, setLebar] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
  )
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const ubah = (): void => setLebar(media.matches)
    ubah()
    media.addEventListener('change', ubah)
    return () => media.removeEventListener('change', ubah)
  }, [])
  return lebar
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
      <div className="text-[10px] font-semibold tracking-[.12em] text-[var(--color-dim)] uppercase">{label}</div>
      <div className="mt-1 text-sm font-medium text-[var(--color-ink)]">{children}</div>
    </div>
  )
}

function LangkahCard({ langkah }: { langkah: LangkahRencana }) {
  const meta = STATUS_LANGKAH[langkah.status]
  const adaHasil = langkah.hasil !== null && langkah.hasil !== undefined
  const hasilTeks = formatHasil(langkah.hasil)
  const namaJenis = labelJenis(langkah.jenis)
  return (
    <li className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4">
      <div className="flex items-start gap-3">
        <span className="tnum grid size-7 shrink-0 place-items-center rounded-xl border border-[var(--color-line2)] bg-[var(--color-panel)] text-xs font-semibold text-[var(--color-mute)]">
          <span className="sr-only">Urutan </span>
          {langkah.urutan}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h5 className="font-semibold">{namaJenis}</h5>
            <Badge tone={meta.tone}>{meta.label}</Badge>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-mute)]">{langkah.alasan}</p>
          {langkah.alasan_ubah ? (
            <div className="mt-2 rounded-xl border border-[rgba(177,140,255,.24)] bg-[rgba(177,140,255,.08)] px-3 py-2 text-xs leading-relaxed text-[var(--color-violet)]">
              <span className="font-semibold">Alasan perubahan:</span> {langkah.alasan_ubah}
            </div>
          ) : null}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--color-mute)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock size={13} aria-hidden="true" />
              {langkah.dijalankan_pada ? tanggalJam(langkah.dijalankan_pada) : 'Belum dijalankan'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileText size={13} aria-hidden="true" />
              Log agen:{' '}
              <span className="mono text-[var(--color-ink)]">
                {langkah.agent_log_id !== null ? `#${langkah.agent_log_id}` : '—'}
              </span>
            </span>
          </div>
          <div className="mt-3">
            <div className="mb-1.5 text-[11px] font-semibold tracking-[.13em] text-[var(--color-dim)] uppercase">
              Hasil
            </div>
            <pre
              tabIndex={0}
              aria-label={`Hasil langkah ${namaJenis}`}
              className={cn(
                'mono scroll-thin max-h-64 overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-xs leading-relaxed break-words whitespace-pre-wrap',
                adaHasil ? 'text-[var(--color-ink)]' : 'text-[var(--color-dim)]',
              )}
            >
              {hasilTeks}
            </pre>
          </div>
        </div>
      </div>
    </li>
  )
}

function DetailBody({ data }: { data: RencanaDetail }) {
  const status = STATUS_RENCANA[data.status]

  const kelompok = useMemo<KelompokVersi[]>(() => {
    const peta = new Map<number, LangkahRencana[]>()
    for (const langkah of data.langkah) {
      const ada = peta.get(langkah.versi)
      if (ada) ada.push(langkah)
      else peta.set(langkah.versi, [langkah])
    }
    return [...peta.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([versi, daftar]) => ({
        versi,
        langkah: [...daftar].sort((a, b) => a.urutan - b.urutan),
      }))
  }, [data.langkah])

  const versiTerbaru = useMemo(() => {
    let maks = data.versi
    for (const langkah of data.langkah) {
      if (langkah.versi > maks) maks = langkah.versi
    }
    return maks
  }, [data.versi, data.langkah])

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow mb-1">Tujuan</div>
          <h3 className="display text-2xl leading-tight font-semibold">{data.tujuan}</h3>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <UserRound size={15} className="shrink-0 text-[var(--color-mute)]" aria-hidden="true" />
          <span className="truncate text-sm font-medium">{namaPelanggan(data)}</span>
        </div>
        <a
          href={waLink(data.nomor_customer)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--color-lime)] hover:underline"
          aria-label={`Hubungi ${namaPelanggan(data)} via WhatsApp ${waTampil(data.nomor_customer)}`}
        >
          <MessageCircle size={14} aria-hidden="true" />
          {waTampil(data.nomor_customer)}
        </a>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <MetaItem label="Versi">{`Versi ${data.versi}`}</MetaItem>
        <MetaItem label="Luas">{data.luas_m2 === null ? '—' : `${angka(data.luas_m2)} m²`}</MetaItem>
        <MetaItem label="Jenis bata">{data.jenis_bata ? labelJenis(data.jenis_bata) : '—'}</MetaItem>
        <MetaItem label="Budget">{data.budget === null ? '—' : rupiah(data.budget)}</MetaItem>
        <MetaItem label="Status order">
          {data.status_order ? (
            <Badge tone={ORDER_STATUS[data.status_order].tone}>{ORDER_STATUS[data.status_order].label}</Badge>
          ) : (
            <span className="text-[var(--color-mute)]">Belum ada order</span>
          )}
        </MetaItem>
        <MetaItem label="Pelanggan">{`#${data.customer_id}`}</MetaItem>
        <MetaItem label="Dibuat">{tanggalJam(data.created_at)}</MetaItem>
        <MetaItem label="Diubah">{tanggalJam(data.diubah_pada)}</MetaItem>
      </div>

      {data.order_id !== null ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(124,140,255,.2)] bg-[rgba(124,140,255,.06)] px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Receipt size={15} className="text-[var(--color-lime)]" aria-hidden="true" />
              Order #{data.order_id}
            </div>
            {data.status_order ? (
              <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                Status order: {ORDER_STATUS[data.status_order].label}
              </div>
            ) : null}
          </div>
          <Link
            to={`/admin/transaksi/${data.order_id}`}
            className="btn btn-outline btn-sm"
            aria-label={`Buka detail order #${data.order_id}`}
          >
            Buka order <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      <div className="mt-4 flex gap-3 rounded-xl border border-[rgba(240,179,91,.24)] bg-[rgba(240,179,91,.08)] p-3">
        <Info size={16} className="mt-0.5 shrink-0 text-[var(--color-amber)]" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-[.13em] text-[var(--color-amber)] uppercase">Catatan</div>
          <p className="mt-1 text-sm leading-relaxed text-[var(--color-ink)]">{data.catatan || '—'}</p>
        </div>
      </div>

      <section className="mt-6" aria-labelledby={`judul-langkah-${data.id}`}>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="eyebrow">Riwayat versi</div>
            <h3 id={`judul-langkah-${data.id}`} className="mt-1 font-semibold">
              Langkah rencana
            </h3>
          </div>
          <Badge tone="neutral">{angka(data.langkah.length)} langkah</Badge>
        </div>
        {kelompok.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-line2)] px-4 py-5 text-center text-sm text-[var(--color-mute)]">
            Belum ada langkah yang tercatat untuk rencana ini.
          </div>
        ) : (
          <div className="space-y-5">
            {kelompok.map((grup) => (
              <section key={grup.versi} aria-labelledby={`versi-${data.id}-${grup.versi}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 id={`versi-${data.id}-${grup.versi}`} className="text-sm font-semibold">
                    Versi {grup.versi}
                  </h4>
                  {grup.versi === versiTerbaru ? (
                    <Badge tone="lime">Terbaru</Badge>
                  ) : (
                    <Badge tone="neutral">Riwayat</Badge>
                  )}
                  <span className="text-xs text-[var(--color-mute)]">{angka(grup.langkah.length)} langkah</span>
                </div>
                <ol className="space-y-2.5">
                  {grup.langkah.map((langkah) => (
                    <LangkahCard key={`${grup.versi}-${langkah.urutan}-${langkah.jenis}`} langkah={langkah} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function DetailRencana({
  id,
  refreshToken,
  onClose,
  judulTampil,
}: {
  id: number
  refreshToken: number
  onClose?: () => void
  judulTampil: boolean
}) {
  const detail = useAsyncData<RencanaDetail>(
    () => api.get<RencanaDetail>(`/rencana/${id}`),
    [id, refreshToken],
  )

  const aksi = (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={detail.reload}
        disabled={detail.loading}
        aria-label="Muat ulang detail rencana"
      >
        <RefreshCw size={14} className={detail.loading ? 'animate-spin' : undefined} aria-hidden="true" />
        Refresh
      </button>
      {onClose ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onClose}
          aria-label="Tutup detail rencana"
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )

  const isi =
    detail.loading && !detail.data ? (
      <div className="space-y-3" role="status" aria-live="polite">
        <span className="sr-only">Memuat detail rencana…</span>
        <div className="skeleton h-24 rounded-2xl" />
        <div className="skeleton h-32 rounded-2xl" />
        <div className="skeleton h-44 rounded-2xl" />
      </div>
    ) : detail.error && !detail.data ? (
      <div>
        <Alert message={`Gagal memuat detail rencana: ${detail.error}`} ok={false} />
        <button type="button" className="btn btn-outline btn-sm" onClick={detail.reload}>
          <RefreshCw size={14} aria-hidden="true" /> Coba lagi
        </button>
      </div>
    ) : detail.data ? (
      <>
        {detail.error ? (
          <Alert message={`Gagal memuat ulang detail rencana: ${detail.error}`} ok={false} />
        ) : null}
        <DetailBody data={detail.data} />
      </>
    ) : (
      <div className="text-sm text-[var(--color-mute)]">Pilih rencana untuk melihat detail.</div>
    )

  if (!judulTampil) {
    return (
      <div>
        <div className="mb-4 flex items-center justify-end">{aksi}</div>
        {isi}
      </div>
    )
  }

  return (
    <div>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--color-line)] bg-[var(--color-panel)] px-5 py-4">
        <div>
          <div className="eyebrow mb-1">Rencana #{id}</div>
          <h2 className="display text-xl font-semibold">Detail rencana</h2>
        </div>
        {aksi}
      </div>
      <div className="p-5">{isi}</div>
    </div>
  )
}

export default function PlansPage() {
  const daftar = useAsyncData<Rencana[]>(() => getAllPages<Rencana>('/rencana'), [])
  const [status, setStatus] = useState<FilterStatus>('semua')
  const [cari, setCari] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const lebar = useLayarLebar()

  useEffect(() => {
    if (lebar || selectedId === null) return
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lebar, selectedId])

  const data = daftar.data
  const daftarData = useMemo(() => data ?? [], [data])

  const ringkas = useMemo(() => {
    const hitung: Record<Rencana['status'], number> = { aktif: 0, selesai: 0, dihentikan: 0 }
    for (const r of daftarData) hitung[r.status] += 1
    return { total: daftarData.length, ...hitung }
  }, [daftarData])

  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase()
    const qAngka = q.replace(/[^0-9]/g, '')
    return daftarData
      .filter((r) => {
        if (status !== 'semua' && r.status !== status) return false
        if (!q) return true
        const teks =
          `${r.tujuan} ${r.nama_customer ?? ''} ${r.nomor_customer} ${nomorWa(r.nomor_customer)}`.toLowerCase()
        if (teks.includes(q)) return true
        return qAngka.length >= 3 && nomorWa(r.nomor_customer).includes(qAngka)
      })
      .sort((a, b) => {
        const waktu = new Date(b.diubah_pada).getTime() - new Date(a.diubah_pada).getTime()
        return (Number.isNaN(waktu) ? 0 : waktu) || b.id - a.id
      })
  }, [daftarData, status, cari])

  const memuatAwal = daftar.loading && daftar.data === null
  const adaFilter = cari.trim() !== '' || status !== 'semua'

  function jumlahStatus(kunci: FilterStatus): number {
    return kunci === 'semua' ? ringkas.total : ringkas[kunci]
  }

  function resetFilter(): void {
    setCari('')
    setStatus('semua')
  }

  function muatUlang(): void {
    daftar.reload()
    setRefreshToken((nilai) => nilai + 1)
  }

  return (
    <>
      <PageHead
        eyebrow="AI & inventaris"
        title="Rencana kerja AI"
        desc="Pantau rencana yang disusun AI untuk pelanggan, termasuk langkah, hasil, dan riwayat versinya. Halaman ini hanya untuk membaca."
        action={
          <button
            type="button"
            className="btn btn-outline"
            onClick={muatUlang}
            disabled={daftar.loading}
            aria-label="Muat ulang daftar dan detail rencana"
          >
            <RefreshCw size={16} className={daftar.loading ? 'animate-spin' : undefined} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Total rencana"
          value={data === null ? '—' : angka(ringkas.total)}
          tone="violet"
          sub="Seluruh rencana kerja AI"
        />
        <Stat
          label="Aktif"
          value={data === null ? '—' : angka(ringkas.aktif)}
          tone="sky"
          sub="Sedang berjalan"
        />
        <Stat
          label="Selesai"
          value={data === null ? '—' : angka(ringkas.selesai)}
          tone="lime"
          sub="Sudah tuntas"
        />
        <Stat
          label="Dihentikan"
          value={data === null ? '—' : angka(ringkas.dihentikan)}
          tone="coral"
          sub="Tidak dilanjutkan"
        />
      </div>

      <section className="card mt-5 mb-5 p-4" aria-label="Filter rencana">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="label" id="label-status-rencana">
              Status rencana
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="label-status-rencana">
              {TAB_STATUS.map((tab) => (
                <button
                  key={tab.kunci}
                  type="button"
                  className={cn('chip', status === tab.kunci && 'chip-on')}
                  onClick={() => setStatus(tab.kunci)}
                  aria-pressed={status === tab.kunci}
                >
                  {tab.label}
                  <span
                    className={cn(
                      'tnum text-[11px]',
                      status === tab.kunci ? 'opacity-70' : 'text-[var(--color-dim)]',
                    )}
                  >
                    {angka(jumlahStatus(tab.kunci))}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="w-full lg:max-w-sm">
            <label className="label" htmlFor="cari-rencana">
              Cari rencana
            </label>
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                aria-hidden="true"
              />
              <input
                id="cari-rencana"
                className="input pr-10 pl-10"
                placeholder="Cari nama pelanggan, nomor WA, atau tujuan…"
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
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
          <span>
            Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
            <span className="tnum text-[var(--color-ink)]">{angka(daftarData.length)}</span> rencana
          </span>
          {adaFilter ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
              <RotateCcw size={14} aria-hidden="true" /> Reset filter
            </button>
          ) : null}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <div className="min-w-0">
          {daftar.error ? (
            <Alert message={`Gagal memuat daftar rencana: ${daftar.error}`} ok={false} />
          ) : null}

          {memuatAwal ? (
            <div className="space-y-3" role="status" aria-live="polite">
              <span className="sr-only">Memuat daftar rencana…</span>
              {[0, 1, 2].map((n) => (
                <div key={n} className="card p-4">
                  <div className="skeleton h-5 w-2/3 rounded-lg" />
                  <div className="skeleton mt-3 h-4 w-1/2 rounded-lg" />
                  <div className="skeleton mt-4 h-20 rounded-xl" />
                </div>
              ))}
            </div>
          ) : daftar.data === null && daftar.error ? (
            <Empty
              title="Daftar rencana belum dapat dimuat"
              desc="Periksa koneksi ke server, lalu muat ulang halaman ini."
              action={
                <button type="button" className="btn btn-outline btn-sm" onClick={daftar.reload}>
                  <RefreshCw size={14} aria-hidden="true" /> Coba lagi
                </button>
              }
            />
          ) : daftarData.length === 0 ? (
            <Empty
              title="Belum ada rencana kerja"
              desc="Rencana yang disusun AI untuk pelanggan akan muncul di sini."
            />
          ) : hasil.length === 0 ? (
            <Empty
              title="Tidak ada rencana yang cocok"
              desc="Coba kata kunci lain atau longgarkan filter status rencana."
              action={
                <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset filter
                </button>
              }
            />
          ) : (
            <div className="space-y-3">
              {hasil.map((r) => {
                const meta = STATUS_RENCANA[r.status]
                const terpilih = selectedId === r.id
                const statusOrder = r.status_order ? ORDER_STATUS[r.status_order] : null
                return (
                  <article
                    key={r.id}
                    className={cn(
                      'card p-4 transition-colors',
                      terpilih
                        ? 'border-[rgba(124,140,255,.42)] bg-[rgba(124,140,255,.035)]'
                        : 'card-hover',
                    )}
                  >
                    <button
                      type="button"
                      className="block w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-lime)]"
                      onClick={() => setSelectedId(r.id)}
                      aria-pressed={terpilih}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                            <Badge tone="neutral">v{r.versi}</Badge>
                            <span className="mono text-[11px] text-[var(--color-dim)]">#{r.id}</span>
                          </div>
                          <h3 className="mt-2 leading-snug font-semibold">{r.tujuan}</h3>
                          <div className="mt-1 flex items-center gap-1.5 text-sm text-[var(--color-mute)]">
                            <UserRound size={14} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">{namaPelanggan(r)}</span>
                          </div>
                        </div>
                        <ChevronRight
                          size={18}
                          className={cn(
                            'mt-1 shrink-0',
                            terpilih ? 'text-[var(--color-lime)]' : 'text-[var(--color-dim)]',
                          )}
                          aria-hidden="true"
                        />
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                          <div className="text-[10px] font-semibold tracking-[.1em] text-[var(--color-dim)] uppercase">
                            Luas
                          </div>
                          <div className="tnum mt-0.5 text-sm font-medium">
                            {r.luas_m2 === null ? '—' : `${angka(r.luas_m2)} m²`}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                          <div className="text-[10px] font-semibold tracking-[.1em] text-[var(--color-dim)] uppercase">
                            Jenis bata
                          </div>
                          <div className="mt-0.5 truncate text-sm font-medium">
                            {r.jenis_bata ? labelJenis(r.jenis_bata) : '—'}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                          <div className="text-[10px] font-semibold tracking-[.1em] text-[var(--color-dim)] uppercase">
                            Budget
                          </div>
                          <div className="tnum mt-0.5 text-sm font-medium">
                            {r.budget === null ? '—' : rupiah(r.budget)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                          <div className="text-[10px] font-semibold tracking-[.1em] text-[var(--color-dim)] uppercase">
                            Status order
                          </div>
                          <div className="mt-1 flex flex-wrap">
                            {statusOrder ? (
                              <Badge tone={statusOrder.tone}>{statusOrder.label}</Badge>
                            ) : (
                              <span className="text-sm text-[var(--color-mute)]">Belum ada order</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--color-mute)]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={12} aria-hidden="true" /> Dibuat {tanggalJam(r.created_at)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} aria-hidden="true" /> Diubah {tanggalJam(r.diubah_pada)}
                        </span>
                      </div>
                    </button>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-line)] pt-3">
                      <a
                        href={waLink(r.nomor_customer)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--color-lime)] hover:underline"
                        aria-label={`Hubungi ${namaPelanggan(r)} via WhatsApp ${waTampil(r.nomor_customer)}`}
                      >
                        <MessageCircle size={14} aria-hidden="true" />
                        {waTampil(r.nomor_customer)}
                      </a>
                      {r.order_id !== null ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-mute)]">
                          <Receipt size={12} aria-hidden="true" /> Order #{r.order_id}
                        </span>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>

        {lebar ? (
          <aside className="min-w-0">
            {selectedId === null ? (
              <div className="card-solid sticky top-24 flex flex-col items-center justify-center p-8 text-center">
                <div className="grid size-11 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-dim)]">
                  <Brain size={20} aria-hidden="true" />
                </div>
                <div className="mt-3 font-medium">Pilih rencana</div>
                <p className="mt-1 max-w-xs text-sm leading-relaxed text-[var(--color-mute)]">
                  Klik salah satu rencana di daftar untuk melihat langkah, hasil, dan riwayat versinya.
                </p>
              </div>
            ) : (
              <div className="card-solid sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto scroll-thin">
                <DetailRencana
                  key={selectedId}
                  id={selectedId}
                  refreshToken={refreshToken}
                  onClose={() => setSelectedId(null)}
                  judulTampil
                />
              </div>
            )}
          </aside>
        ) : null}
      </div>

      {!lebar && selectedId !== null ? (
        <Modal
          open
          onClose={() => setSelectedId(null)}
          title="Detail rencana"
          desc={`Rencana #${selectedId}`}
          wide
        >
          <DetailRencana
            key={selectedId}
            id={selectedId}
            refreshToken={refreshToken}
            judulTampil={false}
          />
        </Modal>
      ) : null}
    </>
  )
}
