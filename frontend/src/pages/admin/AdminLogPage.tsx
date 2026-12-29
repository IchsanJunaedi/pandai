import { useState } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  User,
} from '../../components/ikon'
import type { TipeIkon } from '../../components/ikon'
import { Alert, Empty, PageHead, cn } from '../../components/ui'
import { api, buildQuery } from '../../lib/api'
import { angka, tanggalJam } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import type { LogAdmin, LogAgen, Page } from '../../lib/types'
import { Pilih } from '../../components/Pilih'
import { daftarPerubahan } from './perubahan'

type TabLog = 'admin' | 'agen'

interface OpsiAksi {
  value: string
  label: string
}

interface GrupAksi {
  label: string
  opsi: OpsiAksi[]
}

interface FilterAdmin {
  aksi: string
  dari: string
  sampai: string
}

interface FilterAgen {
  tool: string
}

const TAB_LOG: { id: TabLog; label: string; Icon: TipeIkon }[] = [
  { id: 'admin', label: 'Catatan admin', Icon: ShieldCheck },
  { id: 'agen', label: 'Catatan AI', Icon: Bot },
]

const PER_HALAMAN = 20
const POLA_TANGGAL = /^\d{4}-\d{2}-\d{2}$/

const GRUP_AKSI: GrupAksi[] = [
  {
    label: 'Masuk dan keluar',
    opsi: [
      { value: 'login', label: 'Masuk' },
      { value: 'logout', label: 'Keluar' },
    ],
  },
  {
    label: 'Pesanan dan pembayaran',
    opsi: [
      { value: 'setujui_order', label: 'Setujui order' },
      { value: 'tolak_order', label: 'Tolak order' },
      { value: 'ubah_order', label: 'Ubah order' },
      { value: 'batal_order', label: 'Batalkan order' },
      { value: 'pembayaran_lunas', label: 'Tandai pembayaran lunas' },
      { value: 'tolak_bukti_bayar', label: 'Tolak bukti bayar' },
      { value: 'link_bukti_baru', label: 'Kirim link bukti bayar baru' },
      { value: 'refund', label: 'Catat refund' },
      { value: 'siapkan', label: 'Siapkan barang' },
      { value: 'serahkan_order', label: 'Serahkan order di toko' },
      { value: 'terima_bukti_kirim', label: 'Terima bukti kirim' },
      { value: 'putuskan_gagal_kirim', label: 'Putuskan kiriman gagal' },
      { value: 'penjualan_kasir', label: 'Penjualan kasir' },
      { value: 'bayar_bon', label: 'Bayar bon' },
      { value: 'koreksi_bon', label: 'Kurangi bon' },
      { value: 'setujui_pengingat', label: 'Setujui pengingat' },
    ],
  },
  {
    label: 'Penggantian barang',
    opsi: [
      { value: 'buat_penggantian', label: 'Buat penggantian' },
      { value: 'jadwalkan_penggantian', label: 'Jadwalkan penggantian' },
      { value: 'barang_kembali', label: 'Catat barang kembali' },
      { value: 'selesaikan_penggantian', label: 'Selesaikan penggantian' },
      { value: 'tolak_bukti_penggantian', label: 'Tolak bukti penggantian' },
      { value: 'batal_penggantian', label: 'Batalkan penggantian' },
    ],
  },
  {
    label: 'Produk dan stok',
    opsi: [
      { value: 'tambah_produk', label: 'Tambah produk' },
      { value: 'ubah_produk', label: 'Ubah produk' },
      { value: 'stok_masuk', label: 'Stok masuk' },
      { value: 'opname', label: 'Hitung ulang stok' },
      { value: 'restok_disetujui', label: 'Setujui saran restok' },
      { value: 'restok_ditolak', label: 'Tolak saran restok' },
      { value: 'tutup_permintaan', label: 'Tidak menyediakan barang dicari' },
      { value: 'abaikan_permintaan', label: 'Keluarkan pencari barang' },
      { value: 'hubungkan_permintaan', label: 'Hubungkan barang dicari' },
      { value: 'tawarkan_sisa', label: 'Tawarkan barang sisa' },
      { value: 'berhenti_sisa', label: 'Berhenti tawarkan barang sisa' },
    ],
  },
  {
    label: 'Toko dan pelanggan',
    opsi: [
      { value: 'ubah_tarif_ongkir', label: 'Ubah tarif ongkir' },
      { value: 'ubah_info_toko', label: 'Ubah info toko' },
      { value: 'ubah_pelanggan', label: 'Ubah pelanggan' },
      { value: 'balas_customer', label: 'Balas pelanggan' },
    ],
  },
]

