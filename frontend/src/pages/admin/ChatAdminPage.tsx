import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  FileText,
  Forward,
  History,
  Info,
  Loader2,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Alert, Badge, Empty, Modal, PageHead, Stat, cn } from '../../components/ui'
import { FileImage, useFileUrl } from '../../components/FileImage'
import { api, buildQuery, getAllPages, pesanError } from '../../lib/api'
import { angka, inisial, labelKey, rupiah, tanggalJam, waLink, waTampil } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  ChatMessage,
  CustomerDetail,
  Notification,
  Page,
  PengirimChat,
  Tone,
} from '../../lib/types'

const PER_HALAMAN_CHAT = 100
const BATAS_LIMIT_BON = 10 ** 12
const TEMPLATE_BALASAN = [
  { label: 'Siap diambil', teks: 'Halo, pesanan Anda sudah siap diambil di toko. Silakan datang pada jam buka toko. Terima kasih.' },
  { label: 'Sedang disiapkan', teks: 'Terima kasih, pesanan Anda sedang kami siapkan. Kami akan mengabari Anda kembali setelah siap.' },
  { label: 'Bukti diterima', teks: 'Terima kasih, bukti pembayaran sudah kami terima dan pesanan Anda segera kami proses.' },
  { label: 'Mohon maaf', teks: 'Mohon maaf atas ketidaknyamanannya. Kami sedang mengecek permintaan Anda dan akan segera memberi kabar.' },
]

const META_PENGIRIM: Record<
  PengirimChat,
  { label: string; Icon: LucideIcon; textClass: string; bubbleClass: string }
> = {
  customer: {
    label: 'Pelanggan',
    Icon: UserRound,
    textClass: 'text-[var(--color-dim)]',
    bubbleClass: 'chat-bubble-in',
  },
  ai: {
    label: 'Mandor AI',
    Icon: Sparkles,
    textClass: 'text-[var(--color-lime)]',
    bubbleClass: 'chat-bubble-out',
  },
  admin: {
    label: 'Admin toko',
    Icon: UserCheck,
    textClass: 'text-[var(--color-sky)]',
    bubbleClass:
      'rounded-[18px_4px_18px_18px] border border-[rgba(112,196,255,.24)] bg-[rgba(112,196,255,.12)]',
  },
  sistem: {
    label: 'Sistem',
    Icon: Bell,
    textClass: 'text-[var(--color-violet)]',
    bubbleClass:
      'rounded-[18px_4px_18px_18px] border border-[rgba(177,140,255,.24)] bg-[rgba(177,140,255,.10)]',
  },
}

const META_STATUS_KIRIM: Record<string, { label: string; color: string }> = {
  antre: { label: 'Antre', color: '#964805' },
  mengirim: { label: 'Mengirim', color: '#095f88' },
  terkirim: { label: 'Terkirim', color: '#0c7a52' },
  simulasi: { label: 'Simulasi', color: '#5236cf' },
  gagal: { label: 'Gagal', color: '#b42323' },
}

const META_JENIS_NOTIF: Record<string, { label: string; tone: Tone }> = {
  foto_customer: { label: 'Foto customer', tone: 'violet' },
  diteruskan: { label: 'Pertanyaan diteruskan', tone: 'amber' },
}

function waktuMs(value: string): number {
  const hasil = new Date(value).getTime()
  return Number.isFinite(hasil) ? hasil : 0
}

function nomorIdChat(id: string): number {
  const cocok = /-(\d+)$/.exec(id)
  return cocok ? Number(cocok[1]) : 0
}

function urutkanChat(pesan: ChatMessage[]): ChatMessage[] {
  const peta = new Map<string, ChatMessage>()
  for (const item of pesan) peta.set(item.id, item)
  return [...peta.values()].sort((a, b) => {
    const selisih = waktuMs(a.waktu) - waktuMs(b.waktu)
    if (selisih !== 0) return selisih
    const nomorA = nomorIdChat(a.id)
    const nomorB = nomorIdChat(b.id)
    if (nomorA !== nomorB) return nomorA - nomorB
    return a.id.localeCompare(b.id)
  })
}

function namaPelanggan(c: Pick<CustomerDetail, 'nama' | 'nomor_wa'>): string {
  const nama = c.nama?.trim()
  return nama ? nama : waTampil(c.nomor_wa)
}

function inisialPelanggan(c: Pick<CustomerDetail, 'nama' | 'nomor_wa'>): string {
  const nama = c.nama?.trim()
  if (nama) return inisial(nama)
  const digit = c.nomor_wa.replace(/[^0-9]/g, '')
  return digit.slice(-2) || 'WA'
}

function cocokCari(c: CustomerDetail, kueri: string): boolean {
  if (!kueri) return true
  const teks = `${c.nama ?? ''} ${c.nomor_wa} ${c.alamat ?? ''}`.toLowerCase()
  if (teks.includes(kueri)) return true
  const digit = kueri.replace(/[^0-9]/g, '')
  if (!digit) return false
  const nomor = c.nomor_wa.replace(/[^0-9]/g, '')
  const digit62 = digit.startsWith('0') ? `62${digit.slice(1)}` : digit
  return nomor.includes(digit) || nomor.includes(digit62)
}

function perluDibalas(n: Notification): boolean {
  return (
    n.dibalas_pada === null &&
    (n.jenis === 'foto_customer' || n.jenis === 'diteruskan')
  )
}

function metaJenisNotif(jenis: string): { label: string; tone: Tone } {
  const meta = META_JENIS_NOTIF[jenis]
  if (meta) return meta
  const teks = labelKey(jenis).trim()
  return {
    label: teks ? teks.charAt(0).toUpperCase() + teks.slice(1) : 'Pesan',
    tone: 'neutral',
  }
}

