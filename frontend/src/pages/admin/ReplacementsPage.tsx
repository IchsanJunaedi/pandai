import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Ban,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  MapPin,
  PackageCheck,
  PackageOpen,
  PackageSearch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react'
import { FileImage } from '../../components/FileImage'
import { Alert, Badge, Empty, Modal, PageHead, Stat } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import {
  DELIVERY_STATUS,
  ORDER_STATUS,
  angka,
  datetimeLocalValue,
  keIsoLokal,
  qtyFmt,
  rupiah,
  tanggalJam,
} from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { OrderDetail, Penggantian, PenggantianItem, Tone, User } from '../../lib/types'
import { DeliveryBadge, OrderStatusBadge } from './shared'

type StatusFilter = 'semua' | Penggantian['status']

interface KembaliInput {
  layak: string
  rusak: string
}

const STATUS_META: Record<Penggantian['status'], { label: string; tone: Tone }> = {
  diproses: { label: 'Diproses', tone: 'sky' },
  selesai: { label: 'Selesai', tone: 'lime' },
  batal: { label: 'Batal', tone: 'coral' },
}

const TAB_ORDER: StatusFilter[] = ['semua', 'diproses', 'selesai', 'batal']

const TAB_LABEL: Record<StatusFilter, string> = {
  semua: 'Semua',
  diproses: 'Diproses',
  selesai: 'Selesai',
  batal: 'Batal',
}

function bulat3(n: number): number {
  return Math.round(n * 1000) / 1000
}

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (bersih === '') return 0
  const n = Number(bersih)
  return Number.isFinite(n) ? n : null
}

function hitungSisaKembali(
  item: PenggantianItem,
  input: KembaliInput | undefined,
): { sisa: number; layak: number; rusak: number; valid: boolean } {
  const sisa = Math.max(0, bulat3(item.jumlah - item.kembali_layak - item.kembali_rusak))
  const layakMentah = parseDesimal(input?.layak ?? '')
  const rusakMentah = parseDesimal(input?.rusak ?? '')
  const layak = layakMentah === null ? null : bulat3(layakMentah)
  const rusak = rusakMentah === null ? null : bulat3(rusakMentah)
  const valid =
    layak !== null &&
    rusak !== null &&
    layak >= 0 &&
    rusak >= 0 &&
    layak + rusak <= sisa + 1e-9
  return { sisa, layak: layak ?? 0, rusak: rusak ?? 0, valid }
}