const TOOL_AGEN: Record<string, string> = {
  cari_produk: 'Mencari barang',
  cek_stok_harga: 'Mengecek stok dan harga',
  bandingkan_produk: 'Membandingkan barang',
  hitung_kebutuhan: 'Menghitung kebutuhan bahan',
  buat_draf_order: 'Membuat draf pesanan',
  konfirmasi_order: 'Meneruskan pesanan yang disetujui pelanggan',
  batalkan_order: 'Membatalkan pesanan',
  cek_status_order: 'Mengecek status pesanan',
  teruskan_ke_admin: 'Meneruskan pertanyaan ke admin',
  buat_rencana: 'Menyusun rencana kerja',
  jalankan_langkah: 'Menjalankan rencana kerja',
  ubah_rencana: 'Mengubah rencana kerja',
}

const FILTER_ADMIN_AWAL: FilterAdmin = {
  aksi: '',
  dari: '',
  sampai: '',
}

const FILTER_AGEN_AWAL: FilterAgen = {
  tool: '',
}

function jsonRapi(value: unknown): string {
  if (value === undefined) return 'null'
  try {
    return JSON.stringify(value, null, 2) ?? 'null'
  } catch {
    return String(value)
  }
}

function JsonBlock({ value, label }: { value: unknown; label: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-[11px] font-semibold text-[var(--color-dim)]">
        {label}
      </div>
      <pre
        tabIndex={0}
        aria-label={`${label} dalam format JSON`}
        className="scroll-thin mono max-h-72 overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-[11.5px] leading-relaxed whitespace-pre text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lime)]"
      >
        {jsonRapi(value)}
      </pre>
    </div>
  )
}

function ExpandableSection({
  judul,
  ringkasan,
  children,
}: {
  judul: string
  ringkasan?: string
  children: ReactNode
}) {
  return (
    <details className="group rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)]/70">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lime)] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight
            size={15}
            className="shrink-0 text-[var(--color-dim)] transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
          <span className="truncate">{judul}</span>
        </span>
        {ringkasan ? (
          <span className="shrink-0 text-[11px] font-normal text-[var(--color-dim)]">{ringkasan}</span>
        ) : null}
      </summary>
      <div className="border-t border-[var(--color-line)] p-3.5">{children}</div>
    </details>
  )
}

function RincianPerubahan({ sebelum, sesudah }: { sebelum: unknown; sesudah: unknown }) {
  const baris = daftarPerubahan(sebelum, sesudah)
  if (baris.length === 0) return null
  return (
    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {baris.map((b) => (
        <div key={b.label} className="flex min-w-0 gap-1.5">
          <dt className="shrink-0 text-[var(--color-mute)]">{b.label}</dt>
          <dd className="min-w-0 break-words">{b.nilai}</dd>
        </div>
      ))}
    </dl>
  )
}