function labelJenis(jenis: string): string {
  const khusus: Record<string, string> = {
    teks: 'Teks',
    foto: 'Foto',
    suara: 'Suara',
    lain: 'Lainnya',
  }
  const ada = khusus[jenis]
  if (ada) return ada
  const teks = labelKey(jenis).trim()
  return teks ? teks.charAt(0).toUpperCase() + teks.slice(1) : 'Pesan'
}

function apakahGambar(path: string): boolean {
  if (/^data:image\//i.test(path)) return true
  const tanpaKueri = path.split(/[?#]/)[0]?.toLowerCase() ?? ''
  return /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/.test(tanpaKueri)
}

function namaBerkas(path: string): string {
  const tanpaKueri = path.split(/[?#]/)[0] ?? path
  const bagian = tanpaKueri.split('/').filter(Boolean)
  const terakhir = bagian[bagian.length - 1] ?? ''
  if (!terakhir) return 'Lampiran'
  try {
    return decodeURIComponent(terakhir)
  } catch {
    return terakhir
  }
}

function bacaIdPelanggan(params: URLSearchParams): number | null {
  const mentah = params.get('pelanggan')
  if (!mentah) return null
  const nilai = Number(mentah)
  if (!Number.isInteger(nilai) || nilai <= 0) return null
  return nilai
}

function LampiranBerkas({ path, className }: { path: string; className?: string }) {
  const { url, loading, error } = useFileUrl(path)
  const label = namaBerkas(path)
  if (loading) {
    return (
      <div className={cn('mt-2 text-xs text-[var(--color-mute)]', className)}>
        Memuat lampiran...
      </div>
    )
  }
  if (error || !url) {
    return (
      <div className={cn('mt-2 text-xs text-[var(--color-coral)]', className)}>
        {error || 'Lampiran tidak tersedia.'}
      </div>
    )
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={cn(
        'mt-2 inline-flex max-w-full items-center gap-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-line2)] hover:text-[var(--color-lime)]',
        className,
      )}
    >
      <FileText size={14} className="shrink-0" />
      <span className="truncate">{label}</span>
      <ArrowUpRight size={12} className="shrink-0" />
    </a>
  )
}

function LampiranPesan({
  path,
  alt,
  className,
}: {
  path: string
  alt: string
  className?: string
}) {
  if (apakahGambar(path)) {
    return (
      <FileImage
        path={path}
        alt={alt}
        className={cn(
          'mt-2 max-h-64 w-full rounded-xl border border-[var(--color-line)] object-cover',
          className,
        )}
      />
    )
  }
  return <LampiranBerkas path={path} className={className} />
}

function BubblePesan({ pesan }: { pesan: ChatMessage }) {
  const meta = META_PENGIRIM[pesan.pengirim] ?? META_PENGIRIM.sistem
  const Icon = meta.Icon
  const keluar = pesan.pengirim !== 'customer'
  const statusKirim = pesan.status_kirim ? META_STATUS_KIRIM[pesan.status_kirim] : undefined
  return (
    <div className={cn('flex', keluar ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[88%] px-4 py-2.5 text-sm leading-relaxed', meta.bubbleClass)}>
        <div
          className={cn(
            'mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-semibold uppercase tracking-wider',
            meta.textClass,
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            <Icon size={12} /> {meta.label}
          </span>
          <span className="font-medium normal-case tracking-normal opacity-70">
            {labelJenis(pesan.jenis)}
          </span>
        </div>
        {pesan.isi ? <div className="whitespace-pre-wrap break-words">{pesan.isi}</div> : null}
        {pesan.lampiran ? (
          <LampiranPesan path={pesan.lampiran} alt={`Lampiran ${meta.label}`} />
        ) : null}
        <div
          className={cn(
            'mt-2 flex flex-wrap items-center gap-2 text-[10px]',
            keluar ? 'text-[var(--color-mute)]' : 'text-[var(--color-dim)]',
          )}
        >
          <span>{tanggalJam(pesan.waktu)}</span>
          {keluar && pesan.status_kirim ? (
            <span style={{ color: statusKirim?.color ?? 'var(--color-mute)' }}>
              · {statusKirim?.label ?? labelKey(pesan.status_kirim)}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function KartuBalasan({
  notif,
  onKirim,
  sibuk,
}: {
  notif: Notification
  onKirim: (notif: Notification, pesan: string) => Promise<boolean>
  sibuk: boolean
}) {
  const [teks, setTeks] = useState('')
  const [galat, setGalat] = useState('')
  const meta = metaJenisNotif(notif.jenis)
  const idInput = `balas-notif-${notif.id}`

  async function kirim(e: FormEvent) {
    e.preventDefault()
    if (sibuk) return
    const pesan = teks.trim()
    if (!pesan) {
      setGalat('Tulis jawaban terlebih dahulu.')
      return
    }
    if (pesan.length > 500) {
      setGalat('Jawaban maksimal 500 karakter.')
      return
    }
    setGalat('')
    const berhasil = await onKirim(notif, pesan)
    if (berhasil) setTeks('')
  }

  return (
    <article className="rounded-2xl border border-[rgba(240,179,91,.22)] bg-[var(--color-panel)]/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <span className="text-[11px] text-[var(--color-dim)]">
          {tanggalJam(notif.created_at)}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
        {notif.isi}
      </p>
      {notif.lampiran ? (
        <LampiranPesan path={notif.lampiran} alt="Lampiran pesan pelanggan" />
      ) : null}
      <form onSubmit={kirim} className="mt-3 border-t border-[var(--color-line)] pt-3">
        <label className="label" htmlFor={idInput}>
          Jawaban admin
        </label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {TEMPLATE_BALASAN.map((template) => (
            <button
              key={template.label}
              type="button"
              className="chip !px-2.5 !py-1 !text-[11px]"
              onClick={() => {
                setTeks(template.teks)
                if (galat) setGalat('')
              }}
              disabled={sibuk}
              title={template.teks}
            >
              {template.label}
            </button>
          ))}
        </div>
        <textarea
          id={idInput}
          className="input min-h-20"
          value={teks}
          onChange={(e) => {
            setTeks(e.target.value)
            if (galat) setGalat('')
          }}
          placeholder="Tulis jawaban untuk pelanggan..."
          maxLength={500}
          disabled={sibuk}
        />
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-mute)]">
          <span className="inline-flex items-start gap-1.5">
            <Send size={12} className="mt-0.5 shrink-0" />
            Jawaban dikirim ke WhatsApp pelanggan.
          </span>
          <span className="tnum shrink-0">{teks.trim().length}/500</span>
        </div>
        {galat ? <div className="mt-2 text-xs text-[var(--color-coral)]">{galat}</div> : null}
        <div className="mt-2.5 flex justify-end">
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={sibuk || teks.trim().length === 0 || teks.trim().length > 500}
          >
            {sibuk ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Send size={14} />
            )}{' '}
            Kirim balasan
          </button>
        </div>
      </form>
    </article>
  )
}

function SkeletonDaftar() {
  return (
    <div className="space-y-4 p-3" aria-hidden="true">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="flex items-start gap-3">
          <div className="skeleton size-10 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="skeleton h-3.5 w-2/3 rounded-full" />
            <div className="skeleton h-3 w-1/2 rounded-full" />
            <div className="skeleton h-5 w-3/4 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

function SkeletonChat() {
  return (
    <div className="space-y-3.5" aria-hidden="true">
      <div className="skeleton h-16 w-[72%] rounded-2xl" />
      <div className="skeleton ml-auto h-14 w-[58%] rounded-2xl" />
      <div className="skeleton h-20 w-[66%] rounded-2xl" />
      <div className="skeleton ml-auto h-16 w-[52%] rounded-2xl" />
    </div>
  )
}

export default function ChatAdminPage() {
  const { refreshRingkasan } = usePandai()
  const [params, setParams] = useSearchParams()
  const customerSumber = useAsyncData<CustomerDetail[]>(
    () => getAllPages<CustomerDetail>('/pelanggan'),
    [],
  )
  const notifSumber = useAsyncData<Notification[]>(
    () => getAllPages<Notification>('/notifikasi', { belum_dibalas: true }),
    [],
  )

  const [selectedId, setSelectedId] = useState<number | null>(() => bacaIdPelanggan(params))
  const [tampilPanel, setTampilPanel] = useState<boolean>(() => bacaIdPelanggan(params) !== null)
  const [cari, setCari] = useState('')
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)

  const [chatData, setChatData] = useState<{
    customerId: number
    messages: ChatMessage[]
    total: number
    page: number
  }>({ customerId: 0, messages: [], total: 0, page: 0 })
  const [chatNonce, setChatNonce] = useState(0)
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const [chatLoadingMore, setChatLoadingMore] = useState(false)
  const [chatErrorLama, setChatErrorLama] = useState('')

  const [balasLoadingId, setBalasLoadingId] = useState<number | null>(null)

  const [bukaEdit, setBukaEdit] = useState(false)
  const [formNama, setFormNama] = useState('')
  const [formLimit, setFormLimit] = useState('')
  const [galatEdit, setGalatEdit] = useState('')
  const [menyimpanEdit, setMenyimpanEdit] = useState(false)

  const chatRef = useRef<HTMLDivElement>(null)
  const pemulihanRef = useRef<{
    id: number
    tinggiLama: number
    posisiLama: number
  } | null>(null)
  const selectedIdRef = useRef<number | null>(selectedId)

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  const pelanggan = useMemo(() => customerSumber.data ?? [], [customerSumber.data])
  const notifList = useMemo(() => notifSumber.data ?? [], [notifSumber.data])
  const terpilih = useMemo(
    () => (selectedId === null ? undefined : pelanggan.find((c) => c.id === selectedId)),
    [pelanggan, selectedId],
  )

  const statistik = useMemo(() => {
    let totalTunggakan = 0
    let menunggak = 0
    for (const item of pelanggan) {
      totalTunggakan += item.tunggakan
      if (item.tunggakan > 0) menunggak += 1
    }
    return { total: pelanggan.length, totalTunggakan, menunggak }
  }, [pelanggan])

  const daftarPelanggan = useMemo(() => {
    const kueri = cari.trim().toLowerCase()
    return pelanggan
      .filter((item) => cocokCari(item, kueri))
      .sort((a, b) =>
        namaPelanggan(a).localeCompare(namaPelanggan(b), 'id', { sensitivity: 'base' }),
      )
  }, [pelanggan, cari])

  const pendingPerPelanggan = useMemo(() => {
    const peta = new Map<number, number>()
    for (const item of notifList) {
      if (item.customer_id === null || !perluDibalas(item)) continue
      peta.set(item.customer_id, (peta.get(item.customer_id) ?? 0) + 1)
    }
    return peta
  }, [notifList])

  const notifPelanggan = useMemo(() => {
    if (!terpilih) return []
    return notifList
      .filter((item) => item.customer_id === terpilih.id && perluDibalas(item))
      .sort((a, b) => waktuMs(a.created_at) - waktuMs(b.created_at) || a.id - b.id)
  }, [notifList, terpilih])

  const chatMilik = selectedId !== null && chatData.customerId === selectedId ? chatData : null
  const pesanChat = chatMilik?.messages ?? []
  const memuatChat =
    selectedId !== null && (chatMilik === null || (chatLoading && pesanChat.length === 0))
  const galatChatAwal = chatError !== '' && pesanChat.length === 0
  const adaPesanLama = chatMilik !== null && chatMilik.messages.length < chatMilik.total
  const idTerakhir =
    pesanChat.length > 0 ? pesanChat[pesanChat.length - 1]?.id ?? null : null
  const menyegarkan = customerSumber.loading || notifSumber.loading
  const adaAktivitas =
    menyegarkan || chatLoading || chatLoadingMore || menyimpanEdit

  const aturParam = useCallback(
    (id: number | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (id === null) next.delete('pelanggan')
          else next.set('pelanggan', String(id))
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  useEffect(() => {
    if (customerSumber.loading || customerSumber.data === null) return
    if (selectedId !== null && !customerSumber.data.some((item) => item.id === selectedId)) {
      setSelectedId(null)
      setTampilPanel(false)
      aturParam(null)
    }
  }, [customerSumber.loading, customerSumber.data, selectedId, aturParam])

  useEffect(() => {
    if (selectedId === null) {
      pemulihanRef.current = null
      setChatData({ customerId: 0, messages: [], total: 0, page: 0 })
      setChatLoading(false)
      setChatError('')
      setChatLoadingMore(false)
      setChatErrorLama('')
      return
    }
    const id = selectedId
    let batal = false
    pemulihanRef.current = null
    setChatLoading(true)
    setChatError('')
    setChatLoadingMore(false)
    setChatErrorLama('')
    setChatData((prev) =>
      prev.customerId === id ? prev : { customerId: id, messages: [], total: 0, page: 0 },
    )
    api
      .get<Page<ChatMessage>>(
        `/pelanggan/${id}/chat${buildQuery({ halaman: 1, per_halaman: PER_HALAMAN_CHAT })}`,
      )
      .then((page) => {
        if (batal) return
        setChatData({
          customerId: id,
          messages: urutkanChat(page.data),
          total: page.total,
          page: page.halaman,
        })
      })
      .catch((e: unknown) => {
        if (!batal) setChatError(pesanError(e))
      })
      .finally(() => {
        if (!batal) setChatLoading(false)
      })
    return () => {
      batal = true
    }
  }, [selectedId, chatNonce])

  useEffect(() => {
    if (selectedId === null) return
    if (pemulihanRef.current) return
    const el = chatRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [selectedId, idTerakhir, chatLoading])

  useEffect(() => {
    const info = pemulihanRef.current
    if (!info) return
    if (info.id !== selectedId || !chatData || chatData.customerId !== info.id) {
      if (info.id !== selectedId) pemulihanRef.current = null
      return
    }
    const el = chatRef.current
    if (!el) return
    el.scrollTop = info.posisiLama + (el.scrollHeight - info.tinggiLama)
    pemulihanRef.current = null
  }, [chatData, selectedId])

  function pilih(id: number) {
    setSelectedId(id)
    setTampilPanel(true)
    setNotice(null)
    aturParam(id)
  }

  function kembali() {
    setTampilPanel(false)
    setNotice(null)
    aturParam(null)
  }

  function muatUlang() {
    customerSumber.reload()
    notifSumber.reload()
    if (selectedId !== null) setChatNonce((n) => n + 1)
  }

  async function muatPesanLama() {
    if (selectedId === null || chatLoadingMore || !chatMilik) return
    if (chatMilik.messages.length >= chatMilik.total) return
    const id = selectedId
    const halamanBerikut = chatMilik.page + 1
    const kontainer = chatRef.current
    pemulihanRef.current = {
      id,
      tinggiLama: kontainer?.scrollHeight ?? 0,
      posisiLama: kontainer?.scrollTop ?? 0,
    }
    setChatLoadingMore(true)
    setChatErrorLama('')
    try {
      const page = await api.get<Page<ChatMessage>>(
        `/pelanggan/${id}/chat${buildQuery({
          halaman: halamanBerikut,
          per_halaman: PER_HALAMAN_CHAT,
        })}`,
      )
      if (selectedIdRef.current !== id) return
      setChatData((prev) => {
        if (prev.customerId !== id) return prev
        const gabung = urutkanChat([...prev.messages, ...page.data])
        return {
          customerId: id,
          messages: gabung,
          total: page.data.length === 0 ? gabung.length : page.total,
          page: halamanBerikut,
        }
      })
    } catch (e: unknown) {
      if (selectedIdRef.current === id) {
        setChatErrorLama(pesanError(e))
        pemulihanRef.current = null
      }
    } finally {
      if (selectedIdRef.current === id) setChatLoadingMore(false)
    }
  }

  function bukaModalEdit() {
    if (!terpilih) return
    setFormNama(terpilih.nama ?? '')
    setFormLimit(String(terpilih.limit_bon))
    setGalatEdit('')
    setBukaEdit(true)
  }

  function tutupModalEdit() {
    if (menyimpanEdit) return
    setBukaEdit(false)
    setGalatEdit('')
  }

  async function simpanEdit(e: FormEvent) {
    e.preventDefault()
    if (!terpilih || menyimpanEdit) return
    const namaAsli = (terpilih.nama ?? '').trim()
    const namaBaru = formNama.trim()
    const namaBerubah = namaBaru !== namaAsli
    if (namaBerubah && !namaBaru) {
      setGalatEdit('Nama pelanggan tidak boleh kosong.')
      return
    }
    if (namaBerubah && namaBaru.length > 500) {
      setGalatEdit('Nama pelanggan maksimal 500 karakter.')
      return
    }
    const limitTeks = formLimit.trim()
    if (!/^\d+$/.test(limitTeks)) {
      setGalatEdit('Limit bon harus berupa bilangan bulat 0 atau lebih.')
      return
    }
    const limitNilai = Number(limitTeks)
    if (!Number.isSafeInteger(limitNilai) || limitNilai < 0 || limitNilai > BATAS_LIMIT_BON) {
      setGalatEdit('Limit bon maksimal 1.000.000.000.000.')
      return
    }
    const limitBerubah = limitNilai !== terpilih.limit_bon
    if (!namaBerubah && !limitBerubah) {
      setGalatEdit('Tidak ada perubahan data pelanggan.')
      return
    }
    const body: { nama?: string; limit_bon?: number } = {}
    if (namaBerubah) body.nama = namaBaru
    if (limitBerubah) body.limit_bon = limitNilai
    setGalatEdit('')
    setMenyimpanEdit(true)
    try {
      const hasil = await api.patch<CustomerDetail>(`/pelanggan/${terpilih.id}`, body)
      customerSumber.setData((prev) =>
        prev ? prev.map((item) => (item.id === hasil.id ? hasil : item)) : prev,
      )
      customerSumber.reload()
      setBukaEdit(false)
      setNotice({ teks: 'Data pelanggan berhasil diperbarui.', ok: true })
    } catch (err) {
      setGalatEdit(pesanError(err))
    } finally {
      setMenyimpanEdit(false)
    }
  }

  async function kirimBalasanNotif(notif: Notification, pesan: string): Promise<boolean> {
    if (balasLoadingId !== null) return false
    setBalasLoadingId(notif.id)
    setNotice(null)
    try {
      await api.post<Notification>(`/notifikasi/${notif.id}/balas`, { pesan })
      notifSumber.setData((prev) =>
        prev ? prev.filter((item) => item.id !== notif.id) : prev,
      )
      notifSumber.reload()
      setChatNonce((n) => n + 1)
      void refreshRingkasan()
      setNotice({ teks: 'Balasan berhasil dikirim ke WhatsApp pelanggan.', ok: true })
      return true
    } catch (err) {
      setNotice({ teks: pesanError(err), ok: false })
      return false
    } finally {
      setBalasLoadingId(null)
    }
  }

  const avatarTerpilih = terpilih ? inisialPelanggan(terpilih) : ''

  return (
    <>
      <PageHead
        eyebrow="Komunikasi"
        title="Pelanggan & chat"
        desc="Kelola data pelanggan, lihat riwayat percakapan WhatsApp, dan balas pertanyaan atau foto yang diteruskan ke admin."
        action={
          <button
            type="button"
            className="btn btn-outline"
            onClick={muatUlang}
            disabled={menyegarkan}
            aria-label="Segarkan data pelanggan dan chat"
          >
            <RefreshCw size={15} className={cn(adaAktivitas && 'animate-spin')} /> Segarkan
          </button>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Stat
          label="Total pelanggan"
          value={customerSumber.data === null ? '—' : angka(statistik.total)}
          tone="lime"
          sub="Pelanggan terdaftar di toko"
        />
        <Stat
          label="Total tunggakan"
          value={customerSumber.data === null ? '—' : rupiah(statistik.totalTunggakan)}
          tone="coral"
          sub="Sisa bon seluruh pelanggan"
        />
        <Stat
          label="Pelanggan menunggak"
          value={customerSumber.data === null ? '—' : angka(statistik.menunggak)}
          tone="amber"
          sub="Memiliki sisa tunggakan bon"
        />
      </div>

      <div className="card-solid overflow-hidden">
        <div className="grid lg:h-[calc(100dvh-22rem)] lg:min-h-[620px] lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[minmax(280px,320px)_minmax(0,1fr)_280px]">
          <aside
            className={cn(
              'min-h-0 flex-col border-[var(--color-line)] lg:flex lg:border-r',
              tampilPanel ? 'hidden' : 'flex',
            )}
          >
            <div className="border-b border-[var(--color-line)] p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="eyebrow flex items-center gap-1.5">
                  <Users size={13} /> Pelanggan
                </span>
                <span className="tnum text-[11px] text-[var(--color-dim)]">
                  {customerSumber.data === null
                    ? '—'
                    : `${angka(daftarPelanggan.length)} / ${angka(pelanggan.length)}`}
                </span>
              </div>
              <label htmlFor="pelanggan-cari" className="sr-only">
                Cari pelanggan
              </label>
              <div className="relative">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
                />
                <input
                  id="pelanggan-cari"
                  className="input pl-10 pr-10"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
                  placeholder="Cari nama, nomor, atau alamat"
                />
                {cari ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                    onClick={() => setCari('')}
                    aria-label="Hapus pencarian"
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>
            </div>
            {customerSumber.error && pelanggan.length > 0 ? (
              <div className="border-b border-[var(--color-line)] px-3 py-3">
                <Alert message={customerSumber.error} ok={false} />
              </div>
            ) : null}
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
              {customerSumber.loading && customerSumber.data === null ? (
                <SkeletonDaftar />
              ) : customerSumber.error && customerSumber.data === null ? (
                <div className="p-4">
                  <div className="rounded-2xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] p-4 text-center">
                    <AlertTriangle size={20} className="mx-auto text-[var(--color-coral)]" />
                    <div className="mt-2 text-sm font-medium">Gagal memuat pelanggan</div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                      {customerSumber.error}
                    </p>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm mt-3"
                      onClick={() => customerSumber.reload()}
                    >
                      <RefreshCw size={14} /> Coba lagi
                    </button>
                  </div>
                </div>
              ) : pelanggan.length === 0 ? (
                <div className="p-4">
                  <Empty
                    title="Belum ada pelanggan"
                    desc="Pelanggan akan muncul di sini setelah mendaftar atau menghubungi toko lewat WhatsApp."
                    action={
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => customerSumber.reload()}
                      >
                        <RefreshCw size={14} /> Segarkan
                      </button>
                    }
                  />
                </div>
              ) : daftarPelanggan.length === 0 ? (
                <div className="p-4">
                  <Empty
                    title="Pelanggan tidak ditemukan"
                    desc="Coba kata kunci nama, nomor WhatsApp, atau alamat lain."
                    action={
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setCari('')}
                      >
                        <X size={14} /> Reset pencarian
                      </button>
                    }
                  />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--color-line)]">
                  {daftarPelanggan.map((item) => {
                    const dipilih = item.id === selectedId
                    const jumlahPending = pendingPerPelanggan.get(item.id) ?? 0
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => pilih(item.id)}
                          aria-current={dipilih ? 'true' : undefined}
                          className={cn(
                            'block w-full px-3 py-3 text-left transition-colors',
                            dipilih ? 'bg-[rgba(124,140,255,.09)]' : 'hover:bg-[rgba(255,255,255,.035)]',
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <span
                              className={cn(
                                'grid size-10 shrink-0 place-items-center rounded-2xl border text-xs font-semibold',
                                dipilih
                                  ? 'border-[rgba(124,140,255,.35)] bg-[rgba(124,140,255,.14)] text-[var(--color-lime)]'
                                  : 'border-[var(--color-line)] bg-[var(--color-panel3)] text-[var(--color-ink)]',
                              )}
                            >
                              {inisialPelanggan(item)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="truncate text-sm font-semibold">
                                  {namaPelanggan(item)}
                                </span>
                                {jumlahPending > 0 ? (
                                  <span className="shrink-0 rounded-full border border-[rgba(240,179,91,.28)] bg-[rgba(240,179,91,.14)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-amber)]">
                                    {jumlahPending} perlu dibalas
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 truncate text-xs text-[var(--color-mute)]">
                                {waTampil(item.nomor_wa)}
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-panel2)] px-2 py-0.5 text-[11px] text-[var(--color-mute)]">
                                  <Receipt size={11} className="shrink-0" />{' '}
                                  {angka(item.jumlah_order)} order
                                </span>
                                {item.tunggakan > 0 ? (
                                  <span className="tnum inline-flex items-center rounded-full border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.12)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-coral)]">
                                    Tunggakan {rupiah(item.tunggakan)}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1.5 text-[11px] text-[var(--color-dim)]">
                                Limit bon <span className="tnum">{rupiah(item.limit_bon)}</span>
                              </div>
                            </div>
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </aside>

          <section
            className={cn(
              'h-[78dvh] min-h-[560px] flex-col lg:h-auto lg:min-h-0',
              tampilPanel ? 'flex' : 'hidden lg:flex',
            )}
          >
            {selectedId !== null && !terpilih ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b border-[var(--color-line)] p-3 lg:hidden">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={kembali}>
                    <ArrowLeft size={15} /> Kembali
                  </button>
                </div>
                <div className="grid flex-1 place-items-center p-6">
                  {customerSumber.loading ? (
                    <div className="text-center">
                      <Loader2 size={24} className="mx-auto animate-spin text-[var(--color-lime)]" />
                      <p className="mt-3 text-sm text-[var(--color-mute)]">
                        Memuat data pelanggan...
                      </p>
                    </div>
                  ) : (
                    <div className="max-w-sm text-center">
                      <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.10)] text-[var(--color-coral)]">
                        <AlertTriangle size={22} />
                      </span>
                      <h2 className="display text-2xl font-semibold">
                        Pelanggan tidak ditemukan
                      </h2>
                      <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">
                        Data pelanggan mungkin sudah berubah atau tidak tersedia.
                      </p>
                      <button type="button" className="btn btn-outline mt-4" onClick={kembali}>
                        <ArrowLeft size={15} /> Kembali ke daftar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : terpilih ? (
              <>
                <header className="border-b border-[var(--color-line)] px-4 py-3.5 md:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon -ml-1 shrink-0 lg:hidden"
                        onClick={kembali}
                        aria-label="Kembali ke daftar pelanggan"
                      >
                        <ArrowLeft size={18} />
                      </button>
                      <span className="hidden size-10 shrink-0 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel3)] text-xs font-semibold sm:grid">
                        {avatarTerpilih}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="display truncate text-xl font-semibold">
                            {namaPelanggan(terpilih)}
                          </h2>
                          {notifPelanggan.length > 0 ? (
                            <Badge tone="amber">{notifPelanggan.length} perlu dibalas</Badge>
                          ) : null}
                          {terpilih.tunggakan > 0 ? (
                            <Badge tone="coral">Tunggakan {rupiah(terpilih.tunggakan)}</Badge>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-mute)]">
                          <a
                            href={waLink(terpilih.nomor_wa)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 hover:text-[var(--color-lime)]"
                          >
                            <Phone size={12} /> {waTampil(terpilih.nomor_wa)}{' '}
                            <ArrowUpRight size={12} />
                          </a>
                          <span className="inline-flex items-start gap-1.5">
                            <MapPin size={12} className="mt-0.5 shrink-0" />
                            <span className="break-words">
                              {terpilih.alamat?.trim() || 'Alamat belum diisi'}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={bukaModalEdit}
                      >
                        <Pencil size={14} /> Edit data pelanggan
                      </button>
                      <Link
                        to={`/admin/transaksi?customer_id=${terpilih.id}`}
                        className="btn btn-outline btn-sm"
                      >
                        <Receipt size={14} /> Lihat order pelanggan{' '}
                        <ArrowUpRight size={13} />
                      </Link>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="min-w-0 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2">
                      <div className="truncate text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">
                        Jumlah order
                      </div>
                      <div className="tnum mt-1 truncate text-xs font-semibold sm:text-sm">
                        {angka(terpilih.jumlah_order)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2">
                      <div className="truncate text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">
                        Tunggakan
                      </div>
                      <div
                        className={cn(
                          'tnum mt-1 truncate text-xs font-semibold sm:text-sm',
                          terpilih.tunggakan > 0 ? 'text-[var(--color-coral)]' : 'text-[var(--color-positive)]',
                        )}
                        title={rupiah(terpilih.tunggakan)}
                      >
                        {rupiah(terpilih.tunggakan)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2">
                      <div className="truncate text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">
                        Limit bon
                      </div>
                      <div
                        className="tnum mt-1 truncate text-xs font-semibold sm:text-sm"
                        title={rupiah(terpilih.limit_bon)}
                      >
                        {rupiah(terpilih.limit_bon)}
                      </div>
                    </div>
                  </div>
                </header>

                <div className="border-b border-[var(--color-line)] bg-[rgba(240,179,91,.035)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 md:px-5">
                    <div className="flex items-center gap-2">
                      <span className="eyebrow flex items-center gap-1.5 text-[var(--color-amber)]">
                        <Forward size={13} /> Perlu dibalas
                      </span>
                      {notifPelanggan.length > 0 ? (
                        <Badge tone="amber">{notifPelanggan.length}</Badge>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-[var(--color-dim)]">
                      Dikirim ke WhatsApp pelanggan
                    </span>
                  </div>
                  <div
                    className={cn(
                      'scroll-thin px-4 py-3 md:px-5',
                      notifPelanggan.length > 0 && 'max-h-[24rem] overflow-y-auto',
                    )}
                  >
                    {notifSumber.loading && notifSumber.data === null ? (
                      <div className="flex items-center gap-2 text-xs text-[var(--color-mute)]">
                        <Loader2 size={13} className="animate-spin" /> Memuat pesan yang perlu
                        dibalas...
                      </div>
                    ) : notifSumber.error && notifSumber.data === null ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] px-3 py-2.5 text-xs text-[var(--color-coral)]">
                        <span className="inline-flex items-start gap-1.5">
                          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                          {notifSumber.error}
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => notifSumber.reload()}
                        >
                          <RefreshCw size={13} /> Coba lagi
                        </button>
                      </div>
                    ) : (
                      <>
                        {notifSumber.error && notifSumber.data !== null ? (
                          <p className="mb-2 text-xs text-[var(--color-coral)]">{notifSumber.error}</p>
                        ) : null}
                        {notifPelanggan.length === 0 ? (
                          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5 text-xs leading-relaxed text-[var(--color-mute)]">
                            <Info size={14} className="mt-0.5 shrink-0 text-[var(--color-dim)]" />
                            <p>
                              Balasan admin hanya tersedia untuk pertanyaan atau foto yang
                              diteruskan. Percakapan normal dilayani AI atau WhatsApp.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {notifPelanggan.map((item) => (
                              <KartuBalasan
                                key={item.id}
                                notif={item}
                                onKirim={kirimBalasanNotif}
                                sibuk={balasLoadingId !== null}
                              />
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div
                  ref={chatRef}
                  className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5"
                >
                  {memuatChat ? (
                    <div>
                      <span className="sr-only">Memuat riwayat chat...</span>
                      <SkeletonChat />
                    </div>
                  ) : galatChatAwal ? (
                    <div className="grid place-items-center py-8">
                      <div className="max-w-sm text-center">
                        <span className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.10)] text-[var(--color-coral)]">
                          <AlertTriangle size={20} />
                        </span>
                        <div className="text-sm font-medium">Gagal memuat riwayat chat</div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                          {chatError}
                        </p>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm mt-4"
                          onClick={() => setChatNonce((n) => n + 1)}
                        >
                          <RefreshCw size={14} /> Coba lagi
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {adaPesanLama ? (
                        <div className="mb-4 flex justify-center">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={muatPesanLama}
                            disabled={chatLoadingMore}
                          >
                            {chatLoadingMore ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <History size={14} />
                            )}{' '}
                            Muat pesan lebih lama
                          </button>
                        </div>
                      ) : null}
                      {chatError ? <Alert message={chatError} ok={false} /> : null}
                      {chatErrorLama ? <Alert message={chatErrorLama} ok={false} /> : null}
                      {pesanChat.length === 0 ? (
                        <div className="grid place-items-center py-10">
                          <div className="max-w-xs text-center">
                            <span className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-dim)]">
                              <MessageSquare size={20} />
                            </span>
                            <div className="text-sm font-medium">Belum ada riwayat chat</div>
                            <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                              Pesan pelanggan dan balasan otomatis akan tampil di sini setelah
                              percakapan dimulai lewat WhatsApp.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3.5">
                          {pesanChat.map((pesan) => (
                            <BubblePesan key={pesan.id} pesan={pesan} />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="border-t border-[var(--color-line)] bg-[var(--color-panel)]/60 px-4 py-2.5 md:px-5">
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--color-dim)]">
                    <Info size={13} className="mt-0.5 shrink-0" />
                    Percakapan normal dilayani AI atau WhatsApp. Balasan admin dikirim melalui
                    kartu Perlu dibalas di atas.
                  </p>
                </div>
              </>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b border-[var(--color-line)] p-3 lg:hidden">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={kembali}>
                    <ArrowLeft size={15} /> Kembali
                  </button>
                </div>
                <div className="grid flex-1 place-items-center p-6">
                  <div className="max-w-sm text-center">
                    <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-lime)]">
                      {customerSumber.loading && customerSumber.data === null ? (
                        <Loader2 size={22} className="animate-spin" />
                      ) : customerSumber.error && customerSumber.data === null ? (
                        <AlertTriangle size={22} />
                      ) : (
                        <Users size={22} />
                      )}
                    </span>
                    <h2 className="display text-2xl font-semibold">
                      {customerSumber.loading && customerSumber.data === null
                        ? 'Memuat pelanggan'
                        : customerSumber.error && customerSumber.data === null
                          ? 'Gagal memuat data'
                          : pelanggan.length === 0
                            ? 'Belum ada pelanggan'
                            : 'Pilih pelanggan'}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">
                      {customerSumber.loading && customerSumber.data === null
                        ? 'Sedang mengambil daftar pelanggan dari server.'
                        : customerSumber.error && customerSumber.data === null
                          ? customerSumber.error
                          : pelanggan.length === 0
                            ? 'Pelanggan akan muncul di sini setelah mendaftar atau menghubungi toko lewat WhatsApp.'
                            : 'Pilih salah satu pelanggan di daftar untuk melihat detail, riwayat chat, dan pesan yang perlu dibalas.'}
                    </p>
                    {customerSumber.error && customerSumber.data === null ? (
                      <button
                        type="button"
                        className="btn btn-outline mt-4"
                        onClick={() => customerSumber.reload()}
                      >
                        <RefreshCw size={15} /> Coba lagi
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
          </section>

          <aside className="hidden min-h-0 flex-col border-l border-[var(--color-line)] 2xl:flex">
            <div className="flex h-[53px] shrink-0 items-center gap-2 border-b border-[var(--color-line)] px-4">
              <UserRound size={14} className="text-[var(--color-dim)]" aria-hidden="true" />
              <span className="eyebrow">Konteks pelanggan</span>
            </div>
            {terpilih ? (
              <div className="scroll-thin flex-1 overflow-y-auto p-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(124,140,255,.3)] bg-[rgba(124,140,255,.14)] text-xs font-semibold text-[var(--color-lime)]">
                    {avatarTerpilih}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{namaPelanggan(terpilih)}</div>
                    <div className="mt-0.5 truncate text-xs text-[var(--color-mute)]">{waTampil(terpilih.nomor_wa)}</div>
                  </div>
                  <button type="button" className="btn btn-ghost btn-icon size-7" onClick={bukaModalEdit} aria-label="Edit pelanggan" title="Edit pelanggan">
                    <Pencil size={13} />
                  </button>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                    <div className="text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">Order</div>
                    <div className="tnum mt-1 text-sm font-semibold">{angka(terpilih.jumlah_order)}</div>
                  </div>
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                    <div className="text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">Tunggakan</div>
                    <div className={cn('tnum mt-1 text-sm font-semibold', terpilih.tunggakan > 0 ? 'text-[var(--color-coral)]' : 'text-[var(--color-positive)]')}>
                      {rupiah(terpilih.tunggakan)}
                    </div>
                  </div>
                  <div className="col-span-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-2.5">
                    <div className="text-[10px] uppercase tracking-[.12em] text-[var(--color-dim)]">Limit bon</div>
                    <div className="tnum mt-1 text-sm font-semibold">{rupiah(terpilih.limit_bon)}</div>
                  </div>
                </div>
                {terpilih.alamat ? (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--color-line)] px-3 py-2.5 text-xs leading-relaxed text-[var(--color-mute)]">
                    <MapPin size={13} className="mt-0.5 shrink-0 text-[var(--color-dim)]" />
                    <span>{terpilih.alamat}</span>
                  </div>
                ) : null}
                {notifPelanggan.length > 0 ? (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[rgba(240,179,91,.24)] bg-[rgba(240,179,91,.07)] px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--color-amber)]"><Forward size={12} /> Menunggu balasan</span>
                    <Badge tone="amber">{notifPelanggan.length}</Badge>
                  </div>
                ) : null}
                <div className="mt-4 space-y-2">
                  <Link to={`/admin/transaksi?customer_id=${terpilih.id}`} className="btn btn-outline btn-sm w-full justify-between">
                    <span className="inline-flex items-center gap-2"><Receipt size={14} /> Lihat transaksi</span>
                    <ArrowUpRight size={13} />
                  </Link>
                  <a href={waLink(terpilih.nomor_wa)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm w-full justify-between">
                    <span className="inline-flex items-center gap-2"><Phone size={14} /> Buka WhatsApp</span>
                    <ArrowUpRight size={13} />
                  </a>
                </div>
                <p className="mt-4 text-[11px] leading-relaxed text-[var(--color-dim)]">
                  Konteks ini membantu admin menjawab tanpa berpindah halaman. Semua data diambil langsung dari API.
                </p>
              </div>
            ) : (
              <div className="grid flex-1 place-items-center p-5 text-center">
                <div>
                  <span className="mx-auto mb-3 grid size-10 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-dim)]">
                    <UserRound size={18} />
                  </span>
                  <div className="text-sm font-medium">Belum ada pelanggan dipilih</div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                    Pilih pelanggan untuk melihat ringkasan order, tunggakan, limit bon, dan aksi cepat.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>

      <Modal
        open={bukaEdit}
        onClose={tutupModalEdit}
        title="Edit data pelanggan"
        desc={
          terpilih
            ? `Perbarui nama atau limit bon untuk ${namaPelanggan(terpilih)}.`
            : undefined
        }
      >
        {terpilih ? (
          <form onSubmit={simpanEdit} className="space-y-4" noValidate>
            {galatEdit ? <Alert message={galatEdit} ok={false} /> : null}
            <div>
              <label className="label" htmlFor="edit-pelanggan-nama">
                Nama pelanggan
              </label>
              <input
                id="edit-pelanggan-nama"
                className="input"
                value={formNama}
                onChange={(e) => {
                  setFormNama(e.target.value)
                  if (galatEdit) setGalatEdit('')
                }}
                placeholder="Nama pelanggan"
                maxLength={500}
                disabled={menyimpanEdit}
                autoFocus
              />
              <p className="mt-1.5 text-xs text-[var(--color-dim)]">
                Nama tidak boleh kosong bila diubah. Nomor WhatsApp tidak dapat diubah.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="edit-pelanggan-limit">
                Limit bon
              </label>
              <input
                id="edit-pelanggan-limit"
                className="input"
                inputMode="numeric"
                value={formLimit}
                onChange={(e) => {
                  setFormLimit(e.target.value)
                  if (galatEdit) setGalatEdit('')
                }}
                placeholder="0"
                disabled={menyimpanEdit}
              />
              <p className="mt-1.5 text-xs text-[var(--color-dim)]">
                Bilangan bulat minimal 0. Saat ini {rupiah(terpilih.limit_bon)}.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={tutupModalEdit}
                disabled={menyimpanEdit}
              >
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={menyimpanEdit}>
                {menyimpanEdit ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Pencil size={15} />
                )}{' '}
                Simpan perubahan
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  )
}
