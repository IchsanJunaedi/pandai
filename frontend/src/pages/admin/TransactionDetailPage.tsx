import { useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Banknote,
  Check,
  Clock,
  Copy,
  FileText,
  History,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  PackageCheck,
  PackageOpen,
  Pencil,
  RefreshCw,
  RotateCcw,
  User as UserIcon,
  X,
} from 'lucide-react'
import { FileImage } from '../../components/FileImage'
import { Alert, Badge, Empty, Modal, PageHead, Stat } from '../../components/ui'
import { api, pesanError } from '../../lib/api'
import {
  DELIVERY_STATUS,
  METODE,
  ORDER_STATUS,
  PAYMENT_STATUS,
  PENGAMBILAN,
  datetimeLocalValue,
  inisial,
  jam,
  keIsoLokal,
  qtyFmt,
  rupiah,
  salin,
  sisaWaktu,
  subtotal,
  tanggalJam,
  waLink,
  waTampil,
} from '../../lib/format'
import { useActionLoading, useAsyncData, useBeforeUnload } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  Delivery,
  HasilSerah,
  MetodeBayar,
  Nota,
  Order,
  OrderDetail,
  Pengambilan,
  User,
} from '../../lib/types'
import { DeliveryBadge, ItemRows, OrderProgress, OrderStatusBadge, PaymentBadge } from './shared'

interface Pesan {
  teks: string
  ok: boolean
}

interface EditItem {
  product_id: number
  nama: string
  merek: string
  satuan: string
  jumlah: string
  harga_satuan: number
}

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (bersih === '') return null
  const n = Number(bersih)
  return Number.isFinite(n) ? n : null
}

function bulat3(n: number): number {
  return Math.round(n * 1000) / 1000
}

function deliveryTerakhir(detail: OrderDetail): Delivery | null {
  if (detail.pengiriman.length === 0) return null
  return detail.pengiriman[detail.pengiriman.length - 1]
}

function formatEta(delivery: Delivery): string | null {
  const awal = delivery.tiba_dari ? jam(delivery.tiba_dari) : null
  const akhir = delivery.tiba_sampai ? jam(delivery.tiba_sampai) : null
  if (awal && akhir) return `${awal}–${akhir}`
  return awal ?? akhir
}

const LABEL_AKSI: Record<string, string> = {
  buat_draf: 'Buat draf pesanan',
  pindah_status: 'Perubahan status',
  setujui_order: 'Setujui pesanan',
  tolak_order: 'Tolak pesanan',
  ubah_order: 'Ubah rincian pesanan',
  batal_order: 'Batalkan pesanan',
  batal_customer: 'Dibatalkan pelanggan',
  unggah_bukti: 'Unggah bukti bayar',
  bukti_bayar: 'Bukti pembayaran masuk',
  pembayaran_lunas: 'Pembayaran ditandai lunas',
  tolak_pembayaran: 'Bukti bayar ditolak',
  refund_pembayaran: 'Refund pembayaran',
  siapkan_order: 'Siapkan & jadwalkan kirim',
  serahkan_order: 'Barang diserahkan di toko',
  berangkat: 'Supir berangkat mengantar',
  bukti_kirim: 'Foto bukti terima diunggah',
  terima_bukti: 'Bukti terima disetujui',
  gagal_kirim: 'Pengantaran dilaporkan gagal',
}

const LABEL_FIELD: Record<string, string> = {
  status: 'Status',
  total: 'Total',
  ongkir: 'Ongkir',
  kode_unik: 'Kode unik',
  nominal: 'Nominal tagihan',
  nominal_masuk: 'Nominal masuk',
  uang_diterima: 'Uang diterima',
  kembalian: 'Kembalian',
  dikonfirmasi_pada: 'Dikonfirmasi',
  disetujui_pada: 'Disetujui',
  siap_pada: 'Siap pada',
  selesai_pada: 'Selesai pada',
  batas_waktu: 'Batas waktu',
  jadwal: 'Jadwal kirim',
  metode_bayar: 'Metode bayar',
  pengambilan: 'Pengambilan',
  alamat: 'Alamat',
  alasan: 'Alasan',
  alasan_batal: 'Alasan batal',
  catatan: 'Catatan',
  ref_mutasi: 'Ref. mutasi',
  supir_id: 'ID Supir',
  delivery_id: 'ID Pengiriman',
  terima_selisih: 'Terima selisih',
  kesalahan_toko: 'Kesalahan toko',
  sudah_cek_mutasi: 'Sudah cek mutasi',
  hitung_fisik_sesuai: 'Hitung fisik sesuai',
}

const FIELD_RUPIAH = new Set([
  'total',
  'ongkir',
  'nominal',
  'nominal_masuk',
  'uang_diterima',
  'kembalian',
  'selisih',
  'harga',
  'harga_satuan',
])

function formatAksi(aksi: string): string {
  if (LABEL_AKSI[aksi]) return LABEL_AKSI[aksi]
  const teks = aksi.replace(/_/g, ' ')
  return teks.charAt(0).toUpperCase() + teks.slice(1)
}

function formatAktor(aktor: string): string {
  if (aktor.startsWith('customer:')) return `Pelanggan #${aktor.slice(9)}`
  if (aktor.startsWith('user:')) return `Admin #${aktor.slice(5)}`
  if (aktor === 'sistem' || aktor === 'system') return 'Sistem otomatis'
  return aktor
}

function formatNilaiField(key: string, val: unknown): string {
  if (val === null || val === undefined || val === '') return '-'
  if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak'
  if (typeof val === 'number') {
    if (FIELD_RUPIAH.has(key)) return rupiah(val)
    return qtyFmt(val)
  }
  if (typeof val === 'string') {
    if (key === 'status') {
      if (val in ORDER_STATUS) return ORDER_STATUS[val as keyof typeof ORDER_STATUS].label
      if (val in PAYMENT_STATUS) return PAYMENT_STATUS[val as keyof typeof PAYMENT_STATUS].label
      if (val in DELIVERY_STATUS) return DELIVERY_STATUS[val as keyof typeof DELIVERY_STATUS].label
    }
    if (key === 'metode_bayar' && val in METODE) return METODE[val as keyof typeof METODE]
    if (key === 'pengambilan' && val in PENGAMBILAN) return PENGAMBILAN[val as keyof typeof PENGAMBILAN]
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) return tanggalJam(val)
    return val
  }
  if (Array.isArray(val)) {
    return `${val.length} item`
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
    return entries.map(([k, v]) => `${LABEL_FIELD[k] ?? k.replace(/_/g, ' ')}: ${formatNilaiField(k, v)}`).join(' · ')
  }
  return String(val)
}

function AuditPanel({ label, value }: { label: string; value: unknown }) {
  const kosong =
    value === null ||
    value === undefined ||
    (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as Record<string, unknown>).length === 0)

  if (kosong) {
    return (
      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2.5">
        <div className="text-[10.5px] font-semibold tracking-wider text-[var(--color-dim)] uppercase">{label}</div>
        <div className="mt-1 text-xs text-[var(--color-dim)]">Belum ada data</div>
      </div>
    )
  }

  if (typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
    return (
      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2.5">
        <div className="mb-2 text-[10.5px] font-semibold tracking-wider text-[var(--color-dim)] uppercase">{label}</div>
        <dl className="space-y-1.5 text-xs">
          {entries.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[var(--color-mute)]">{LABEL_FIELD[k] ?? k.replace(/_/g, ' ')}</dt>
              <dd className="tnum min-w-0 text-right font-medium text-[var(--color-ink)] break-words">
                {formatNilaiField(k, v)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2.5">
      <div className="mb-1 text-[10.5px] font-semibold tracking-wider text-[var(--color-dim)] uppercase">{label}</div>
      <div className="text-xs font-medium text-[var(--color-ink)]">{formatNilaiField('', value)}</div>
    </div>
  )
}

function bisaTandaiLunas(detail: OrderDetail): boolean {
  const payment = detail.pembayaran
  if (!payment || payment.status === 'lunas' || payment.status === 'refund') return false
  return detail.status === 'menunggu_bayar' || detail.status === 'cek_bayar' || detail.status === 'batal'
}

function bisaRefund(detail: OrderDetail): boolean {
  const payment = detail.pembayaran
  if (!payment || payment.status === 'refund') return false
  if (payment.status === 'lunas') return detail.status === 'disiapkan' || detail.status === 'selesai'
  return detail.status === 'batal'
}

function namaPelangganDetail(detail: OrderDetail): string {
  const customer = detail.customer
  const nama = customer?.nama?.trim()
  if (nama) return nama
  if (customer?.nomor_wa) return waTampil(customer.nomor_wa)
  if (detail.customer_id !== null) return `Pelanggan #${detail.customer_id}`
  return detail.sumber === 'kasir' ? 'Pembeli kasir' : 'Pelanggan WhatsApp'
}

function Bidang({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--color-mute)]">{label}</dt>
      <dd className="mt-1 text-sm break-words">{children}</dd>
    </div>
  )
}