function Pagination({
  halaman,
  totalHalaman,
  total,
  perHalaman,
  loading,
  onPrev,
  onNext,
  label,
}: {
  halaman: number
  totalHalaman: number
  total: number
  perHalaman: number
  loading: boolean
  onPrev: () => void
  onNext: () => void
  label: string
}) {
  const awal = total === 0 ? 0 : (halaman - 1) * perHalaman + 1
  const akhir = Math.min(total, halaman * perHalaman)
  return (
    <nav
      aria-label={label}
      className="card mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-xs leading-relaxed text-[var(--color-mute)]">
        Menampilkan{' '}
        <span className="tnum text-[var(--color-ink)]">
          {angka(awal)}–{angka(akhir)}
        </span>{' '}
        dari <span className="tnum text-[var(--color-ink)]">{angka(total)}</span> catatan, halaman{' '}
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

function LoadingCard({ pesan }: { pesan: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="card flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      <span className="grid size-7 place-items-center text-[var(--color-lime)]">
        <Loader2 size={20} className="animate-spin" aria-hidden="true" />
      </span>
      <span className="text-sm text-[var(--color-mute)]">{pesan}</span>
    </div>
  )
}

function ErrorCard({
  pesan,
  onRetry,
  loading,
}: {
  pesan: string
  onRetry: () => void
  loading: boolean
}) {
  return (
    <div className="card p-5">
      <Alert message={pesan} ok={false} />
      <button type="button" className="btn btn-outline" onClick={onRetry} disabled={loading}>
        <RefreshCw size={15} className={cn(loading && 'animate-spin')} aria-hidden="true" /> Coba lagi
      </button>
    </div>
  )
}

function AdminLogPanel() {
  const [draft, setDraft] = useState<FilterAdmin>(FILTER_ADMIN_AWAL)
  const [terapan, setTerapan] = useState<FilterAdmin>(FILTER_ADMIN_AWAL)
  const [halaman, setHalaman] = useState(1)
  const [pesanFilter, setPesanFilter] = useState('')

  const sumber = useAsyncData<Page<LogAdmin>>(() => {
    const query = buildQuery({
      halaman,
      per_halaman: PER_HALAMAN,
      aksi: terapan.aksi || undefined,
      dari: terapan.dari || undefined,
      sampai: terapan.sampai || undefined,
    })
    return api.get<Page<LogAdmin>>(`/log-admin${query}`)
  }, [halaman, terapan])

  const data = sumber.data
  const totalHalaman = data ? Math.max(1, Math.ceil(data.total / Math.max(1, data.per_halaman))) : 1
  const halamanTampil = data?.halaman ?? halaman
  const perHalamanTampil = data?.per_halaman ?? PER_HALAMAN
  const halamanDiLuarJangkauan = Boolean(data && data.data.length === 0 && data.total > 0 && halaman > totalHalaman)

  const adaFilterTerapan = Boolean(terapan.aksi || terapan.dari || terapan.sampai)
  const terapanDefault =
    terapan.aksi === '' &&
    terapan.dari === '' &&
    terapan.sampai === ''
  const formBerubah =
    draft.aksi !== terapan.aksi ||
    draft.dari !== terapan.dari ||
    draft.sampai !== terapan.sampai
  const bisaReset = formBerubah || !terapanDefault || halaman !== 1 || pesanFilter !== ''

  function ubahDraft(patch: Partial<FilterAdmin>) {
    setDraft((sebelumnya) => ({ ...sebelumnya, ...patch }))
    if (pesanFilter) setPesanFilter('')
  }

  function terapkan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if ((draft.dari && !POLA_TANGGAL.test(draft.dari)) || (draft.sampai && !POLA_TANGGAL.test(draft.sampai))) {
      setPesanFilter('Tanggalnya belum benar.')
      return
    }
    if (draft.dari && draft.sampai && draft.dari > draft.sampai) {
      setPesanFilter('Tanggal dari tidak boleh setelah tanggal sampai.')
      return
    }
    setPesanFilter('')
    setHalaman(1)
    setTerapan({
      aksi: draft.aksi,
      dari: draft.dari,
      sampai: draft.sampai,
    })
  }

  function reset() {
    setDraft(FILTER_ADMIN_AWAL)
    setTerapan(FILTER_ADMIN_AWAL)
    setHalaman(1)
    setPesanFilter('')
  }

  return (
    <>
      {pesanFilter ? (
        <div role="alert">
          <Alert message={pesanFilter} ok={false} />
        </div>
      ) : null}

      <section className="card mb-5 p-4 md:p-5">
        <form onSubmit={terapkan} noValidate>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 sm:col-span-2 xl:col-span-2">
              <label className="label" htmlFor="admin-filter-aksi">
                Tindakan
              </label>
              <Pilih
                id="admin-filter-aksi"
                value={draft.aksi}
                onChange={(e) => ubahDraft({ aksi: e.target.value })}
              >
                <option value="">Semua tindakan</option>
                {GRUP_AKSI.map((grup) => (
                  <optgroup key={grup.label} label={grup.label}>
                    {grup.opsi.map((opsi) => (
                      <option key={opsi.value} value={opsi.value}>
                        {opsi.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Pilih>
            </div>

            <div className="min-w-0">
              <label className="label" htmlFor="admin-filter-dari">
                Dari tanggal
              </label>
              <input
                id="admin-filter-dari"
                type="date"
                className="input"
                value={draft.dari}
                max={draft.sampai || undefined}
                onChange={(e) => ubahDraft({ dari: e.target.value })}
              />
            </div>

            <div className="min-w-0">
              <label className="label" htmlFor="admin-filter-sampai">
                Sampai tanggal
              </label>
              <input
                id="admin-filter-sampai"
                type="date"
                className="input"
                value={draft.sampai}
                min={draft.dari || undefined}
                onChange={(e) => ubahDraft({ sampai: e.target.value })}
              />
            </div>

          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <button type="button" className="btn btn-ghost" onClick={reset} disabled={!bisaReset}>
              <RotateCcw size={15} aria-hidden="true" /> Hapus filter
            </button>
            <button type="submit" className="btn btn-primary">
              <Search size={15} aria-hidden="true" /> Cari
            </button>
          </div>
        </form>
      </section>

      {sumber.error && data ? (
        <div role="alert">
          <Alert message={sumber.error} ok={false} />
        </div>
      ) : null}

      {data ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--color-mute)]">
          <span>
            Total <span className="tnum text-[var(--color-ink)]">{angka(data.total)}</span> catatan
            {adaFilterTerapan ? ' sesuai filter aktif' : ''}.
          </span>
          {sumber.loading ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--color-lime)]" role="status" aria-live="polite">
              <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Memperbarui data…
            </span>
          ) : null}
        </div>
      ) : null}

      {sumber.loading && !data ? (
        <LoadingCard pesan="Memuat catatan…" />
      ) : !data ? (
        sumber.error ? (
          <ErrorCard pesan={sumber.error} onRetry={sumber.reload} loading={sumber.loading} />
        ) : null
      ) : data.data.length === 0 ? (
        halamanDiLuarJangkauan ? (
          <Empty
            title="Halaman ini berada di luar jangkauan"
            desc={`Data terbaru hanya mencakup ${angka(totalHalaman)} halaman. Kembali ke halaman pertama untuk melihat catatan terbaru.`}
            action={
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setHalaman(1)}>
                <RotateCcw size={14} aria-hidden="true" /> Ke halaman pertama
              </button>
            }
          />
        ) : (
          <Empty
            title={adaFilterTerapan ? 'Tidak ada catatan yang cocok' : 'Belum ada catatan'}
            desc={
              adaFilterTerapan
                ? 'Tidak ada catatan yang cocok dengan filter aktif. Coba tanggal atau tindakan lain.'
                : 'Tindakan admin akan muncul di sini setelah ada aktivitas yang tercatat.'
            }
            action={
              adaFilterTerapan ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={reset}>
                  <RotateCcw size={14} aria-hidden="true" /> Hapus filter
                </button>
              ) : undefined
            }
          />
        )
      ) : (
        <>
          <div className="space-y-3" aria-busy={sumber.loading}>
            {data.data.map((log) => (
              <article key={log.id} className="card p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--color-mute)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={13} className="text-[var(--color-dim)]" aria-hidden="true" />
                      <span className="tnum">{tanggalJam(log.created_at)}</span>
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <User size={13} className="shrink-0 text-[var(--color-dim)]" aria-hidden="true" />
                      <span className="truncate font-medium text-[var(--color-ink)]">{log.admin}</span>
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 basis-64 text-base leading-snug font-medium text-[var(--color-ink)]">
                    {log.keterangan}
                  </p>
                  {log.order_id != null ? (
                    <Link to={`/admin/transaksi/${log.order_id}`} className="btn btn-outline btn-sm shrink-0">
                      Order #{log.order_id} <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>

                <RincianPerubahan sebelum={log.sebelum} sesudah={log.sesudah} />
              </article>
            ))}
          </div>
          <Pagination
            halaman={halamanTampil}
            totalHalaman={totalHalaman}
            total={data.total}
            perHalaman={perHalamanTampil}
            loading={sumber.loading}
            onPrev={() => setHalaman((h) => Math.max(1, h - 1))}
            onNext={() => setHalaman((h) => Math.min(totalHalaman, h + 1))}
            label="Navigasi halaman log admin"
          />
        </>
      )}
    </>
  )
}

function AgentLogPanel() {
  const [draft, setDraft] = useState<FilterAgen>(FILTER_AGEN_AWAL)
  const [terapan, setTerapan] = useState<FilterAgen>(FILTER_AGEN_AWAL)
  const [halaman, setHalaman] = useState(1)
  const [pesanFilter, setPesanFilter] = useState('')

  const sumber = useAsyncData<Page<LogAgen>>(() => {
    const query = buildQuery({
      halaman,
      per_halaman: PER_HALAMAN,
      tool: terapan.tool || undefined,
    })
    return api.get<Page<LogAgen>>(`/log-agen${query}`)
  }, [halaman, terapan])

  const data = sumber.data
  const totalHalaman = data ? Math.max(1, Math.ceil(data.total / Math.max(1, data.per_halaman))) : 1
  const halamanTampil = data?.halaman ?? halaman
  const perHalamanTampil = data?.per_halaman ?? PER_HALAMAN
  const halamanDiLuarJangkauan = Boolean(data && data.data.length === 0 && data.total > 0 && halaman > totalHalaman)

  const adaFilterTerapan = Boolean(terapan.tool)
  const terapanDefault =
    terapan.tool === ''
  const formBerubah =
    draft.tool !== terapan.tool
  const bisaReset = formBerubah || !terapanDefault || halaman !== 1 || pesanFilter !== ''

  function ubahDraft(patch: Partial<FilterAgen>) {
    setDraft((sebelumnya) => ({ ...sebelumnya, ...patch }))
    if (pesanFilter) setPesanFilter('')
  }

  function terapkan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const tool = draft.tool.trim()
    setPesanFilter('')
    setHalaman(1)
    setTerapan({
      tool,
    })
  }

  function reset() {
    setDraft(FILTER_AGEN_AWAL)
    setTerapan(FILTER_AGEN_AWAL)
    setHalaman(1)
    setPesanFilter('')
  }

  return (
    <>
      {pesanFilter ? (
        <div role="alert">
          <Alert message={pesanFilter} ok={false} />
        </div>
      ) : null}

      <section className="card mb-5 p-4 md:p-5">
        <form onSubmit={terapkan} noValidate>
          <div className="max-w-md">
            <div className="min-w-0 sm:col-span-1 xl:col-span-2">
              <label className="label" htmlFor="agen-filter-tool">
                Tindakan AI
              </label>
              <Pilih id="agen-filter-tool" value={draft.tool} onChange={(e) => ubahDraft({ tool: e.target.value })}>
                <option value="">Semua tindakan</option>
                {Object.entries(TOOL_AGEN).map(([tool, label]) => (
                  <option key={tool} value={tool}>
                    {label}
                  </option>
                ))}
              </Pilih>
            </div>

          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <button type="button" className="btn btn-ghost" onClick={reset} disabled={!bisaReset}>
              <RotateCcw size={15} aria-hidden="true" /> Hapus filter
            </button>
            <button type="submit" className="btn btn-primary">
              <Search size={15} aria-hidden="true" /> Cari
            </button>
          </div>
        </form>
      </section>

      {sumber.error && data ? (
        <div role="alert">
          <Alert message={sumber.error} ok={false} />
        </div>
      ) : null}

      {data ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--color-mute)]">
          <span>
            Total <span className="tnum text-[var(--color-ink)]">{angka(data.total)}</span> catatan
            {adaFilterTerapan ? ' sesuai filter aktif' : ''}.
          </span>
          {sumber.loading ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--color-lime)]" role="status" aria-live="polite">
              <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Memperbarui data…
            </span>
          ) : null}
        </div>
      ) : null}

      {sumber.loading && !data ? (
        <LoadingCard pesan="Memuat catatan…" />
      ) : !data ? (
        sumber.error ? (
          <ErrorCard pesan={sumber.error} onRetry={sumber.reload} loading={sumber.loading} />
        ) : null
      ) : data.data.length === 0 ? (
        halamanDiLuarJangkauan ? (
          <Empty
            title="Halaman ini berada di luar jangkauan"
            desc={`Data terbaru hanya mencakup ${angka(totalHalaman)} halaman. Kembali ke halaman pertama untuk melihat catatan terbaru.`}
            action={
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setHalaman(1)}>
                <RotateCcw size={14} aria-hidden="true" /> Ke halaman pertama
              </button>
            }
          />
        ) : (
          <Empty
            title={adaFilterTerapan ? 'Tidak ada catatan yang cocok' : 'Belum ada catatan'}
            desc={
              adaFilterTerapan
                ? 'Tidak ada catatan yang cocok dengan filter aktif. Coba tindakan lain.'
                : 'Yang dikerjakan AI untuk pelanggan akan muncul di sini.'
            }
            action={
              adaFilterTerapan ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={reset}>
                  <RotateCcw size={14} aria-hidden="true" /> Hapus filter
                </button>
              ) : undefined
            }
          />
        )
      ) : (
        <>
          <div className="space-y-3" aria-busy={sumber.loading}>
            {data.data.map((log) => (
              <article key={log.id} className="card p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--color-mute)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={13} className="text-[var(--color-dim)]" aria-hidden="true" />
                      <span className="tnum">{tanggalJam(log.created_at)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <User size={13} className="text-[var(--color-dim)]" aria-hidden="true" />
                      {log.customer_id != null ? (
                        <span className="font-medium text-[var(--color-ink)]">Pelanggan #{log.customer_id}</span>
                      ) : (
                        <span>Tanpa pelanggan</span>
                      )}
                    </span>
                  </div>
                </div>

                <p className="mt-3 mb-4 text-base leading-snug font-medium text-[var(--color-ink)]">
                  {TOOL_AGEN[log.tool] ?? log.tool.replaceAll('_', ' ')}
                </p>
                <ExpandableSection judul="Detail teknis" ringkasan={`${angka(log.durasi / 1000)} detik`}>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <JsonBlock value={log.argumen} label="Yang diminta AI" />
                    <JsonBlock value={log.hasil} label="Jawaban sistem" />
                  </div>
                </ExpandableSection>
              </article>
            ))}
          </div>
          <Pagination
            halaman={halamanTampil}
            totalHalaman={totalHalaman}
            total={data.total}
            perHalaman={perHalamanTampil}
            loading={sumber.loading}
            onPrev={() => setHalaman((h) => Math.max(1, h - 1))}
            onNext={() => setHalaman((h) => Math.min(totalHalaman, h + 1))}
            label="Navigasi halaman log agen"
          />
        </>
      )}
    </>
  )
}