export default function ReplacementsPage() {
  const { refreshRingkasan } = usePandai()
  const [searchParams] = useSearchParams()
  const orderIdParam = searchParams.get('order_id') ?? ''

  const daftar = useAsyncData<Penggantian[]>(() => getAllPages<Penggantian>('/penggantian'), [])
  const supir = useAsyncData<User[]>(() => api.get<User[]>('/supir'), [])
  const aksi = useActionLoading()
  const ambilOrderAksi = useActionLoading()

  const [tab, setTab] = useState<StatusFilter>('semua')
  const [cari, setCari] = useState('')
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)

  const [createOpen, setCreateOpen] = useState(() => orderIdParam.trim() !== '')
  const [orderIdInput, setOrderIdInput] = useState(orderIdParam)
  const [orderDetail, setOrderDetail] = useState<OrderDetail | null>(null)
  const [qtyOrder, setQtyOrder] = useState<Record<number, string>>({})
  const [createAlasan, setCreateAlasan] = useState('')
  const [createKesalahan, setCreateKesalahan] = useState(false)
  const [createError, setCreateError] = useState('')

  const [jadwalTarget, setJadwalTarget] = useState<Penggantian | null>(null)
  const [jadwalSupirId, setJadwalSupirId] = useState('')
  const [jadwalWaktu, setJadwalWaktu] = useState('')
  const [jadwalAlamat, setJadwalAlamat] = useState('')
  const [jadwalHitung, setJadwalHitung] = useState(false)
  const [jadwalError, setJadwalError] = useState('')

  const [kembaliTarget, setKembaliTarget] = useState<Penggantian | null>(null)
  const [kembaliInput, setKembaliInput] = useState<Record<number, KembaliInput>>({})
  const [kembaliError, setKembaliError] = useState('')

  const [tolakTarget, setTolakTarget] = useState<Penggantian | null>(null)
  const [tolakAlasan, setTolakAlasan] = useState('')
  const [tolakError, setTolakError] = useState('')

  const [batalTarget, setBatalTarget] = useState<Penggantian | null>(null)
  const [batalAlasan, setBatalAlasan] = useState('')
  const [batalDicek, setBatalDicek] = useState(false)
  const [batalError, setBatalError] = useState('')

  useEffect(() => {
    if (!orderIdParam.trim()) return
    setOrderIdInput(orderIdParam)
    setCreateOpen(true)
  }, [orderIdParam])

  const semua = useMemo(() => daftar.data ?? [], [daftar.data])

  const jumlah = useMemo<Record<StatusFilter, number>>(() => {
    const hasil: Record<StatusFilter, number> = { semua: semua.length, diproses: 0, selesai: 0, batal: 0 }
    for (const p of semua) hasil[p.status] += 1
    return hasil
  }, [semua])

  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase()
    return semua.filter((p) => {
      if (tab !== 'semua' && p.status !== tab) return false
      if (!q) return true
      const teksProduk = p.items.map((item) => `${item.nama} ${item.merek}`).join(' ')
      return `${p.order_id} #${p.order_id} ${p.alasan} ${teksProduk}`.toLowerCase().includes(q)
    })
  }, [semua, tab, cari])

  const namaSupir = useMemo(() => {
    const map = new Map<number, string>()
    for (const s of supir.data ?? []) map.set(s.id, s.nama)
    return map
  }, [supir.data])

  function labelSupir(id: number): string {
    const nama = namaSupir.get(id)
    return nama ? `${nama} · ID ${id}` : `Supir #${id}`
  }

  function muatUlang() {
    daftar.reload()
    void refreshRingkasan()
  }

  function resetFilter() {
    setCari('')
    setTab('semua')
  }

  function bukaCreate() {
    setCreateError('')
    setCreateOpen(true)
  }

  function resetCreateForm() {
    setOrderDetail(null)
    setQtyOrder({})
    setCreateAlasan('')
    setCreateKesalahan(false)
    setCreateError('')
    setOrderIdInput(orderIdParam)
  }

  function tutupCreate() {
    if (aksi.loading || ambilOrderAksi.loading) return
    setCreateOpen(false)
    resetCreateForm()
  }

  function ubahOrderId(nilai: string) {
    setOrderIdInput(nilai)
    setCreateError('')
    const id = Number(nilai.trim().replace(/^#/, ''))
    if (orderDetail && id !== orderDetail.id) {
      setOrderDetail(null)
      setQtyOrder({})
    }
  }

  async function ambilOrder() {
    const bersih = orderIdInput.trim().replace(/^#/, '')
    const id = Number(bersih)
    if (!bersih || !Number.isInteger(id) || id <= 0) {
      setOrderDetail(null)
      setCreateError('Masukkan nomor order yang valid.')
      return
    }
    setCreateError('')
    try {
      const detail = await ambilOrderAksi.jalankan(() => api.get<OrderDetail>(`/orders/${id}`))
      setOrderDetail(detail)
      const qty: Record<number, string> = {}
      for (const item of detail.items) qty[item.product_id] = '0'
      setQtyOrder(qty)
      if (detail.status !== 'selesai') {
        setCreateError(
          `Order #${detail.id} berstatus ${ORDER_STATUS[detail.status].label.toLowerCase()}. Penggantian hanya untuk order berstatus selesai.`,
        )
      }
    } catch (e) {
      setOrderDetail(null)
      setQtyOrder({})
      setCreateError(pesanError(e))
    }
  }

  const createItemsValid = useMemo(() => {
    if (!orderDetail) return false
    return orderDetail.items.every((item) => {
      const n = parseDesimal(qtyOrder[item.product_id] ?? '0')
      return n !== null && n >= 0 && n <= item.jumlah + 1e-9
    })
  }, [orderDetail, qtyOrder])

  const createAdaItem = useMemo(() => {
    if (!orderDetail) return false
    return orderDetail.items.some((item) => {
      const n = parseDesimal(qtyOrder[item.product_id] ?? '0')
      return n !== null && n > 0
    })
  }, [orderDetail, qtyOrder])

  const createBisaKirim = Boolean(
    orderDetail &&
      orderDetail.status === 'selesai' &&
      createAlasan.trim() !== '' &&
      createKesalahan &&
      createItemsValid &&
      createAdaItem,
  )

  async function simpanPenggantian(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!orderDetail) return
    if (orderDetail.status !== 'selesai') {
      setCreateError('Penggantian hanya untuk order berstatus selesai.')
      return
    }
    const alasan = createAlasan.trim()
    if (!alasan) {
      setCreateError('Alasan penggantian wajib diisi.')
      return
    }
    const items: { product_id: number; jumlah: number }[] = []
    for (const item of orderDetail.items) {
      const nilai = parseDesimal(qtyOrder[item.product_id] ?? '0')
      if (nilai === null || nilai < 0 || nilai > item.jumlah + 1e-9) {
        setCreateError(
          `Jumlah ${item.nama} harus antara 0 dan ${qtyFmt(item.jumlah)} ${item.satuan}.`,
        )
        return
      }
      const jumlahBulat = bulat3(nilai)
      if (jumlahBulat > 0) items.push({ product_id: item.product_id, jumlah: jumlahBulat })
    }
    if (items.length === 0) {
      setCreateError('Pilih minimal satu barang dengan jumlah penggantian lebih dari 0.')
      return
    }
    if (!createKesalahan) {
      setCreateError('Centang konfirmasi bahwa penggantian ini karena kesalahan toko.')
      return
    }
    try {
      const dibuat = await aksi.jalankan(() =>
        api.post<Penggantian>(`/orders/${orderDetail.id}/penggantian`, {
          alasan,
          kesalahan_toko: true,
          items,
        }),
      )
      setCreateOpen(false)
      resetCreateForm()
      setTab('semua')
      setCari('')
      setNotice({
        teks: `Penggantian #${dibuat.id} untuk order #${dibuat.order_id} berhasil dibuat.`,
        ok: true,
      })
      muatUlang()
    } catch (e) {
      setCreateError(pesanError(e))
    }
  }

  function bukaJadwal(p: Penggantian) {
    const terakhir = p.pengiriman.length > 0 ? p.pengiriman[p.pengiriman.length - 1] : null
    setJadwalTarget(p)
    setJadwalSupirId(terakhir ? String(terakhir.supir_id) : '')
    setJadwalWaktu(datetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)))
    setJadwalAlamat(p.alamat ?? '')
    setJadwalHitung(false)
    setJadwalError('')
  }

  function tutupJadwal() {
    if (aksi.loading) return
    setJadwalTarget(null)
    setJadwalError('')
  }

  const jadwalIsoValid = keIsoLokal(jadwalWaktu) !== null

  async function kirimJadwal(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!jadwalTarget) return
    const supirId = Number(jadwalSupirId)
    if (!Number.isInteger(supirId) || supirId <= 0) {
      setJadwalError('Pilih supir terlebih dahulu.')
      return
    }
    const jadwalIso = keIsoLokal(jadwalWaktu)
    if (!jadwalIso) {
      setJadwalError('Jadwal kirim wajib diisi dengan waktu yang valid.')
      return
    }
    const alamat = jadwalAlamat.trim()
    if (!alamat) {
      setJadwalError('Alamat wajib diisi karena backend menolak alamat kosong.')
      return
    }
    if (!jadwalHitung) {
      setJadwalError('Centang konfirmasi hitung fisik sesuai sebelum menjadwalkan.')
      return
    }
    try {
      const dijadwalkan = await aksi.jalankan(() =>
        api.post<Penggantian>(`/penggantian/${jadwalTarget.id}/jadwalkan`, {
          hitung_fisik_sesuai: true,
          supir_id: supirId,
          jadwal: jadwalIso,
          alamat,
        }),
      )
      setJadwalTarget(null)
      setJadwalError('')
      setNotice({
        teks: `Pengiriman penggantian #${dijadwalkan.id} dijadwalkan pada ${tanggalJam(jadwalIso)}.`,
        ok: true,
      })
      muatUlang()
    } catch (e) {
      setJadwalError(pesanError(e))
    }
  }

  function bukaKembali(p: Penggantian) {
    const awal: Record<number, KembaliInput> = {}
    for (const item of p.items) awal[item.product_id] = { layak: '', rusak: '' }
    setKembaliInput(awal)
    setKembaliError('')
    setKembaliTarget(p)
  }

  function tutupKembali() {
    if (aksi.loading) return
    setKembaliTarget(null)
    setKembaliError('')
  }

  function ubahKembali(productId: number, kolom: keyof KembaliInput, nilai: string) {
    setKembaliInput((prev) => {
      const current = prev[productId] ?? { layak: '', rusak: '' }
      return {
        ...prev,
        [productId]: kolom === 'layak' ? { ...current, layak: nilai } : { ...current, rusak: nilai },
      }
    })
  }

  const kembaliBisaKirim = useMemo(() => {
    if (!kembaliTarget) return false
    const semuaValid = kembaliTarget.items.every(
      (item) => hitungSisaKembali(item, kembaliInput[item.product_id]).valid,
    )
    const adaIsi = kembaliTarget.items.some((item) => {
      const hitung = hitungSisaKembali(item, kembaliInput[item.product_id])
      return hitung.valid && hitung.layak + hitung.rusak > 0
    })
    return semuaValid && adaIsi
  }, [kembaliTarget, kembaliInput])

  async function kirimKembali(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!kembaliTarget) return
    const items: { product_id: number; jumlah: number; kondisi: 'layak' | 'rusak' }[] = []
    for (const item of kembaliTarget.items) {
      const hitung = hitungSisaKembali(item, kembaliInput[item.product_id])
      if (!hitung.valid) {
        setKembaliError(
          `Jumlah kembali ${item.nama} tidak valid. Sisa yang belum dicatat ${qtyFmt(hitung.sisa)} ${item.satuan}.`,
        )
        return
      }
      if (hitung.layak > 0) {
        items.push({ product_id: item.product_id, jumlah: hitung.layak, kondisi: 'layak' })
      }
      if (hitung.rusak > 0) {
        items.push({ product_id: item.product_id, jumlah: hitung.rusak, kondisi: 'rusak' })
      }
    }
    if (items.length === 0) {
      setKembaliError('Isi minimal satu jumlah barang kembali yang lebih dari 0.')
      return
    }
    try {
      const diperbarui = await aksi.jalankan(() =>
        api.post<Penggantian>(`/penggantian/${kembaliTarget.id}/barang-kembali`, { items }),
      )
      setKembaliTarget(null)
      setKembaliError('')
      setNotice({
        teks: `Barang kembali untuk penggantian #${diperbarui.id} berhasil dicatat.`,
        ok: true,
      })
      muatUlang()
    } catch (e) {
      setKembaliError(pesanError(e))
    }
  }

  async function terimaBukti(p: Penggantian) {
    setNotice(null)
    try {
      const selesai = await aksi.jalankan(() =>
        api.post<Penggantian>(`/penggantian/${p.id}/bukti/terima`),
      )
      setNotice({
        teks: `Bukti kirim penggantian #${selesai.id} diterima. Penggantian selesai dan stok dipotong.`,
        ok: true,
      })
      muatUlang()
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    }
  }

  function bukaTolak(p: Penggantian) {
    setTolakTarget(p)
    setTolakAlasan('')
    setTolakError('')
  }

  function tutupTolak() {
    if (aksi.loading) return
    setTolakTarget(null)
    setTolakError('')
  }

  async function kirimTolak(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!tolakTarget) return
    const alasan = tolakAlasan.trim()
    if (!alasan) {
      setTolakError('Alasan penolakan bukti wajib diisi.')
      return
    }
    try {
      const ditolak = await aksi.jalankan(() =>
        api.post<Penggantian>(`/penggantian/${tolakTarget.id}/bukti/gagal`, { alasan }),
      )
      setTolakTarget(null)
      setTolakAlasan('')
      setTolakError('')
      setNotice({
        teks: `Bukti kirim penggantian #${ditolak.id} ditolak. Anda dapat menjadwalkan ulang atau membatalkan.`,
        ok: true,
      })
      muatUlang()
    } catch (e) {
      setTolakError(pesanError(e))
    }
  }

  function bukaBatal(p: Penggantian) {
    setBatalTarget(p)
    setBatalAlasan('')
    setBatalDicek(false)
    setBatalError('')
  }

  function tutupBatal() {
    if (aksi.loading) return
    setBatalTarget(null)
    setBatalError('')
  }

  const batalTerakhir =
    batalTarget && batalTarget.pengiriman.length > 0
      ? batalTarget.pengiriman[batalTarget.pengiriman.length - 1]
      : null
  const batalPernahGagal = batalTarget ? batalTarget.pengiriman.some((d) => d.status === 'gagal') : false

  async function kirimBatal(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!batalTarget) return
    const alasan = batalAlasan.trim()
    if (!alasan) {
      setBatalError('Alasan pembatalan wajib diisi.')
      return
    }
    if (batalPernahGagal && !batalDicek) {
      setBatalError('Centang "Barang sudah dicek" karena penggantian ini pernah memiliki kiriman gagal.')
      return
    }
    try {
      const dibatalkan = await aksi.jalankan(() =>
        api.post<Penggantian>(`/penggantian/${batalTarget.id}/batal`, {
          alasan,
          barang_sudah_dicek: batalDicek,
        }),
      )
      setBatalTarget(null)
      setBatalAlasan('')
      setBatalDicek(false)
      setBatalError('')
      setNotice({ teks: `Penggantian #${dibatalkan.id} dibatalkan.`, ok: true })
      muatUlang()
    } catch (e) {
      setBatalError(pesanError(e))
    }
  }

  const jadwalTerakhir =
    jadwalTarget && jadwalTarget.pengiriman.length > 0
      ? jadwalTarget.pengiriman[jadwalTarget.pengiriman.length - 1]
      : null

  return (
    <>
      <PageHead
        eyebrow="Layanan purna jual"
        title="Penggantian barang"
        desc="Kelola penggantian barang karena kesalahan toko: buat penggantian untuk order selesai, jadwalkan pengiriman, catat barang kembali, dan periksa bukti kirim."
        action={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={daftar.reload}
              disabled={daftar.loading || aksi.loading}
            >
              <RefreshCw size={15} className={daftar.loading ? 'animate-spin' : undefined} /> Muat ulang
            </button>
            <button type="button" className="btn btn-primary" onClick={bukaCreate} disabled={aksi.loading}>
              <Plus size={16} /> Buat penggantian
            </button>
          </>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {daftar.error && daftar.data ? <Alert message={daftar.error} ok={false} /> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Semua penggantian" value={angka(jumlah.semua)} tone="lime" sub="Seluruh riwayat penggantian" />
        <Stat label="Diproses" value={angka(jumlah.diproses)} tone="sky" sub="Menunggu jadwal, kiriman, atau bukti" />
        <Stat label="Selesai" value={angka(jumlah.selesai)} tone="lime" sub="Barang pengganti sudah diterima" />
        <Stat label="Batal" value={angka(jumlah.batal)} tone="coral" sub="Penggantian dibatalkan" />
      </div>

      <div className="card mt-5 mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1">
            <label className="label" htmlFor="cari-penggantian">
              Cari penggantian
            </label>
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
              />
              <input
                id="cari-penggantian"
                className="input pr-10 pl-10"
                placeholder="Cari order ID, alasan, atau nama barang…"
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
                  <X size={15} />
                </button>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter status penggantian">
            {TAB_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`chip ${tab === key ? 'chip-on' : ''}`}
                onClick={() => setTab(key)}
              >
                {TAB_LABEL[key]}
                <span className="tnum opacity-70">{angka(jumlah[key])}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-xs text-[var(--color-mute)]">
          <span>
            Menampilkan <span className="tnum text-[var(--color-ink)]">{angka(hasil.length)}</span> dari{' '}
            <span className="tnum text-[var(--color-ink)]">{angka(semua.length)}</span> penggantian
          </span>
          {cari.trim() || tab !== 'semua' ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
              <RotateCcw size={14} /> Reset filter
            </button>
          ) : null}
        </div>
      </div>

      {daftar.loading && !daftar.data ? (
        <div className="grid gap-4 xl:grid-cols-2" aria-live="polite" aria-busy="true">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="card p-5">
              <div className="skeleton h-5 w-44 rounded-lg" />
              <div className="skeleton mt-3 h-4 w-32 rounded-lg" />
              <div className="skeleton mt-4 h-20 w-full rounded-xl" />
              <div className="skeleton mt-3 h-24 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : daftar.error && !daftar.data ? (
        <div className="card flex flex-col items-center p-6 text-center">
          <Alert message={daftar.error} ok={false} />
          <button type="button" className="btn btn-outline btn-sm" onClick={daftar.reload} disabled={daftar.loading}>
            <RefreshCw size={14} /> Coba lagi
          </button>
        </div>
      ) : hasil.length === 0 ? (
        <Empty
          title={semua.length === 0 ? 'Belum ada penggantian' : 'Tidak ada penggantian yang cocok'}
          desc={
            semua.length === 0
              ? 'Penggantian barang karena kesalahan toko akan muncul di sini setelah dibuat dari order yang sudah selesai.'
              : 'Coba kata kunci lain atau longgarkan filter status penggantian.'
          }
          action={
            semua.length > 0 ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                <RotateCcw size={14} /> Reset filter
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {hasil.map((p) => {
            const meta = STATUS_META[p.status]
            const terakhir = p.pengiriman.length > 0 ? p.pengiriman[p.pengiriman.length - 1] : null
            const buktiMasuk = terakhir?.status === 'bukti_masuk'
            const perluJadwalUlang =
              terakhir !== null && (terakhir.status === 'dijadwalkan' || terakhir.status === 'gagal')
            return (
              <article key={p.id} className="card flex flex-col p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="display text-xl font-semibold">Penggantian #{p.id}</h2>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-mute)]">
                      <Link
                        to={`/admin/transaksi/${p.order_id}`}
                        className="inline-flex items-center gap-0.5 font-medium text-[var(--color-sky)] transition-colors hover:text-[var(--color-lime)]"
                      >
                        Order #{p.order_id} <ChevronRight size={13} />
                      </Link>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={13} /> Dibuat {tanggalJam(p.created_at)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                  <div className="text-xs text-[var(--color-mute)]">Alasan</div>
                  <p className="mt-1 leading-relaxed">{p.alasan}</p>
                  <div className="mt-2.5 flex items-start gap-1.5 border-t border-[var(--color-line)] pt-2.5 text-xs text-[var(--color-mute)]">
                    <MapPin size={13} className="mt-0.5 shrink-0" />
                    <span className="break-words">
                      {p.alamat?.trim()
                        ? p.alamat
                        : 'Alamat belum diisi (order ambil sendiri atau perlu dilengkapi saat menjadwalkan).'}
                    </span>
                  </div>
                </div>

                {p.status === 'selesai' && p.selesai_pada ? (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-[rgba(79,209,161,.22)] bg-[rgba(79,209,161,.08)] px-3 py-2 text-xs text-[var(--color-positive)]">
                    <Check size={14} /> Selesai pada {tanggalJam(p.selesai_pada)}
                  </div>
                ) : null}
                {p.status === 'batal' && p.alasan_batal ? (
                  <div className="mt-3 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] px-3 py-2 text-xs text-[var(--color-coral)]">
                    Alasan batal: {p.alasan_batal}
                  </div>
                ) : null}

                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-medium">
                      <PackageOpen size={15} className="text-[var(--color-lime)]" /> Barang pengganti
                    </h3>
                    <Badge tone="neutral">{angka(p.items.length)} item</Badge>
                  </div>
                  {p.items.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-3 text-xs text-[var(--color-mute)]">
                      Tidak ada item pengganti pada data ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-[var(--color-line)]">
                      <table className="w-full min-w-[540px] text-left text-sm">
                        <thead>
                          <tr className="bg-[var(--color-panel2)] text-xs tracking-wider text-[var(--color-dim)] uppercase">
                            <th className="px-3 py-2 font-medium">Produk</th>
                            <th className="px-3 py-2 text-right font-medium">Diganti</th>
                            <th className="px-3 py-2 text-right font-medium">Layak</th>
                            <th className="px-3 py-2 text-right font-medium">Rusak</th>
                            <th className="px-3 py-2 text-right font-medium">Harga satuan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.items.map((item) => (
                            <tr key={item.product_id} className="border-t border-[var(--color-line)]">
                              <td className="px-3 py-2.5">
                                <div className="font-medium">{item.nama}</div>
                                <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                                  #{item.product_id} · {item.merek}
                                </div>
                              </td>
                              <td className="tnum px-3 py-2.5 text-right align-top whitespace-nowrap">
                                {qtyFmt(item.jumlah)}{' '}
                                <span className="text-xs text-[var(--color-mute)]">{item.satuan}</span>
                              </td>
                              <td className="tnum px-3 py-2.5 text-right align-top whitespace-nowrap text-[var(--color-positive)]">
                                {qtyFmt(item.kembali_layak)}
                              </td>
                              <td className="tnum px-3 py-2.5 text-right align-top whitespace-nowrap text-[var(--color-coral)]">
                                {qtyFmt(item.kembali_rusak)}
                              </td>
                              <td className="tnum px-3 py-2.5 text-right align-top whitespace-nowrap">
                                {rupiah(item.harga_satuan)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-medium">
                      <Truck size={15} className="text-[var(--color-sky)]" /> Pengiriman
                    </h3>
                    <Badge tone="neutral">{angka(p.pengiriman.length)} kiriman</Badge>
                  </div>
                  {p.pengiriman.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-3 text-xs text-[var(--color-mute)]">
                      Belum ada jadwal pengiriman.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {p.pengiriman.map((d, index) => (
                        <div
                          key={d.id}
                          className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <DeliveryBadge delivery={d} />
                              <span className="text-xs text-[var(--color-mute)]">Kiriman #{d.id}</span>
                              {index === p.pengiriman.length - 1 ? (
                                <Badge tone="neutral">Terakhir</Badge>
                              ) : null}
                            </div>
                            <span className="inline-flex items-center gap-1 text-xs text-[var(--color-mute)]">
                              <Clock size={13} /> Jadwal {tanggalJam(d.jadwal)}
                            </span>
                          </div>
                          <div className="mt-2 grid gap-1.5 text-xs text-[var(--color-mute)] sm:grid-cols-2">
                            <span className="inline-flex items-center gap-1.5">
                              <UserIcon size={13} /> {labelSupir(d.supir_id)}
                            </span>
                            {d.tiba_dari || d.tiba_sampai ? (
                              <span className="sm:text-right">
                                Perkiraan tiba {d.tiba_dari ? tanggalJam(d.tiba_dari) : '—'} s.d.{' '}
                                {d.tiba_sampai ? tanggalJam(d.tiba_sampai) : '—'}
                              </span>
                            ) : null}
                          </div>
                          {d.catatan_gagal ? (
                            <div className="mt-2 rounded-lg border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.08)] px-3 py-2 text-xs text-[var(--color-coral)]">
                              Catatan gagal: {d.catatan_gagal}
                            </div>
                          ) : null}
                          {d.foto_path ? (
                            <div className="mt-3">
                              <FileImage
                                path={d.foto_path}
                                alt={`Foto bukti kirim penggantian #${p.id} kiriman #${d.id}`}
                                className="h-44 w-full rounded-xl border border-[var(--color-line)] object-cover"
                              />
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {p.status === 'diproses' ? (
                  <div className="mt-4 border-t border-[var(--color-line)] pt-4">
                    {buktiMasuk ? (
                      <p className="mb-3 flex items-start gap-1.5 rounded-xl border border-[rgba(240,179,91,.24)] bg-[rgba(240,179,91,.07)] px-3 py-2 text-xs text-[var(--color-amber)]">
                        <Info size={14} className="mt-0.5 shrink-0" />
                        Bukti kirim sudah masuk. Periksa foto bukti, lalu terima atau tolak bukti tersebut.
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => bukaJadwal(p)}
                        disabled={aksi.loading}
                      >
                        <CalendarClock size={15} /> {perluJadwalUlang ? 'Jadwalkan ulang' : 'Jadwalkan'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => bukaKembali(p)}
                        disabled={aksi.loading}
                      >
                        <PackageCheck size={15} /> Catat barang kembali
                      </button>
                      {buktiMasuk ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void terimaBukti(p)}
                            disabled={aksi.loading}
                          >
                            {aksi.loading ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Check size={15} />
                            )}{' '}
                            Terima bukti
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => bukaTolak(p)}
                            disabled={aksi.loading}
                          >
                            <X size={15} /> Tolak bukti
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => bukaBatal(p)}
                        disabled={aksi.loading}
                      >
                        <Ban size={15} /> Batal
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={tutupCreate}
        title="Buat penggantian"
        desc="Penggantian hanya untuk order berstatus selesai dan karena kesalahan toko."
        wide
      >
        {createError ? <Alert message={createError} ok={false} /> : null}
        <div>
          <label className="label" htmlFor="buat-order-id">
            Order ID
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="buat-order-id"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className="input"
              placeholder="Contoh: 123"
              value={orderIdInput}
              onChange={(e) => ubahOrderId(e.target.value)}
              disabled={aksi.loading || ambilOrderAksi.loading}
            />
            <button
              type="button"
              className="btn btn-outline shrink-0"
              onClick={() => void ambilOrder()}
              disabled={ambilOrderAksi.loading || aksi.loading}
            >
              {ambilOrderAksi.loading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <PackageSearch size={15} />
              )}{' '}
              Ambil barang order
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[var(--color-mute)]">
            Masukkan nomor order yang sudah selesai, lalu ambil daftar barangnya.
          </p>
        </div>

        {orderDetail ? (
          <form id="form-buat-penggantian" onSubmit={simpanPenggantian} className="mt-4 space-y-4" noValidate>
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Order #{orderDetail.id}</span>
                  <OrderStatusBadge order={orderDetail} />
                </div>
                <span className="tnum text-sm text-[var(--color-mute)]">{rupiah(orderDetail.total)}</span>
              </div>
              <div className="mt-2 grid gap-1 text-xs text-[var(--color-mute)] sm:grid-cols-2">
                <span>
                  Pelanggan:{' '}
                  {orderDetail.customer?.nama?.trim() ||
                    (orderDetail.customer?.nomor_wa
                      ? orderDetail.customer.nomor_wa
                      : orderDetail.customer_id
                        ? `Pelanggan #${orderDetail.customer_id}`
                        : 'Pembeli kasir')}
                </span>
                <span className="break-words">
                  Alamat: {orderDetail.alamat?.trim() || 'Tidak diantar / belum ada alamat'}
                </span>
              </div>
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">Barang order</h3>
                <span className="text-xs text-[var(--color-mute)]">
                  Isi jumlah pengganti 0 sampai jumlah yang dipesan.
                </span>
              </div>
              {orderDetail.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-3 text-xs text-[var(--color-mute)]">
                  Order ini tidak memiliki barang.
                </div>
              ) : (
                <div className="space-y-2">
                  {orderDetail.items.map((item) => {
                    const nilai = qtyOrder[item.product_id] ?? '0'
                    const angkaQty = parseDesimal(nilai)
                    const tidakValid =
                      angkaQty === null || angkaQty < 0 || angkaQty > item.jumlah + 1e-9
                    return (
                      <div key={item.product_id} className="rounded-xl border border-[var(--color-line)] p-3">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                          <div className="min-w-0">
                            <div className="font-medium">{item.nama}</div>
                            <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                              #{item.product_id} · {item.merek}
                            </div>
                            <div className="mt-1 text-xs text-[var(--color-mute)]">
                              Dipesan{' '}
                              <span className="tnum text-[var(--color-ink)]">{qtyFmt(item.jumlah)}</span>{' '}
                              {item.satuan} · {rupiah(item.harga_satuan)} / {item.satuan}
                            </div>
                          </div>
                          <div className="w-full sm:w-44">
                            <label className="label" htmlFor={`ganti-qty-${item.product_id}`}>
                              Jumlah pengganti
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                id={`ganti-qty-${item.product_id}`}
                                type="number"
                                min={0}
                                max={item.jumlah}
                                step="any"
                                inputMode="decimal"
                                className="input"
                                value={nilai}
                                onChange={(e) =>
                                  setQtyOrder((prev) => ({
                                    ...prev,
                                    [item.product_id]: e.target.value,
                                  }))
                                }
                                disabled={aksi.loading}
                              />
                              <span className="shrink-0 text-xs text-[var(--color-mute)]">{item.satuan}</span>
                            </div>
                            {tidakValid ? (
                              <p className="mt-1 text-xs text-[var(--color-coral)]">
                                Jumlah harus antara 0 dan {qtyFmt(item.jumlah)} {item.satuan}.
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              <p className="mt-2 text-xs text-[var(--color-mute)]">
                Minimal satu barang harus memiliki jumlah pengganti lebih dari 0. Hanya barang dengan jumlah
                lebih dari 0 yang dikirim ke server.
              </p>
            </div>

            <div>
              <label className="label" htmlFor="buat-alasan">
                Alasan penggantian
              </label>
              <textarea
                id="buat-alasan"
                className="input min-h-24"
                maxLength={500}
                value={createAlasan}
                onChange={(e) => setCreateAlasan(e.target.value)}
                placeholder="Contoh: barang yang dikirim salah ukuran atau rusak karena kesalahan toko."
                disabled={aksi.loading}
              />
            </div>

            <label
              htmlFor="buat-kesalahan"
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm"
            >
              <input
                id="buat-kesalahan"
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={createKesalahan}
                onChange={(e) => setCreateKesalahan(e.target.checked)}
                disabled={aksi.loading}
              />
              <span>
                <span className="font-medium">Konfirmasi kesalahan toko</span>
                <span className="mt-0.5 block text-xs text-[var(--color-mute)]">
                  Saya memastikan penggantian ini karena kesalahan toko, bukan permintaan pelanggan.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={tutupCreate}
                disabled={aksi.loading || ambilOrderAksi.loading}
              >
                Kembali
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={aksi.loading || ambilOrderAksi.loading || !createBisaKirim}
              >
                {aksi.loading ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Simpan
                penggantian
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5 flex justify-end border-t border-[var(--color-line)] pt-4">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={tutupCreate}
              disabled={ambilOrderAksi.loading}
            >
              Kembali
            </button>
          </div>
        )}
      </Modal>

      <Modal
        open={jadwalTarget !== null}
        onClose={tutupJadwal}
        title={jadwalTerakhir?.status === 'gagal' ? 'Jadwalkan ulang pengiriman' : 'Jadwalkan pengiriman pengganti'}
        desc={
          jadwalTarget
            ? `Penggantian #${jadwalTarget.id} · Order #${jadwalTarget.order_id}`
            : undefined
        }
      >
        {jadwalError ? <Alert message={jadwalError} ok={false} /> : null}
        {jadwalTarget ? (
          <form onSubmit={kirimJadwal} className="space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="jadwal-supir">
                Supir
              </label>
              <select
                id="jadwal-supir"
                className="input"
                value={jadwalSupirId}
                onChange={(e) => setJadwalSupirId(e.target.value)}
                disabled={aksi.loading || supir.loading}
              >
                <option value="">{supir.loading ? 'Memuat daftar supir…' : 'Pilih supir'}</option>
                {(supir.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nama} · @{s.username}
                  </option>
                ))}
              </select>
              {supir.error ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-coral)]">
                  <span>{supir.error}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={supir.reload}
                    disabled={supir.loading}
                  >
                    Muat ulang supir
                  </button>
                </div>
              ) : null}
              {!supir.loading && !supir.error && (supir.data ?? []).length === 0 ? (
                <p className="mt-1.5 text-xs text-[var(--color-amber)]">Belum ada supir aktif yang bisa dipilih.</p>
              ) : null}
            </div>

            <div>
              <label className="label" htmlFor="jadwal-waktu">
                Jadwal kirim
              </label>
              <input
                id="jadwal-waktu"
                type="datetime-local"
                className="input"
                value={jadwalWaktu}
                onChange={(e) => setJadwalWaktu(e.target.value)}
                disabled={aksi.loading}
              />
              <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                Bawaan satu jam dari sekarang. Penjadwalan boleh diulang sebelum supir berangkat atau setelah
                kiriman gagal; backend tetap memvalidasi status kiriman.
              </p>
            </div>

            <div>
              <label className="label" htmlFor="jadwal-alamat">
                Alamat
              </label>
              <textarea
                id="jadwal-alamat"
                className="input min-h-20"
                value={jadwalAlamat}
                onChange={(e) => setJadwalAlamat(e.target.value)}
                placeholder="Alamat pengantaran barang pengganti"
                disabled={aksi.loading}
              />
              <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                Alamat wajib diisi. Backend menolak alamat kosong bila order asal tidak diantar.
              </p>
            </div>

            <label
              htmlFor="jadwal-hitung"
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm"
            >
              <input
                id="jadwal-hitung"
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={jadwalHitung}
                onChange={(e) => setJadwalHitung(e.target.checked)}
                disabled={aksi.loading}
              />
              <span>
                <span className="font-medium">Hitung fisik sesuai</span>
                <span className="mt-0.5 block text-xs text-[var(--color-mute)]">
                  Saya sudah menghitung barang pengganti dan jumlahnya sesuai. Barang tidak boleh keluar jika
                  belum sesuai.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button type="button" className="btn btn-ghost" onClick={tutupJadwal} disabled={aksi.loading}>
                Kembali
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  aksi.loading ||
                  supir.loading ||
                  !jadwalSupirId ||
                  !jadwalIsoValid ||
                  !jadwalAlamat.trim() ||
                  !jadwalHitung
                }
              >
                {aksi.loading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <CalendarClock size={15} />
                )}{' '}
                Jadwalkan
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={kembaliTarget !== null}
        onClose={tutupKembali}
        title="Catat barang kembali"
        desc={
          kembaliTarget
            ? `Penggantian #${kembaliTarget.id} · Order #${kembaliTarget.order_id}`
            : undefined
        }
        wide
      >
        {kembaliError ? <Alert message={kembaliError} ok={false} /> : null}
        {kembaliTarget ? (
          <form onSubmit={kirimKembali} className="space-y-4" noValidate>
            <p className="text-xs text-[var(--color-mute)]">
              Barang layak menambah stok kembali, barang rusak hanya dicatat. Isi jumlah yang benar-benar sudah
              sampai di toko.
            </p>
            {kembaliTarget.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-line2)] p-3 text-xs text-[var(--color-mute)]">
                Tidak ada item penggantian yang bisa dicatat.
              </div>
            ) : (
              <div className="space-y-3">
                {kembaliTarget.items.map((item) => {
                  const hitung = hitungSisaKembali(item, kembaliInput[item.product_id])
                  const input = kembaliInput[item.product_id] ?? { layak: '', rusak: '' }
                  return (
                    <div key={item.product_id} className="rounded-xl border border-[var(--color-line)] p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium">{item.nama}</div>
                          <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                            #{item.product_id} · {item.merek} · diganti {qtyFmt(item.jumlah)} {item.satuan}
                          </div>
                        </div>
                        {hitung.sisa <= 0 ? (
                          <Badge tone="lime">Selesai dicatat</Badge>
                        ) : (
                          <Badge tone="amber">
                            Sisa {qtyFmt(hitung.sisa)} {item.satuan}
                          </Badge>
                        )}
                      </div>
                      <div className="tnum mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--color-mute)]">
                        <span>
                          Kembali layak: <span className="text-[var(--color-positive)]">{qtyFmt(item.kembali_layak)}</span>
                        </span>
                        <span>
                          Kembali rusak: <span className="text-[var(--color-coral)]">{qtyFmt(item.kembali_rusak)}</span>
                        </span>
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="label" htmlFor={`kembali-layak-${item.product_id}`}>
                            Layak
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id={`kembali-layak-${item.product_id}`}
                              type="number"
                              min={0}
                              max={bulat3(hitung.sisa)}
                              step="any"
                              inputMode="decimal"
                              className="input"
                              value={input.layak}
                              onChange={(e) => ubahKembali(item.product_id, 'layak', e.target.value)}
                              disabled={aksi.loading || hitung.sisa <= 0}
                            />
                            <span className="shrink-0 text-xs text-[var(--color-mute)]">{item.satuan}</span>
                          </div>
                        </div>
                        <div>
                          <label className="label" htmlFor={`kembali-rusak-${item.product_id}`}>
                            Rusak
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id={`kembali-rusak-${item.product_id}`}
                              type="number"
                              min={0}
                              max={bulat3(hitung.sisa)}
                              step="any"
                              inputMode="decimal"
                              className="input"
                              value={input.rusak}
                              onChange={(e) => ubahKembali(item.product_id, 'rusak', e.target.value)}
                              disabled={aksi.loading || hitung.sisa <= 0}
                            />
                            <span className="shrink-0 text-xs text-[var(--color-mute)]">{item.satuan}</span>
                          </div>
                        </div>
                      </div>
                      {!hitung.valid ? (
                        <p className="mt-1.5 text-xs text-[var(--color-coral)]">
                          Total layak dan rusak tidak boleh melebihi sisa {qtyFmt(hitung.sisa)} {item.satuan}.
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={tutupKembali}
                disabled={aksi.loading}
              >
                Kembali
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={aksi.loading || !kembaliBisaKirim}
              >
                {aksi.loading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <PackageCheck size={15} />
                )}{' '}
                Simpan barang kembali
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={tolakTarget !== null}
        onClose={tutupTolak}
        title="Tolak bukti kirim"
        desc={
          tolakTarget
            ? `Penggantian #${tolakTarget.id} · Order #${tolakTarget.order_id}`
            : undefined
        }
      >
        {tolakError ? <Alert message={tolakError} ok={false} /> : null}
        {tolakTarget ? (
          <form onSubmit={kirimTolak} className="space-y-4" noValidate>
            <p className="flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.24)] bg-[rgba(240,179,91,.07)] p-3 text-xs text-[var(--color-amber)]">
              <Info size={15} className="mt-0.5 shrink-0" />
              Bukti akan ditolak dan kiriman ditandai gagal. Setelah itu penggantian dapat dijadwalkan ulang atau
              dibatalkan.
            </p>
            <div>
              <label className="label" htmlFor="tolak-alasan">
                Alasan penolakan bukti
              </label>
              <textarea
                id="tolak-alasan"
                className="input min-h-24"
                maxLength={500}
                value={tolakAlasan}
                onChange={(e) => setTolakAlasan(e.target.value)}
                placeholder="Contoh: foto buram atau barang belum sampai ke pelanggan."
                disabled={aksi.loading}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button type="button" className="btn btn-ghost" onClick={tutupTolak} disabled={aksi.loading}>
                Kembali
              </button>
              <button
                type="submit"
                className="btn btn-danger"
                disabled={aksi.loading || !tolakAlasan.trim()}
              >
                {aksi.loading ? <Loader2 size={15} className="animate-spin" /> : <X size={15} />} Tolak bukti
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={batalTarget !== null}
        onClose={tutupBatal}
        title="Batalkan penggantian"
        desc={
          batalTarget
            ? `Penggantian #${batalTarget.id} · Order #${batalTarget.order_id}`
            : undefined
        }
      >
        {batalError ? <Alert message={batalError} ok={false} /> : null}
        {batalTarget ? (
          <form onSubmit={kirimBatal} className="space-y-4" noValidate>
            {batalTerakhir &&
            (batalTerakhir.status === 'dikirim' || batalTerakhir.status === 'bukti_masuk') ? (
              <p className="flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.24)] bg-[rgba(240,179,91,.07)] p-3 text-xs text-[var(--color-amber)]">
                <Info size={15} className="mt-0.5 shrink-0" />
                Kiriman terakhir berstatus {DELIVERY_STATUS[batalTerakhir.status].label}. Backend akan menolak
                pembatalan bila kiriman masih dalam perjalanan atau menunggu bukti.
              </p>
            ) : null}
            <div>
              <label className="label" htmlFor="batal-alasan">
                Alasan pembatalan
              </label>
              <textarea
                id="batal-alasan"
                className="input min-h-24"
                maxLength={500}
                value={batalAlasan}
                onChange={(e) => setBatalAlasan(e.target.value)}
                placeholder="Contoh: pelanggan tidak membutuhkan penggantian atau barang tersedia di toko."
                disabled={aksi.loading}
              />
            </div>
            <label
              htmlFor="batal-dicek"
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm"
            >
              <input
                id="batal-dicek"
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={batalDicek}
                onChange={(e) => setBatalDicek(e.target.checked)}
                disabled={aksi.loading}
              />
              <span>
                <span className="font-medium">Barang sudah dicek</span>
                <span className="mt-0.5 block text-xs text-[var(--color-mute)]">
                  {batalPernahGagal
                    ? 'Penggantian ini pernah memiliki kiriman gagal, jadi barang wajib sudah dicek sebelum dibatalkan. Backend mewajibkan centang ini bernilai true.'
                    : 'Centang bila barang pengganti sudah dicek. Backend mewajibkan true bila pernah ada kiriman gagal.'}
                </span>
              </span>
            </label>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button type="button" className="btn btn-ghost" onClick={tutupBatal} disabled={aksi.loading}>
                Kembali
              </button>
              <button
                type="submit"
                className="btn btn-danger"
                disabled={aksi.loading || !batalAlasan.trim() || (batalPernahGagal && !batalDicek)}
              >
                {aksi.loading ? <Loader2 size={15} className="animate-spin" /> : <Ban size={15} />} Batal
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  )
}