export default function TransactionDetailPage() {
  const { id } = useParams<{ id: string }>()
  const orderId = Number(id)
  const idValid = Number.isInteger(orderId) && orderId > 0
  const { refreshRingkasan } = usePandai()
  const detailSumber = useAsyncData<OrderDetail>(() => {
    if (!idValid) return Promise.reject(new Error('Order tidak ditemukan.'))
    return api.get<OrderDetail>(`/orders/${orderId}`)
  }, [orderId, idValid])
  const supirSumber = useAsyncData<User[]>(() => api.get<User[]>('/supir'), [])
  const { loading: memproses, jalankan } = useActionLoading()

  const [notice, setNotice] = useState<Pesan | null>(null)
  const [sekarang, setSekarang] = useState(() => Date.now())

  const [tolakOpen, setTolakOpen] = useState(false)
  const [tolakAlasan, setTolakAlasan] = useState('')
  const [tolakError, setTolakError] = useState('')

  const [ubahOpen, setUbahOpen] = useState(false)
  const [ubahItems, setUbahItems] = useState<EditItem[]>([])
  const [ubahOngkir, setUbahOngkir] = useState('0')
  const [ubahMetode, setUbahMetode] = useState<MetodeBayar>('transfer')
  const [ubahPengambilan, setUbahPengambilan] = useState<Pengambilan>('antar')
  const [ubahAlamat, setUbahAlamat] = useState('')
  const [ubahCatatan, setUbahCatatan] = useState('')
  const [ubahError, setUbahError] = useState('')

  const [batalOpen, setBatalOpen] = useState(false)
  const [batalAlasan, setBatalAlasan] = useState('')
  const [batalCek, setBatalCek] = useState(false)
  const [batalError, setBatalError] = useState('')

  const [lunasOpen, setLunasOpen] = useState(false)
  const [lunasNominal, setLunasNominal] = useState('')
  const [lunasRef, setLunasRef] = useState('')
  const [lunasCatatan, setLunasCatatan] = useState('')
  const [lunasError, setLunasError] = useState('')

  const [tolakBayarOpen, setTolakBayarOpen] = useState(false)
  const [tolakBayarAlasan, setTolakBayarAlasan] = useState('')
  const [tolakBayarError, setTolakBayarError] = useState('')

  const [linkOpen, setLinkOpen] = useState(false)
  const [linkError, setLinkError] = useState('')

  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAlasan, setRefundAlasan] = useState('')
  const [refundKesalahan, setRefundKesalahan] = useState(false)
  const [refundNominal, setRefundNominal] = useState('')
  const [refundRef, setRefundRef] = useState('')
  const [refundError, setRefundError] = useState('')

  const [siapkanOpen, setSiapkanOpen] = useState(false)
  const [siapkanSupirId, setSiapkanSupirId] = useState('')
  const [siapkanJadwal, setSiapkanJadwal] = useState('')
  const [siapkanHitung, setSiapkanHitung] = useState(false)
  const [siapkanError, setSiapkanError] = useState('')

  const [serahkanOpen, setSerahkanOpen] = useState(false)
  const [serahkanUang, setSerahkanUang] = useState('')
  const [serahkanError, setSerahkanError] = useState('')

  const [gagalOpen, setGagalOpen] = useState(false)
  const [gagalAksi, setGagalAksi] = useState<'kirim_ulang' | 'batal'>('kirim_ulang')
  const [gagalAlasan, setGagalAlasan] = useState('')
  const [gagalDicek, setGagalDicek] = useState(false)
  const [gagalError, setGagalError] = useState('')

  const [notaOpen, setNotaOpen] = useState(false)
  const [notaLoading, setNotaLoading] = useState(false)
  const [notaText, setNotaText] = useState('')
  const [notaError, setNotaError] = useState('')
  const [notaTersalin, setNotaTersalin] = useState(false)

  const formKotor =
    (tolakOpen && tolakAlasan.trim() !== '') ||
    (batalOpen && batalAlasan.trim() !== '') ||
    (lunasOpen && (lunasRef.trim() !== '' || lunasCatatan.trim() !== '')) ||
    (tolakBayarOpen && tolakBayarAlasan.trim() !== '') ||
    (gagalOpen && gagalAlasan.trim() !== '') ||
    (refundOpen && (refundAlasan.trim() !== '' || refundNominal.trim() !== '' || refundRef.trim() !== '')) ||
    (ubahOpen && (ubahCatatan.trim() !== '' || ubahAlamat.trim() !== '')) ||
    (siapkanOpen && siapkanJadwal !== '') ||
    (serahkanOpen && serahkanUang.trim() !== '')

  useBeforeUnload(formKotor)

  useEffect(() => {
    const timer = window.setInterval(() => setSekarang(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const petaSupir = useMemo(
    () => new Map((supirSumber.data ?? []).map((item) => [item.id, item.nama])),
    [supirSumber.data],
  )

  const detail = detailSumber.data && detailSumber.data.id === orderId ? detailSumber.data : null
  const tidakDitemukan =
    detail === null &&
    !detailSumber.loading &&
    (!idValid || detailSumber.error.toLowerCase().includes('tidak ditemukan'))

  if (!detail) {
    return (
      <>
        <Link to="/admin/transaksi" className="btn btn-ghost btn-sm mb-3 -ml-2">
          <ArrowLeft size={15} aria-hidden="true" /> Semua transaksi
        </Link>
        <PageHead
          eyebrow="Detail transaksi"
          title={detailSumber.loading ? 'Memuat transaksi' : tidakDitemukan ? 'Transaksi tidak ditemukan' : 'Gagal memuat transaksi'}
          desc={
            detailSumber.loading
              ? 'Mengambil rincian pesanan dari server.'
              : tidakDitemukan
                ? 'Pesanan mungkin sudah tidak tersedia atau tautan yang dibuka tidak valid.'
                : 'Terjadi gangguan saat mengambil data pesanan dari server.'
          }
          action={
            !detailSumber.loading && !tidakDitemukan ? (
              <button type="button" className="btn btn-outline" onClick={detailSumber.reload}>
                <RefreshCw size={15} aria-hidden="true" /> Coba lagi
              </button>
            ) : (
              <Link to="/admin/transaksi" className="btn btn-ghost">
                <ArrowLeft size={15} aria-hidden="true" /> Semua transaksi
              </Link>
            )
          }
        />
        {detailSumber.loading ? (
          <div
            role="status"
            className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]"
          >
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat data transaksi…
          </div>
        ) : tidakDitemukan ? (
          <Empty
            title="Pesanan tidak ditemukan"
            desc={id ? `Tidak ada pesanan dengan ID ${id}.` : 'ID pesanan tidak valid.'}
            action={
              <Link to="/admin/transaksi" className="btn btn-primary">
                <ArrowLeft size={15} aria-hidden="true" /> Kembali ke daftar transaksi
              </Link>
            }
          />
        ) : (
          <div className="card p-5">
            <Alert message={detailSumber.error || 'Gagal memuat data transaksi.'} ok={false} />
            <button type="button" className="btn btn-outline" onClick={detailSumber.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        )}
      </>
    )
  }

  const data: OrderDetail = detail
  const payment = data.pembayaran
  const latest = deliveryTerakhir(data)
  const batas = data.batas_waktu ? sisaWaktu(data.batas_waktu, sekarang) : null
  const nama = namaPelangganDetail(data)
  const wa = data.customer?.nomor_wa ?? null
  const bisaSetujui = data.status === 'menunggu_admin'
  const bisaBatal =
    (data.status === 'draf' ||
      data.status === 'menunggu_admin' ||
      data.status === 'menunggu_bayar' ||
      data.status === 'cek_bayar' ||
      data.status === 'disiapkan') &&
    payment?.status !== 'lunas'
  const batalPerluCek = data.status === 'menunggu_bayar' || data.status === 'cek_bayar'
  const bisaLunas = bisaTandaiLunas(data)
  const bisaTolakBukti = data.status === 'cek_bayar' && payment !== null
  const bisaLinkBaru = data.status === 'menunggu_bayar' && payment !== null
  const bisaRefundOrder = bisaRefund(data)
  const bisaSiapkan = data.status === 'disiapkan'
  const bisaSerahkan =
    data.status === 'disiapkan' && data.pengambilan === 'ambil' && data.siap_pada !== null
  const bisaTerimaBukti = data.status === 'cek_bukti' && latest?.status === 'bukti_masuk'
  const bisaGagalKirim =
    data.status === 'cek_bukti' &&
    latest !== null &&
    (latest.status === 'bukti_masuk' || latest.status === 'gagal')
  const bisaPenggantian = data.status === 'selesai'
  const adaAksi =
    bisaSetujui ||
    bisaBatal ||
    bisaLunas ||
    bisaTolakBukti ||
    bisaLinkBaru ||
    bisaRefundOrder ||
    bisaSiapkan ||
    bisaSerahkan ||
    bisaTerimaBukti ||
    bisaGagalKirim ||
    bisaPenggantian

  const ubahSubtotal = ubahItems.reduce((total, item) => {
    const n = parseDesimal(item.jumlah)
    return total + (n !== null && n > 0 ? n : 0) * item.harga_satuan
  }, 0)
  const ubahOngkirAngka = Number(ubahOngkir)
  const ubahOngkirValid =
    ubahOngkir.trim() !== '' &&
    Number.isFinite(ubahOngkirAngka) &&
    Number.isInteger(ubahOngkirAngka) &&
    ubahOngkirAngka >= 0
  const ubahOngkirTampil = ubahPengambilan === 'ambil' ? 0 : ubahOngkirValid ? ubahOngkirAngka : 0
  const ubahTotal = ubahSubtotal + ubahOngkirTampil

  const lunasNominalAngka = Number(lunasNominal)
  const lunasNominalValid =
    lunasNominal.trim() !== '' &&
    Number.isFinite(lunasNominalAngka) &&
    Number.isInteger(lunasNominalAngka) &&
    lunasNominalAngka > 0
  const lunasBeda =
    payment !== null &&
    lunasNominalValid &&
    lunasNominalAngka !== payment.nominal
  const lunasValid =
    lunasNominalValid && lunasRef.trim() !== '' && (!lunasBeda || lunasCatatan.trim() !== '')

  const refundLunas = payment?.status === 'lunas'
  const refundNominalAngka = Number(refundNominal)
  const refundNominalValid =
    refundNominal.trim() !== '' &&
    Number.isFinite(refundNominalAngka) &&
    Number.isInteger(refundNominalAngka) &&
    refundNominalAngka > 0
  const refundValid = refundLunas
    ? refundKesalahan
    : refundNominalValid && refundRef.trim() !== ''

  const siapkanIso = keIsoLokal(siapkanJadwal)
  const siapkanSupirAngka = Number(siapkanSupirId)
  const siapkanSupirValid = Number.isInteger(siapkanSupirAngka) && siapkanSupirAngka > 0
  const siapkanAntar = data.pengambilan === 'antar'
  const siapkanValid =
    siapkanHitung && (!siapkanAntar || (siapkanSupirValid && siapkanIso !== null))

  const serahkanToko = data.metode_bayar === 'toko'
  const serahkanAngka = Number(serahkanUang)
  const serahkanValid =
    !serahkanToko ||
    (serahkanUang.trim() !== '' &&
      Number.isFinite(serahkanAngka) &&
      Number.isInteger(serahkanAngka) &&
      serahkanAngka >= data.total)
  const serahkanKembalian = serahkanToko && serahkanValid ? serahkanAngka - data.total : null

  const gagalLunas = payment?.status === 'lunas'
  const gagalBisaKirim =
    gagalAlasan.trim() !== '' &&
    (gagalAksi !== 'batal' || (!gagalLunas && gagalDicek))

  function muatUlang() {
    detailSumber.reload()
    void refreshRingkasan()
  }

  async function prosesAksi<T>(
    aksi: () => Promise<T>,
  ): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    try {
      const data = await jalankan(aksi)
      return { ok: true, data }
    } catch (e) {
      return { ok: false, error: pesanError(e) }
    }
  }

  async function prosesSetujui() {
    setNotice(null)
    const hasil = await prosesAksi(() => api.post<Order>(`/orders/${data.id}/setujui`))
    if (!hasil.ok) {
      setNotice({ teks: hasil.error, ok: false })
      return
    }
    setNotice({ teks: `Order #${data.id} disetujui.`, ok: true })
    muatUlang()
  }

  function bukaTolak() {
    setTolakOpen(true)
    setTolakAlasan('')
    setTolakError('')
  }

  function tutupTolak() {
    if (memproses) return
    setTolakOpen(false)
    setTolakError('')
  }

  async function simpanTolak(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const alasan = tolakAlasan.trim()
    if (!alasan) {
      setTolakError('Alasan penolakan wajib diisi.')
      return
    }
    setTolakError('')
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/tolak`, { alasan }))
    if (!hasil.ok) {
      setTolakError(hasil.error)
      return
    }
    setTolakOpen(false)
    setNotice({ teks: `Order #${data.id} ditolak dan dibatalkan.`, ok: true })
    muatUlang()
  }

  function bukaUbah() {
    setUbahOpen(true)
    setUbahItems(
      data.items.map((item) => ({
        product_id: item.product_id,
        nama: item.nama,
        merek: item.merek,
        satuan: item.satuan,
        jumlah: String(item.jumlah),
        harga_satuan: item.harga_satuan,
      })),
    )
    setUbahOngkir(String(data.ongkir))
    setUbahMetode(data.metode_bayar)
    setUbahPengambilan(data.pengambilan)
    setUbahAlamat(data.alamat ?? '')
    setUbahCatatan('')
    setUbahError('')
  }

  function tutupUbah() {
    if (memproses) return
    setUbahOpen(false)
    setUbahError('')
  }

  async function simpanUbah(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    setUbahError('')
    const items: { product_id: number; jumlah: number }[] = []
    for (const item of ubahItems) {
      const n = parseDesimal(item.jumlah)
      if (n === null || n <= 0) {
        setUbahError(`Jumlah ${item.nama} harus lebih dari 0.`)
        return
      }
      if (Math.abs(n - bulat3(n)) > 1e-9) {
        setUbahError(`Jumlah ${item.nama} maksimal 3 angka desimal.`)
        return
      }
      items.push({ product_id: item.product_id, jumlah: bulat3(n) })
    }
    if (items.length === 0) {
      setUbahError('Order harus memiliki minimal satu barang.')
      return
    }
    if (!ubahOngkirValid) {
      setUbahError('Ongkir harus bilangan bulat minimal 0.')
      return
    }
    if (ubahMetode === 'toko' && ubahPengambilan !== 'ambil') {
      setUbahError('Bayar di toko hanya untuk pengambilan ambil sendiri.')
      return
    }
    const alamat = ubahAlamat.trim()
    if (ubahPengambilan === 'antar' && !alamat) {
      setUbahError('Alamat wajib diisi untuk pesanan yang diantar.')
      return
    }
    const catatan = ubahCatatan.trim()
    const body: {
      items: { product_id: number; jumlah: number }[]
      ongkir: number
      metode_bayar: MetodeBayar
      pengambilan: Pengambilan
      alamat?: string
      catatan?: string
    } = {
      items,
      ongkir: ubahOngkirAngka,
      metode_bayar: ubahMetode,
      pengambilan: ubahPengambilan,
    }
    if (ubahPengambilan === 'antar') body.alamat = alamat
    if (catatan) body.catatan = catatan
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/ubah`, body))
    if (!hasil.ok) {
      setUbahError(hasil.error)
      return
    }
    setUbahOpen(false)
    setNotice({
      teks: `Order #${data.id} diubah dan dikembalikan ke draf. Pelanggan perlu mengonfirmasi ulang.`,
      ok: true,
    })
    muatUlang()
  }

  function bukaBatal() {
    setBatalOpen(true)
    setBatalAlasan('')
    setBatalCek(false)
    setBatalError('')
  }

  function tutupBatal() {
    if (memproses) return
    setBatalOpen(false)
    setBatalError('')
  }

  async function simpanBatal(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const alasan = batalAlasan.trim()
    if (!alasan) {
      setBatalError('Alasan pembatalan wajib diisi.')
      return
    }
    if (batalPerluCek && !batalCek) {
      setBatalError('Centang konfirmasi sudah mengecek mutasi rekening.')
      return
    }
    setBatalError('')
    const hasil = await prosesAksi(() =>
      api.post(`/orders/${data.id}/batal`, {
        alasan,
        sudah_cek_mutasi: batalPerluCek ? batalCek : false,
      }),
    )
    if (!hasil.ok) {
      setBatalError(hasil.error)
      return
    }
    setBatalOpen(false)
    setNotice({ teks: `Order #${data.id} dibatalkan.`, ok: true })
    muatUlang()
  }

  function bukaLunas() {
    setLunasOpen(true)
    setLunasNominal(String(payment?.nominal ?? ''))
    setLunasRef(payment?.ref_mutasi ?? '')
    setLunasCatatan('')
    setLunasError('')
  }

  function tutupLunas() {
    if (memproses) return
    setLunasOpen(false)
    setLunasError('')
  }

  async function simpanLunas(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!payment) return
    if (!lunasNominalValid) {
      setLunasError('Nominal masuk harus bilangan bulat lebih dari 0.')
      return
    }
    const ref = lunasRef.trim()
    if (!ref) {
      setLunasError('Referensi mutasi wajib diisi.')
      return
    }
    const beda = lunasNominalAngka !== payment.nominal
    const catatan = lunasCatatan.trim()
    if (beda && !catatan) {
      setLunasError('Nominal berbeda dari tagihan. Isi catatan alasan menerima selisih.')
      return
    }
    setLunasError('')
    const body: { nominal_masuk: number; ref_mutasi: string; terima_selisih: boolean; catatan?: string } = {
      nominal_masuk: lunasNominalAngka,
      ref_mutasi: ref,
      terima_selisih: beda,
    }
    if (catatan) body.catatan = catatan
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/pembayaran/lunas`, body))
    if (!hasil.ok) {
      setLunasError(hasil.error)
      return
    }
    setLunasOpen(false)
    setNotice({
      teks:
        data.status === 'batal'
          ? `Pembayaran order #${data.id} dicatat lunas dan order diaktifkan kembali.`
          : `Pembayaran order #${data.id} ditandai lunas.`,
      ok: true,
    })
    muatUlang()
  }

  function bukaTolakBukti() {
    setTolakBayarOpen(true)
    setTolakBayarAlasan('')
    setTolakBayarError('')
  }

  function tutupTolakBukti() {
    if (memproses) return
    setTolakBayarOpen(false)
    setTolakBayarError('')
  }

  async function simpanTolakBukti(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const alasan = tolakBayarAlasan.trim()
    if (!alasan) {
      setTolakBayarError('Alasan penolakan bukti wajib diisi.')
      return
    }
    setTolakBayarError('')
    const hasil = await prosesAksi(() =>
      api.post(`/orders/${data.id}/pembayaran/tolak`, { alasan }),
    )
    if (!hasil.ok) {
      setTolakBayarError(hasil.error)
      return
    }
    setTolakBayarOpen(false)
    setNotice({ teks: `Bukti pembayaran order #${data.id} ditolak.`, ok: true })
    muatUlang()
  }

  function bukaLink() {
    setLinkOpen(true)
    setLinkError('')
  }

  function tutupLink() {
    if (memproses) return
    setLinkOpen(false)
    setLinkError('')
  }

  async function kirimLink() {
    setLinkError('')
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/pembayaran/link`))
    if (!hasil.ok) {
      setLinkError(hasil.error)
      return
    }
    setLinkOpen(false)
    setNotice({ teks: `Link pembayaran baru untuk order #${data.id} dikirim ke pelanggan.`, ok: true })
    muatUlang()
  }

  function bukaRefund() {
    setRefundOpen(true)
    setRefundAlasan('')
    setRefundKesalahan(false)
    setRefundNominal('')
    setRefundRef('')
    setRefundError('')
  }

  function tutupRefund() {
    if (memproses) return
    setRefundOpen(false)
    setRefundError('')
  }

  async function simpanRefund(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!payment) return
    const alasan = refundAlasan.trim()
    if (!alasan) {
      setRefundError('Alasan refund wajib diisi.')
      return
    }
    if (refundLunas) {
      if (!refundKesalahan) {
        setRefundError('Refund setelah lunas hanya untuk kesalahan toko. Centang konfirmasi.')
        return
      }
    } else {
      if (!refundNominalValid) {
        setRefundError('Nominal masuk harus bilangan bulat lebih dari 0.')
        return
      }
      if (!refundRef.trim()) {
        setRefundError('Referensi mutasi wajib diisi.')
        return
      }
    }
    setRefundError('')
    const body: {
      alasan: string
      kesalahan_toko: boolean
      nominal_masuk?: number
      ref_mutasi?: string
    } = {
      alasan,
      kesalahan_toko: refundLunas ? true : false,
    }
    if (!refundLunas) {
      body.nominal_masuk = refundNominalAngka
      body.ref_mutasi = refundRef.trim()
    }
    const hasil = await prosesAksi(() =>
      api.post(`/orders/${data.id}/pembayaran/refund`, body),
    )
    if (!hasil.ok) {
      setRefundError(hasil.error)
      return
    }
    setRefundOpen(false)
    setNotice({ teks: `Refund order #${data.id} dicatat.`, ok: true })
    muatUlang()
  }

  function bukaSiapkan() {
    const terakhir = deliveryTerakhir(data)
    setSiapkanOpen(true)
    setSiapkanSupirId(terakhir ? String(terakhir.supir_id) : '')
    setSiapkanJadwal(datetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)))
    setSiapkanHitung(false)
    setSiapkanError('')
  }

  function tutupSiapkan() {
    if (memproses) return
    setSiapkanOpen(false)
    setSiapkanError('')
  }

  async function simpanSiapkan(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!siapkanHitung) {
      setSiapkanError('Centang konfirmasi hitung fisik sesuai sebelum melanjutkan.')
      return
    }
    let body: { hitung_fisik_sesuai: boolean; supir_id?: number; jadwal?: string }
    if (siapkanAntar) {
      if (!siapkanSupirValid) {
        setSiapkanError('Pilih supir untuk order yang diantar.')
        return
      }
      if (!siapkanIso) {
        setSiapkanError('Jadwal kirim wajib diisi dengan waktu yang valid.')
        return
      }
      body = { hitung_fisik_sesuai: true, supir_id: siapkanSupirAngka, jadwal: siapkanIso }
    } else {
      body = { hitung_fisik_sesuai: true }
    }
    setSiapkanError('')
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/siapkan`, body))
    if (!hasil.ok) {
      setSiapkanError(hasil.error)
      return
    }
    setSiapkanOpen(false)
    setNotice({
      teks: siapkanAntar
        ? `Order #${data.id} siap dan tugas supir dijadwalkan.`
        : `Order #${data.id} ditandai siap diambil di toko.`,
      ok: true,
    })
    muatUlang()
  }

  function bukaSerahkan() {
    setSerahkanOpen(true)
    setSerahkanUang('')
    setSerahkanError('')
  }

  function tutupSerahkan() {
    if (memproses) return
    setSerahkanOpen(false)
    setSerahkanError('')
  }

  async function simpanSerahkan(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (serahkanToko && !serahkanValid) {
      setSerahkanError(`Uang diterima harus bilangan bulat minimal ${rupiah(data.total)}.`)
      return
    }
    setSerahkanError('')
    const body = serahkanToko ? { uang_diterima: serahkanAngka } : {}
    const hasil = await prosesAksi(() => api.post<HasilSerah>(`/orders/${data.id}/serahkan`, body))
    if (!hasil.ok) {
      setSerahkanError(hasil.error)
      return
    }
    setSerahkanOpen(false)
    setNotice({
      teks: serahkanToko
        ? `Order #${data.id} diserahkan. Kembalian ${rupiah(hasil.data.kembalian)}.`
        : `Order #${data.id} diserahkan dan selesai.`,
      ok: true,
    })
    muatUlang()
  }

  function bukaGagal() {
    setGagalOpen(true)
    setGagalAksi('kirim_ulang')
    setGagalAlasan('')
    setGagalDicek(false)
    setGagalError('')
  }

  function tutupGagal() {
    if (memproses) return
    setGagalOpen(false)
    setGagalError('')
  }

  async function simpanGagal(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const alasan = gagalAlasan.trim()
    if (!alasan) {
      setGagalError('Alasan wajib diisi.')
      return
    }
    if (gagalAksi === 'batal') {
      if (gagalLunas) {
        setGagalError('Order sudah lunas. Pilih kirim ulang.')
        return
      }
      if (!gagalDicek) {
        setGagalError('Centang konfirmasi barang sudah dicek sebelum membatalkan.')
        return
      }
    }
    setGagalError('')
    const hasil = await prosesAksi(() =>
      api.post(`/orders/${data.id}/bukti/gagal`, {
        aksi: gagalAksi,
        alasan,
        barang_sudah_dicek: gagalAksi === 'batal' ? true : false,
      }),
    )
    if (!hasil.ok) {
      setGagalError(hasil.error)
      return
    }
    setGagalOpen(false)
    setNotice({
      teks:
        gagalAksi === 'batal'
          ? `Pengiriman gagal diputuskan batal. Order #${data.id} dibatalkan.`
          : `Pengiriman akan dijadwalkan ulang. Order #${data.id} kembali ke disiapkan.`,
      ok: true,
    })
    muatUlang()
  }

  async function prosesTerimaBukti() {
    setNotice(null)
    const hasil = await prosesAksi(() => api.post(`/orders/${data.id}/bukti/terima`))
    if (!hasil.ok) {
      setNotice({ teks: hasil.error, ok: false })
      return
    }
    setNotice({ teks: `Bukti terima order #${data.id} diterima. Order selesai.`, ok: true })
    muatUlang()
  }

  function bukaNota() {
    setNotaOpen(true)
    setNotaText('')
    setNotaError('')
    setNotaTersalin(false)
    setNotaLoading(true)
    void api
      .get<Nota>(`/orders/${data.id}/nota`)
      .then((hasil) => setNotaText(hasil.nota))
      .catch((e: unknown) => setNotaError(pesanError(e)))
      .finally(() => setNotaLoading(false))
  }

  function tutupNota() {
    setNotaOpen(false)
    setNotaError('')
    setNotaTersalin(false)
  }

  async function salinNota() {
    if (!notaText) return
    await salin(notaText)
    setNotaTersalin(true)
  }

  return (
    <>
      <Link to="/admin/transaksi" className="btn btn-ghost btn-sm mb-3 -ml-2">
        <ArrowLeft size={15} aria-hidden="true" /> Semua transaksi
      </Link>
      <PageHead
        eyebrow={`Order #${data.id} · ${data.sumber === 'kasir' ? 'Kasir' : 'WhatsApp'}`}
        title={nama}
        desc={`Dibuat ${tanggalJam(data.created_at)} · ${data.items.length} jenis barang · ${PENGAMBILAN[data.pengambilan]}`}
        action={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={muatUlang}
              disabled={detailSumber.loading || memproses}
            >
              {detailSumber.loading ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              Muat ulang
            </button>
            <button type="button" className="btn btn-outline" onClick={bukaNota}>
              <FileText size={15} aria-hidden="true" /> Ambil nota
            </button>
            <OrderStatusBadge order={data} />
            <PaymentBadge payment={payment} />
          </>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {detailSumber.error ? <Alert message={detailSumber.error} ok={false} /> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Total order"
          value={rupiah(data.total)}
          sub={`Barang ${rupiah(subtotal(data.items))} + ongkir ${rupiah(data.ongkir)}`}
          tone="lime"
        />
        <Stat
          label="Tagihan pembayaran"
          value={payment ? rupiah(payment.nominal) : '-'}
          sub={payment ? PAYMENT_STATUS[payment.status].label : 'Belum ada tagihan transfer'}
          tone="sky"
        />
        <Stat
          label="Status pesanan"
          value={<OrderStatusBadge order={data} />}
          sub={`${METODE[data.metode_bayar]} · ${PENGAMBILAN[data.pengambilan]}`}
          tone="violet"
        />
        <Stat
          label="Batas waktu"
          value={data.batas_waktu ? (batas && batas.detik <= 0 ? 'Kedaluwarsa' : batas?.teks ?? '-') : '-'}
          sub={data.batas_waktu ? tanggalJam(data.batas_waktu) : 'Tidak ada batas waktu'}
          tone={batas && batas.detik <= 0 ? 'coral' : 'amber'}
        />
      </div>

      <div className="mt-5">
        <OrderProgress order={data} pengiriman={data.pengiriman} pembayaran={payment} />
      </div>

      <section className="card mt-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">Tindakan admin</div>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Aksi yang tersedia mengikuti status pesanan saat ini.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {bisaSetujui ? (
              <button type="button" className="btn btn-primary" onClick={prosesSetujui} disabled={memproses}>
                {memproses ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Check size={16} aria-hidden="true" />
                )}
                Setujui
              </button>
            ) : null}
            {bisaSetujui ? (
              <button type="button" className="btn btn-outline" onClick={bukaUbah} disabled={memproses}>
                <Pencil size={15} aria-hidden="true" /> Ubah
              </button>
            ) : null}
            {bisaSetujui ? (
              <button type="button" className="btn btn-danger" onClick={bukaTolak} disabled={memproses}>
                <X size={16} aria-hidden="true" /> Tolak
              </button>
            ) : null}
            {bisaBatal ? (
              <button type="button" className="btn btn-danger" onClick={bukaBatal} disabled={memproses}>
                <Ban size={15} aria-hidden="true" /> Batalkan
              </button>
            ) : null}
            {bisaLunas ? (
              <button type="button" className="btn btn-primary" onClick={bukaLunas} disabled={memproses}>
                <Banknote size={16} aria-hidden="true" /> Tandai lunas
              </button>
            ) : null}
            {bisaTolakBukti ? (
              <button type="button" className="btn btn-danger" onClick={bukaTolakBukti} disabled={memproses}>
                <X size={16} aria-hidden="true" /> Tolak bukti
              </button>
            ) : null}
            {bisaLinkBaru ? (
              <button type="button" className="btn btn-outline" onClick={bukaLink} disabled={memproses}>
                <Link2 size={15} aria-hidden="true" /> Kirim link baru
              </button>
            ) : null}
            {bisaSiapkan ? (
              <button type="button" className="btn btn-primary" onClick={bukaSiapkan} disabled={memproses}>
                <PackageCheck size={16} aria-hidden="true" /> Siapkan
              </button>
            ) : null}
            {bisaSerahkan ? (
              <button type="button" className="btn btn-primary" onClick={bukaSerahkan} disabled={memproses}>
                <Check size={16} aria-hidden="true" /> Serahkan
              </button>
            ) : null}
            {bisaTerimaBukti ? (
              <button type="button" className="btn btn-primary" onClick={prosesTerimaBukti} disabled={memproses}>
                {memproses ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Check size={16} aria-hidden="true" />
                )}
                Terima bukti
              </button>
            ) : null}
            {bisaGagalKirim ? (
              <button type="button" className="btn btn-danger" onClick={bukaGagal} disabled={memproses}>
                <X size={16} aria-hidden="true" /> Putuskan gagal
              </button>
            ) : null}
            {bisaRefundOrder ? (
              <button type="button" className="btn btn-outline" onClick={bukaRefund} disabled={memproses}>
                <RotateCcw size={15} aria-hidden="true" /> Proses refund
              </button>
            ) : null}
            {bisaPenggantian ? (
              <Link to={`/admin/penggantian?order_id=${data.id}`} className="btn btn-outline">
                <PackageOpen size={15} aria-hidden="true" /> Buat penggantian
              </Link>
            ) : null}
          </div>
        </div>
        {data.status === 'disiapkan' && data.pengambilan === 'ambil' && data.siap_pada === null ? (
          <p className="mt-3 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-xs text-[var(--color-amber)]">
            Lakukan aksi Siapkan dan konfirmasi hitung fisik sebelum menyerahkan barang kepada pelanggan.
          </p>
        ) : null}
        {!adaAksi ? (
          <p className="mt-3 text-sm text-[var(--color-mute)]">
            Tidak ada tindakan admin yang tersedia untuk status pesanan saat ini.
          </p>
        ) : null}
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display text-xl font-semibold">Rincian barang</h2>
              <Badge tone="neutral">{data.items.length} jenis</Badge>
            </div>
            <div className="mt-4">
              <ItemRows items={data.items} />
            </div>
            <div className="mt-4 ml-auto max-w-sm space-y-1.5 border-t border-[var(--color-line)] pt-3 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-mute)]">Subtotal barang</span>
                <span className="tnum">{rupiah(subtotal(data.items))}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--color-mute)]">Ongkir</span>
                <span className="tnum">{rupiah(data.ongkir)}</span>
              </div>
              {data.kode_unik !== null ? (
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--color-mute)]">Kode unik</span>
                  <span className="tnum">{qtyFmt(data.kode_unik)}</span>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 border-t border-[var(--color-line)] pt-2 text-base font-semibold">
                <span>Total order</span>
                <span className="tnum">{rupiah(data.total)}</span>
              </div>
            </div>
          </section>

          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display text-xl font-semibold">Pembayaran</h2>
              <PaymentBadge payment={payment} />
            </div>
            {payment ? (
              <>
                <dl className="mt-4 grid gap-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Bidang label="Nominal tagihan">{rupiah(payment.nominal)}</Bidang>
                  <Bidang label="Nominal masuk">
                    {payment.nominal_masuk !== null ? rupiah(payment.nominal_masuk) : '-'}
                  </Bidang>
                  <Bidang label="Status">
                    <PaymentBadge payment={payment} />
                  </Bidang>
                  <Bidang label="Referensi mutasi">{payment.ref_mutasi || '-'}</Bidang>
                  <Bidang label="Link kedaluwarsa">
                    {payment.link_kedaluwarsa ? tanggalJam(payment.link_kedaluwarsa) : '-'}
                  </Bidang>
                  <Bidang label="Percobaan link">{payment.link_percobaan}</Bidang>
                  <Bidang label="Diverifikasi oleh">
                    {payment.diverifikasi_oleh !== null ? `Pengguna #${payment.diverifikasi_oleh}` : '-'}
                  </Bidang>
                  <Bidang label="Lunas pada">
                    {payment.lunas_pada ? tanggalJam(payment.lunas_pada) : '-'}
                  </Bidang>
                  <Bidang label="Refund pada">
                    {payment.refund_pada ? tanggalJam(payment.refund_pada) : '-'}
                  </Bidang>
                </dl>
                <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_280px]">
                  <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4">
                    <div className="text-xs text-[var(--color-mute)]">Catatan pembayaran</div>
                    <div className="mt-1 text-sm break-words">{payment.catatan || '-'}</div>
                  </div>
                  <div>
                    {payment.bukti_path ? (
                      <FileImage
                        path={payment.bukti_path}
                        alt={`Bukti pembayaran order #${data.id}`}
                        className="h-48 w-full rounded-xl border border-[var(--color-line)] object-cover"
                      />
                    ) : (
                      <div className="grid h-40 place-items-center rounded-xl border border-dashed border-[var(--color-line2)] px-3 text-center text-xs text-[var(--color-mute)]">
                        Belum ada bukti pembayaran.
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-[var(--color-mute)]">
                Order ini belum memiliki tagihan pembayaran transfer.
              </p>
            )}
          </section>

          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display text-xl font-semibold">Pengiriman</h2>
              <Badge tone="neutral">{data.pengiriman.length} catatan</Badge>
            </div>
            {data.pengiriman.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--color-mute)]">Belum ada catatan pengiriman.</p>
            ) : (
              <div className="mt-4 space-y-4">
                {data.pengiriman.map((delivery) => {
                  const supirNama = petaSupir.get(delivery.supir_id)
                  const eta = formatEta(delivery)
                  return (
                    <article
                      key={delivery.id}
                      className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">Pengiriman #{delivery.id}</span>
                          <DeliveryBadge delivery={delivery} />
                          {delivery.replacement_id ? (
                            <Badge tone="violet">Pengganti #{delivery.replacement_id}</Badge>
                          ) : null}
                        </div>
                        <span className="text-xs text-[var(--color-mute)]">
                          Jadwal {tanggalJam(delivery.jadwal)}
                        </span>
                      </div>
                      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <Bidang label="Supir">
                          {supirNama ? `${supirNama} · ID ${delivery.supir_id}` : `ID ${delivery.supir_id}`}
                        </Bidang>
                        <Bidang label="ETA">{eta ?? '-'}</Bidang>
                        <Bidang label="Status">
                          <DeliveryBadge delivery={delivery} />
                        </Bidang>
                        {delivery.tiba_dari ? (
                          <Bidang label="Perkiraan tiba dari">{tanggalJam(delivery.tiba_dari)}</Bidang>
                        ) : null}
                        {delivery.tiba_sampai ? (
                          <Bidang label="Perkiraan tiba sampai">{tanggalJam(delivery.tiba_sampai)}</Bidang>
                        ) : null}
                      </dl>
                      {delivery.catatan_gagal ? (
                        <div className="mt-4">
                          <Alert message={`Catatan gagal kirim: ${delivery.catatan_gagal}`} ok={false} />
                        </div>
                      ) : null}
                      <div className="mt-4">
                        {delivery.foto_path ? (
                          <FileImage
                            path={delivery.foto_path}
                            alt={`Bukti kirim pengiriman #${delivery.id}`}
                            className="h-56 w-full rounded-xl border border-[var(--color-line)] object-cover"
                          />
                        ) : (
                          <div className="grid h-32 place-items-center rounded-xl border border-dashed border-[var(--color-line2)] px-3 text-center text-xs text-[var(--color-mute)]">
                            Tidak ada foto pengiriman.
                          </div>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display flex items-center gap-2 text-xl font-semibold">
                <History size={18} aria-hidden="true" /> Riwayat
              </h2>
              <Badge tone="neutral">{data.riwayat.length} catatan</Badge>
            </div>
            {data.riwayat.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--color-mute)]">Belum ada riwayat perubahan.</p>
            ) : (
              <ol className="mt-4 space-y-5">
                {data.riwayat.map((item, index) => (
                  <li
                    key={`${item.created_at}-${item.aksi}-${index}`}
                    className="relative border-l border-[var(--color-line2)] pl-4"
                  >
                    <span className="absolute top-1.5 -left-[5px] size-2.5 rounded-full bg-[var(--color-lime)]" />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="font-medium text-[var(--color-ink)]">{formatAksi(item.aksi)}</div>
                      <div className="text-xs text-[var(--color-mute)]">
                        {tanggalJam(item.created_at)} · {formatAktor(item.aktor)}
                      </div>
                    </div>
                    <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                      <AuditPanel label="Sebelum" value={item.sebelum} />
                      <AuditPanel label="Sesudah" value={item.sesudah} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-5">
          <section className="card p-5">
            <div className="eyebrow">Pelanggan</div>
            <div className="mt-3 flex items-start gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-[var(--color-line2)] bg-[var(--color-panel2)] text-sm font-semibold">
                {data.customer?.nama ? inisial(data.customer.nama) : <UserIcon size={18} aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                <div className="display text-lg font-semibold">{nama}</div>
                <div className="mt-1 text-xs text-[var(--color-mute)]">
                  {data.customer?.id ? `Pelanggan #${data.customer.id}` : 'Tanpa data pelanggan'}
                </div>
              </div>
            </div>
            <dl className="mt-4 grid gap-3">
              <Bidang label="WhatsApp">
                {wa ? (
                  <a
                    href={waLink(wa)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[var(--color-sky)] hover:underline"
                  >
                    <MessageCircle size={14} aria-hidden="true" /> {waTampil(wa)}
                  </a>
                ) : (
                  '-'
                )}
              </Bidang>
              <Bidang label="Alamat pesanan">
                <span className="inline-flex items-start gap-1.5">
                  <MapPin size={14} className="mt-0.5 shrink-0 text-[var(--color-mute)]" aria-hidden="true" />
                  <span>{data.alamat || '-'}</span>
                </span>
              </Bidang>
              <Bidang label="Sumber">
                <Badge tone={data.sumber === 'kasir' ? 'lime' : 'sky'}>
                  {data.sumber === 'kasir' ? 'Kasir' : 'WhatsApp'}
                </Badge>
              </Bidang>
            </dl>
          </section>

          <section className="card p-5">
            <div className="eyebrow">Waktu & status</div>
            <dl className="mt-4 grid gap-3">
              <Bidang label="Status pesanan">
                <OrderStatusBadge order={data} />
              </Bidang>
              <Bidang label="Metode bayar">{METODE[data.metode_bayar]}</Bidang>
              <Bidang label="Pengambilan">{PENGAMBILAN[data.pengambilan]}</Bidang>
              <Bidang label="Dibuat">{tanggalJam(data.created_at)}</Bidang>
              <Bidang label="Disetujui">
                {data.disetujui_pada ? tanggalJam(data.disetujui_pada) : '-'}
              </Bidang>
              <Bidang label="Siap">
                {data.siap_pada ? tanggalJam(data.siap_pada) : '-'}
              </Bidang>
              <Bidang label="Selesai">
                {data.selesai_pada ? tanggalJam(data.selesai_pada) : '-'}
              </Bidang>
              <Bidang label="Batas waktu">
                {data.batas_waktu ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Clock size={14} aria-hidden="true" />
                    <span>{tanggalJam(data.batas_waktu)}</span>
                    <span className={batas && batas.detik <= 0 ? 'text-[var(--color-coral)]' : 'text-[var(--color-amber)]'}>
                      {batas && batas.detik <= 0 ? 'kedaluwarsa' : batas?.teks}
                    </span>
                  </span>
                ) : (
                  '-'
                )}
              </Bidang>
              {data.alasan_batal ? <Bidang label="Alasan batal">{data.alasan_batal}</Bidang> : null}
            </dl>
          </section>

          {data.bon !== null || data.metode_bayar === 'bon' ? (
            <section className="card p-5">
              <div className="eyebrow">Ringkasan bon</div>
              {data.bon ? (
                <dl className="mt-4 grid gap-3">
                  <Bidang label="Limit bon">{rupiah(data.bon.limit_bon)}</Bidang>
                  <Bidang label="Tunggakan">{rupiah(data.bon.tunggakan)}</Bidang>
                  <Bidang label="Lewat jatuh tempo">{rupiah(data.bon.lewat_jatuh_tempo)}</Bidang>
                </dl>
              ) : (
                <p className="mt-3 text-sm text-[var(--color-mute)]">
                  Ringkasan bon pelanggan belum tersedia.
                </p>
              )}
            </section>
          ) : null}

          <section className="card p-5">
            <div className="eyebrow">Informasi</div>
            <dl className="mt-4 grid gap-3">
              <Bidang label="ID order">
                <span className="tnum">#{data.id}</span>
              </Bidang>
              <Bidang label="Kode unik">
                <span className="tnum">{data.kode_unik !== null ? qtyFmt(data.kode_unik) : '-'}</span>
              </Bidang>
              <Bidang label="Perlu cek mutasi">
                {data.perlu_cek_mutasi ? (
                  <Badge tone="amber">
                    <AlertTriangle size={11} aria-hidden="true" /> Ya
                  </Badge>
                ) : (
                  'Tidak'
                )}
              </Bidang>
            </dl>
          </section>
        </aside>
      </div>

      <Modal
        open={tolakOpen}
        onClose={tutupTolak}
        title="Tolak pesanan"
        desc={`Order #${data.id} · ${nama}`}
      >
        <form onSubmit={simpanTolak}>
          {tolakError ? <Alert message={tolakError} ok={false} /> : null}
          <label className="label" htmlFor="detail-tolak-alasan">
            Alasan penolakan
          </label>
          <textarea
            id="detail-tolak-alasan"
            className="input min-h-24"
            value={tolakAlasan}
            onChange={(e) => setTolakAlasan(e.target.value)}
            placeholder="Contoh: stok habis, alamat di luar jangkauan, atau pelanggan meminta batal."
            required
          />
          <p className="mt-2 text-xs text-[var(--color-mute)]">
            Pesanan dibatalkan dan alasan dikirim ke pelanggan melalui WhatsApp.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupTolak} disabled={memproses}>
              Kembali
            </button>
            <button type="submit" className="btn btn-danger" disabled={memproses || !tolakAlasan.trim()}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Tolak pesanan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={ubahOpen}
        onClose={tutupUbah}
        title="Ubah pesanan"
        desc={`Order #${data.id} · ${nama}`}
        wide
      >
        <form onSubmit={simpanUbah}>
          {ubahError ? <Alert message={ubahError} ok={false} /> : null}
          <div className="space-y-3">
            {ubahItems.map((item, index) => (
              <div key={item.product_id} className="rounded-xl border border-[var(--color-line)] p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium">{item.nama}</div>
                    <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                      #{item.product_id} · {item.merek} · {rupiah(item.harga_satuan)} / {item.satuan}
                    </div>
                  </div>
                  <div className="tnum text-sm font-medium">
                    {rupiah((parseDesimal(item.jumlah) ?? 0) * item.harga_satuan)}
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <label className="label mb-0" htmlFor={`detail-ubah-qty-${item.product_id}`}>
                    Qty ({item.satuan})
                  </label>
                  <input
                    id={`detail-ubah-qty-${item.product_id}`}
                    type="number"
                    min="0.001"
                    step="any"
                    className="input max-w-36"
                    value={item.jumlah}
                    onChange={(e) =>
                      setUbahItems((rows) =>
                        rows.map((row, i) => (i === index ? { ...row, jumlah: e.target.value } : row)),
                      )
                    }
                    required
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="detail-ubah-metode">
                Metode bayar
              </label>
              <select
                id="detail-ubah-metode"
                className="input"
                value={ubahMetode}
                onChange={(e) => setUbahMetode(e.target.value as MetodeBayar)}
              >
                <option value="transfer">{METODE.transfer}</option>
                <option value="bon">{METODE.bon}</option>
                <option value="toko">{METODE.toko}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="detail-ubah-pengambilan">
                Pengambilan
              </label>
              <select
                id="detail-ubah-pengambilan"
                className="input"
                value={ubahPengambilan}
                onChange={(e) => setUbahPengambilan(e.target.value as Pengambilan)}
              >
                <option value="antar">{PENGAMBILAN.antar}</option>
                <option value="ambil">{PENGAMBILAN.ambil}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="detail-ubah-ongkir">
                Ongkir
              </label>
              <input
                id="detail-ubah-ongkir"
                type="number"
                min={0}
                step={1}
                className="input"
                value={ubahOngkir}
                onChange={(e) => setUbahOngkir(e.target.value)}
                required
              />
              {ubahPengambilan === 'ambil' ? (
                <p className="mt-1 text-xs text-[var(--color-mute)]">
                  Ongkir diabaikan dan disimpan 0 untuk ambil sendiri.
                </p>
              ) : null}
            </div>
            <div>
              <label className="label" htmlFor="detail-ubah-alamat">
                Alamat
              </label>
              <input
                id="detail-ubah-alamat"
                className="input"
                value={ubahAlamat}
                onChange={(e) => setUbahAlamat(e.target.value)}
                placeholder={ubahPengambilan === 'antar' ? 'Wajib untuk pengantaran' : 'Tidak diperlukan'}
                disabled={ubahPengambilan === 'ambil'}
                required={ubahPengambilan === 'antar'}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="detail-ubah-catatan">
                Catatan untuk pelanggan
              </label>
              <textarea
                id="detail-ubah-catatan"
                className="input min-h-20"
                value={ubahCatatan}
                onChange={(e) => setUbahCatatan(e.target.value)}
                placeholder="Opsional, dikirim bersama pemberitahuan perubahan"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-[var(--color-line)] pt-4">
            <div>
              <div className="text-sm text-[var(--color-mute)]">Total setelah perubahan</div>
              <div className="text-xs text-[var(--color-mute)]">
                Barang {rupiah(ubahSubtotal)} · ongkir {rupiah(ubahOngkirTampil)}
              </div>
            </div>
            <span className="tnum text-xl font-semibold">{rupiah(ubahTotal)}</span>
          </div>
          <p className="mt-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-xs leading-relaxed text-[var(--color-sky)]">
            Order dikembalikan ke draf setelah diubah. Pelanggan harus mengonfirmasi ulang sebelum pesanan kembali masuk antrean persetujuan.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupUbah} disabled={memproses}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={memproses || ubahItems.length === 0}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Simpan perubahan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={batalOpen}
        onClose={tutupBatal}
        title="Batalkan order"
        desc={`Order #${data.id} · ${nama}`}
      >
        <form onSubmit={simpanBatal}>
          {batalError ? <Alert message={batalError} ok={false} /> : null}
          {data.status === 'disiapkan' ? (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>Stok yang ditahan akan dilepas. Pastikan barang belum diserahkan.</span>
            </div>
          ) : null}
          {batalPerluCek ? (
            <label className="mb-4 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={batalCek}
                onChange={(e) => setBatalCek(e.target.checked)}
              />
              <span>Saya sudah mengecek mutasi rekening dan memastikan dana belum masuk.</span>
            </label>
          ) : null}
          <label className="label" htmlFor="detail-batal-alasan">
            Alasan pembatalan
          </label>
          <textarea
            id="detail-batal-alasan"
            className="input min-h-24"
            value={batalAlasan}
            onChange={(e) => setBatalAlasan(e.target.value)}
            placeholder="Contoh: permintaan pelanggan atau stok tidak tersedia."
            required
          />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupBatal} disabled={memproses}>
              Kembali
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={memproses || !batalAlasan.trim() || (batalPerluCek && !batalCek)}
            >
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Batalkan order
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={lunasOpen}
        onClose={tutupLunas}
        title="Tandai pembayaran lunas"
        desc={`Order #${data.id} · ${nama}`}
      >
        {payment ? (
          <form onSubmit={simpanLunas}>
            {lunasError ? <Alert message={lunasError} ok={false} /> : null}
            <div className="mb-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs text-[var(--color-mute)]">Tagihan</div>
                <div className="tnum mt-1 text-lg font-semibold">{rupiah(payment.nominal)}</div>
              </div>
              <div>
                <div className="text-xs text-[var(--color-mute)]">Status order</div>
                <div className="mt-1">
                  <OrderStatusBadge order={data} />
                </div>
              </div>
            </div>
            <label className="label" htmlFor="detail-lunas-nominal">
              Nominal uang masuk
            </label>
            <input
              id="detail-lunas-nominal"
              type="number"
              min={1}
              step={1}
              className="input"
              value={lunasNominal}
              onChange={(e) => setLunasNominal(e.target.value)}
              required
            />
            <label className="label mt-3" htmlFor="detail-lunas-ref">
              Referensi mutasi
            </label>
            <input
              id="detail-lunas-ref"
              className="input"
              value={lunasRef}
              onChange={(e) => setLunasRef(e.target.value)}
              placeholder="Nomor referensi di mutasi rekening"
              required
            />
            {lunasBeda ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Nominal berbeda {rupiah(Math.abs(lunasNominalAngka - payment.nominal))} dari tagihan.
                  Selisih akan diterima otomatis; catatan wajib diisi.
                </span>
              </div>
            ) : null}
            <label className="label mt-3" htmlFor="detail-lunas-catatan">
              Catatan {lunasBeda ? '(wajib)' : '(opsional)'}
            </label>
            <textarea
              id="detail-lunas-catatan"
              className="input min-h-20"
              value={lunasCatatan}
              onChange={(e) => setLunasCatatan(e.target.value)}
              placeholder={
                lunasBeda
                  ? 'Jelaskan alasan menerima selisih nominal.'
                  : 'Catatan tambahan untuk pencatatan.'
              }
              required={lunasBeda}
            />
            <p className="mt-2 text-xs text-[var(--color-mute)]">
              Cocokkan dengan mutasi rekening sebelum menandai lunas. Satu referensi hanya untuk satu order.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupLunas} disabled={memproses}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={memproses || !lunasValid}>
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                <Banknote size={16} aria-hidden="true" /> Tandai lunas
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={tolakBayarOpen}
        onClose={tutupTolakBukti}
        title="Tolak bukti pembayaran"
        desc={`Order #${data.id} · ${nama}`}
      >
        <form onSubmit={simpanTolakBukti}>
          {tolakBayarError ? <Alert message={tolakBayarError} ok={false} /> : null}
          <label className="label" htmlFor="detail-tolak-bayar-alasan">
            Alasan penolakan
          </label>
          <textarea
            id="detail-tolak-bayar-alasan"
            className="input min-h-24"
            value={tolakBayarAlasan}
            onChange={(e) => setTolakBayarAlasan(e.target.value)}
            placeholder="Contoh: foto buram, nominal tidak sesuai, atau bukan bukti transfer."
            required
          />
          <p className="mt-2 text-xs text-[var(--color-mute)]">
            Order kembali ke menunggu pembayaran dan pelanggan dapat mengunggah bukti baru.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupTolakBukti} disabled={memproses}>
              Kembali
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={memproses || !tolakBayarAlasan.trim()}
            >
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Tolak bukti
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={linkOpen}
        onClose={tutupLink}
        title="Kirim link bukti bayar baru"
        desc={`Order #${data.id} · ${nama}`}
      >
        {linkError ? <Alert message={linkError} ok={false} /> : null}
        <div className="flex items-start gap-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-sm text-[var(--color-sky)]">
          <Link2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Link upload bukti yang lama akan langsung tidak berlaku. Status dan batas waktu pembayaran tidak berubah.
            Fitur ini membutuhkan PUBLIC_BASE_URL di backend.
          </span>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={tutupLink} disabled={memproses}>
            Batal
          </button>
          <button type="button" className="btn btn-primary" onClick={kirimLink} disabled={memproses}>
            {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
            <Link2 size={15} aria-hidden="true" /> Kirim link baru
          </button>
        </div>
      </Modal>

      <Modal
        open={refundOpen}
        onClose={tutupRefund}
        title="Proses refund"
        desc={`Order #${data.id} · ${nama}`}
      >
        {payment ? (
          <form onSubmit={simpanRefund}>
            {refundError ? <Alert message={refundError} ok={false} /> : null}
            <div className="mb-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs text-[var(--color-mute)]">Status pembayaran</div>
                <div className="mt-1">
                  <PaymentBadge payment={payment} />
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--color-mute)]">Nominal</div>
                <div className="tnum mt-1 font-semibold">{rupiah(payment.nominal)}</div>
              </div>
            </div>
            {refundLunas ? (
              <div className="flex items-start gap-3 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Pembayaran sudah lunas. Refund hanya untuk kesalahan toko dan hanya berlaku untuk order berstatus
                  disiapkan atau selesai. Barang pengganti yang masih diproses harus dibatalkan lebih dulu.
                </span>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-sm text-[var(--color-sky)]">
                  <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Order batal. Isi nominal dan referensi mutasi uang yang telat masuk.</span>
                </div>
                <label className="label mt-3" htmlFor="detail-refund-nominal">
                  Nominal masuk
                </label>
                <input
                  id="detail-refund-nominal"
                  type="number"
                  min={1}
                  step={1}
                  className="input"
                  value={refundNominal}
                  onChange={(e) => setRefundNominal(e.target.value)}
                  required
                />
                <label className="label mt-3" htmlFor="detail-refund-ref">
                  Referensi mutasi
                </label>
                <input
                  id="detail-refund-ref"
                  className="input"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  placeholder="Nomor referensi di mutasi rekening"
                  required
                />
              </>
            )}
            {refundLunas ? (
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-lime)]"
                  checked={refundKesalahan}
                  onChange={(e) => setRefundKesalahan(e.target.checked)}
                />
                <span>Refund ini karena kesalahan toko dan dana dikembalikan manual oleh admin.</span>
              </label>
            ) : null}
            <label className="label mt-3" htmlFor="detail-refund-alasan">
              Alasan refund
            </label>
            <textarea
              id="detail-refund-alasan"
              className="input min-h-24"
              value={refundAlasan}
              onChange={(e) => setRefundAlasan(e.target.value)}
              placeholder="Contoh: barang rusak dari toko atau pelanggan membatalkan sebelum barang dikirim."
              required
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupRefund} disabled={memproses}>
                Batal
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={memproses || !refundAlasan.trim() || !refundValid}
              >
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                <RotateCcw size={16} aria-hidden="true" /> Konfirmasi refund
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={siapkanOpen}
        onClose={tutupSiapkan}
        title="Siapkan pesanan"
        desc={`Order #${data.id} · ${nama} · ${PENGAMBILAN[data.pengambilan]}`}
      >
        <form onSubmit={simpanSiapkan}>
          {siapkanError ? <Alert message={siapkanError} ok={false} /> : null}
          <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm">
            <div className="text-xs text-[var(--color-mute)]">Order</div>
            <div className="mt-1 font-semibold">#{data.id}</div>
            <div className="mt-1 text-xs text-[var(--color-mute)]">
              {data.pengambilan === 'antar'
                ? `Akan diantar ke ${data.alamat || '-'}`
                : 'Diambil sendiri di toko'}
            </div>
          </div>

          {siapkanAntar ? (
            <>
              <label className="label mt-3" htmlFor="detail-siapkan-supir">
                Supir
              </label>
              {supirSumber.error ? (
                <div className="mb-2">
                  <Alert message={supirSumber.error} ok={false} />
                  <button type="button" className="btn btn-outline btn-sm" onClick={supirSumber.reload}>
                    <RefreshCw size={14} aria-hidden="true" /> Muat ulang supir
                  </button>
                </div>
              ) : null}
              <select
                id="detail-siapkan-supir"
                className="input"
                value={siapkanSupirId}
                onChange={(e) => setSiapkanSupirId(e.target.value)}
                disabled={supirSumber.loading || memproses}
                required
              >
                <option value="">
                  {supirSumber.loading ? 'Memuat daftar supir…' : 'Pilih supir'}
                </option>
                {(supirSumber.data ?? []).map((supir) => (
                  <option key={supir.id} value={supir.id}>
                    {supir.nama} ({supir.username})
                  </option>
                ))}
              </select>
              <label className="label mt-3" htmlFor="detail-siapkan-jadwal">
                Jadwal kirim
              </label>
              <input
                id="detail-siapkan-jadwal"
                type="datetime-local"
                className="input"
                value={siapkanJadwal}
                onChange={(e) => setSiapkanJadwal(e.target.value)}
                disabled={memproses}
                required
              />
            </>
          ) : (
            <p className="mt-3 text-xs text-[var(--color-mute)]">
              Untuk ambil sendiri tidak perlu memilih supir atau jadwal kirim.
            </p>
          )}

          <label className="mt-4 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--color-lime)]"
              checked={siapkanHitung}
              onChange={(e) => setSiapkanHitung(e.target.checked)}
            />
            <span>
              Saya sudah menghitung barang secara fisik dan jumlahnya sesuai dengan pesanan.
            </span>
          </label>
          <p className="mt-2 text-xs text-[var(--color-mute)]">
            Centang wajib. Jika barang belum sesuai, lakukan opname stok terlebih dahulu.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupSiapkan} disabled={memproses}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={memproses || !siapkanValid}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              <PackageCheck size={16} aria-hidden="true" /> Siapkan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={serahkanOpen}
        onClose={tutupSerahkan}
        title="Serahkan pesanan"
        desc={`Order #${data.id} · ${nama} · ${METODE[data.metode_bayar]}`}
      >
        <form onSubmit={simpanSerahkan}>
          {serahkanError ? <Alert message={serahkanError} ok={false} /> : null}
          <div className="grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-[var(--color-mute)]">Total order</div>
              <div className="tnum mt-1 text-lg font-semibold">{rupiah(data.total)}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--color-mute)]">Metode bayar</div>
              <div className="mt-1">{METODE[data.metode_bayar]}</div>
            </div>
          </div>
          {serahkanToko ? (
            <>
              <label className="label mt-4" htmlFor="detail-serahkan-uang">
                Uang diterima
              </label>
              <input
                id="detail-serahkan-uang"
                type="number"
                min={data.total}
                step={1}
                className="input"
                value={serahkanUang}
                onChange={(e) => setSerahkanUang(e.target.value)}
                placeholder={String(data.total)}
                required
              />
              <div className="mt-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--color-mute)]">Kembalian</span>
                  <span className="tnum font-semibold">
                    {serahkanKembalian !== null ? rupiah(serahkanKembalian) : '-'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-4 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm text-[var(--color-mute)]">
              Metode {METODE[data.metode_bayar].toLowerCase()} tidak memerlukan input uang tunai.
            </p>
          )}
          <p className="mt-3 text-xs text-[var(--color-mute)]">
            Setelah diserahkan, order selesai dan stok dipotong sesuai pesanan.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupSerahkan} disabled={memproses}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={memproses || !serahkanValid}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Serahkan barang
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={gagalOpen}
        onClose={tutupGagal}
        title="Putuskan gagal kirim"
        desc={`Order #${data.id} · ${nama}`}
      >
        <form onSubmit={simpanGagal}>
          {gagalError ? <Alert message={gagalError} ok={false} /> : null}
          {latest?.catatan_gagal ? (
            <div className="mb-4 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.09)] p-3 text-sm text-[var(--color-coral)]">
              Catatan supir: {latest.catatan_gagal}
            </div>
          ) : null}
          <fieldset>
            <legend className="label">Keputusan</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
                <input
                  type="radio"
                  name="detail-aksi-gagal"
                  className="mt-0.5 size-4 accent-[var(--color-lime)]"
                  checked={gagalAksi === 'kirim_ulang'}
                  onChange={() => setGagalAksi('kirim_ulang')}
                />
                <span>
                  <span className="block font-medium">Kirim ulang</span>
                  <span className="text-xs text-[var(--color-mute)]">
                    Order kembali ke disiapkan untuk dihitung fisik dan dijadwalkan lagi.
                  </span>
                </span>
              </label>
              <label
                className={`flex items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm ${
                  gagalLunas ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="detail-aksi-gagal"
                  className="mt-0.5 size-4 accent-[var(--color-lime)]"
                  checked={gagalAksi === 'batal'}
                  onChange={() => setGagalAksi('batal')}
                  disabled={gagalLunas}
                />
                <span>
                  <span className="block font-medium">Batalkan order</span>
                  <span className="text-xs text-[var(--color-mute)]">
                    {gagalLunas
                      ? 'Order lunas yang gagal kirim hanya boleh dikirim ulang.'
                      : 'Stok dilepas setelah barang yang kembali dicek.'}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>
          {gagalAksi === 'batal' && !gagalLunas ? (
            <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={gagalDicek}
                onChange={(e) => setGagalDicek(e.target.checked)}
              />
              <span>Barang yang dikembalikan sudah dicek di toko sebelum stok dilepas.</span>
            </label>
          ) : null}
          <label className="label mt-3" htmlFor="detail-gagal-alasan">
            Alasan
          </label>
          <textarea
            id="detail-gagal-alasan"
            className="input min-h-24"
            value={gagalAlasan}
            onChange={(e) => setGagalAlasan(e.target.value)}
            placeholder="Contoh: alamat tidak ditemukan atau penerima menolak barang."
            required
          />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupGagal} disabled={memproses}>
              Kembali
            </button>
            <button
              type="submit"
              className={gagalAksi === 'batal' ? 'btn btn-danger' : 'btn btn-primary'}
              disabled={memproses || !gagalBisaKirim}
            >
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              {gagalAksi === 'batal' ? 'Batalkan order' : 'Kirim ulang'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={notaOpen}
        onClose={tutupNota}
        title="Nota pesanan"
        desc={`Order #${data.id} · ${nama}`}
        wide
      >
        {notaLoading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat nota…
          </div>
        ) : notaError ? (
          <>
            <Alert message={notaError} ok={false} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupNota}>
                Tutup
              </button>
              <button type="button" className="btn btn-outline" onClick={bukaNota}>
                <RefreshCw size={15} aria-hidden="true" /> Coba lagi
              </button>
            </div>
          </>
        ) : (
          <>
            <pre className="mono max-h-[60vh] overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-xs leading-relaxed whitespace-pre-wrap text-[var(--color-ink)]">
              {notaText}
            </pre>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupNota}>
                Tutup
              </button>
              <button type="button" className="btn btn-primary" onClick={salinNota} disabled={!notaText}>
                <Copy size={15} aria-hidden="true" /> {notaTersalin ? 'Tersalin' : 'Salin nota'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  )
}