export default function AdminLogPage() {
  const [tab, setTab] = useState<TabLog>('admin')

  function pindahTab(e: KeyboardEvent<HTMLButtonElement>, indeks: number) {
    let tujuan: number | null = null
    if (e.key === 'ArrowRight') tujuan = (indeks + 1) % TAB_LOG.length
    else if (e.key === 'ArrowLeft') tujuan = (indeks - 1 + TAB_LOG.length) % TAB_LOG.length
    else if (e.key === 'Home') tujuan = 0
    else if (e.key === 'End') tujuan = TAB_LOG.length - 1
    if (tujuan === null) return
    e.preventDefault()
    const target = TAB_LOG[tujuan]
    setTab(target.id)
    document.getElementById(`tab-${target.id}`)?.focus()
  }

  return (
    <>
      <PageHead
        title="Riwayat aktivitas"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Jenis log aktivitas">
        {TAB_LOG.map((item, indeks) => {
          const aktif = tab === item.id
          const Icon = item.Icon
          return (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={aktif}
              aria-controls={`panel-${item.id}`}
              tabIndex={aktif ? 0 : -1}
              className={cn('btn', aktif ? 'btn-primary' : 'btn-outline')}
              onClick={() => setTab(item.id)}
              onKeyDown={(e) => pindahTab(e, indeks)}
            >
              <Icon size={15} aria-hidden="true" /> {item.label}
            </button>
          )
        })}
      </div>

      <div key={tab} id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="rise">
        {tab === 'admin' ? <AdminLogPanel /> : <AgentLogPanel />}
      </div>
    </>
  )
}
