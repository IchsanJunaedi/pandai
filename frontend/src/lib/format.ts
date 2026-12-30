import type {
  DeliveryStatus,
  Order,
  OrderItem,
  OrderStatus,
  PaymentInfo,
  PaymentStatus,
  Perjalanan,
  Product,
  Tone,
} from './types'

const nf = new Intl.NumberFormat('id-ID')
const nfCurrency = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

export function rupiah(n: number): string {
  return nfCurrency.format(Math.round(n)).replace(/\u00a0/g, '')
}

export function angka(n: number): string {
  return nf.format(Math.round(n * 1000) / 1000)
}

/** Tambahan pesan sesudah stok berubah, kalau ada pelanggan yang menunggu barangnya. */
export function teksDikabari(jumlah: number): string {
  return jumlah > 0 ? ` ${angka(jumlah)} pelanggan yang menunggu sudah dikabari.` : ''
}

export function qtyFmt(n: number): string {
  return Number.isInteger(n) ? nf.format(n) : nf.format(Math.round(n * 1000) / 1000)
}

export function iso(d: Date = new Date()): string {
  return d.toISOString()
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

function keTanggal(value: string | Date): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00`)
  }
  return new Date(value)
}

export function tanggalPendek(value: string | Date): string {
  const d = keTanggal(value)
  return `${d.getDate()} ${BULAN[d.getMonth()]}`
}

export function tanggalLengkap(value: string | Date): string {
  const d = keTanggal(value)
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`
}

export function tanggalAngka(value: string | Date): string {
  const d = keTanggal(value)
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`
}

export function jam(value: string | Date): string {
  const d = keTanggal(value)
  return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`
}

export function tanggalJam(value: string | Date): string {
  return `${tanggalPendek(value)} ${jam(value)}`
}

export function hariKey(value: string | Date = new Date()): string {
  const d = keTanggal(value)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function jamKe(value: string | Date, target: Date = new Date()): string {
  const d = keTanggal(value)
  const beda = Math.floor((target.getTime() - d.getTime()) / 60000)
  if (beda < 1) return 'baru saja'
  if (beda < 60) return `${beda} mnt lalu`
  if (beda < 60 * 24) return `${Math.floor(beda / 60)} jam lalu`
  return `${Math.floor(beda / 1440)} hari lalu`
}

export function sisaWaktu(target: string, now: number = Date.now()): { teks: string; detik: number } {
  const detik = Math.floor((keTanggal(target).getTime() - now) / 1000)
  if (detik <= 0) return { teks: 'kedaluwarsa', detik }
  const m = Math.floor(detik / 60)
  const s = detik % 60
  if (m >= 60 * 24) return { teks: `${Math.floor(m / 1440)} hari`, detik }
  if (m >= 60) return { teks: `${Math.floor(m / 60)} jam ${m % 60} mnt`, detik }
  return { teks: `${m} mnt ${String(s).padStart(2, '0')} dtk`, detik }
}

export function datetimeLocalValue(value: string | Date = new Date()): string {
  const d = keTanggal(value)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const t = String(d.getDate()).padStart(2, '0')
  const j = String(d.getHours()).padStart(2, '0')
  const mn = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${t}T${j}:${mn}`
}

export function keIsoLokal(local: string): string | null {
  if (!local) return null
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function geserHari(tanggal: Date, jumlah: number): Date {
  const d = new Date(tanggal)
  d.setDate(d.getDate() + jumlah)
  return d
}

export function nomorWa(wa: string): string {
  const bersih = wa.replace(/[^0-9]/g, '')
  return bersih.startsWith('0') ? `62${bersih.slice(1)}` : bersih
}

export function waTampil(wa: string): string {
  const n = nomorWa(wa)
  if (n.length < 10) return n
  return `+${n.slice(0, 2)} ${n.slice(2, 5)}-${n.slice(5, 9)}-${n.slice(9)}`
}

export function waLink(wa: string, teks?: string): string {
  return `https://wa.me/${nomorWa(wa)}${teks ? `?text=${encodeURIComponent(teks)}` : ''}`
}

export function inisial(nama: string): string {
  return nama
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((k) => k[0]?.toUpperCase() ?? '')
    .join('')
}

export function subtotal(items: OrderItem[]): number {
  return items.reduce((t, i) => t + i.jumlah * i.harga_satuan, 0)
}

export function totalOrder(items: OrderItem[], ongkir: number): number {
  return subtotal(items) + ongkir
}

export function orderTotal(order: Order): number {
  return order.total
}

export function ringkasItem(items: OrderItem[]): string {
  const first = items[0]
  if (!first) return 'Tanpa item'
  const sisa = items.length - 1
  const awal = `${qtyFmt(first.jumlah)} ${first.satuan} ${first.nama}${first.merek ? ` (${first.merek})` : ''}`
  return sisa > 0 ? `${awal} +${sisa} lainnya` : awal
}

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  draf: { label: 'Draf', tone: 'neutral' },
  menunggu_admin: { label: 'Menunggu persetujuan', tone: 'amber' },
  menunggu_bayar: { label: 'Menunggu pembayaran', tone: 'sky' },
  cek_bayar: { label: 'Cek pembayaran', tone: 'violet' },
  disiapkan: { label: 'Disiapkan', tone: 'sky' },
  dikirim: { label: 'Dalam pengiriman', tone: 'lime' },
  cek_bukti: { label: 'Cek bukti terima', tone: 'amber' },
  selesai: { label: 'Selesai', tone: 'lime' },
  batal: { label: 'Dibatalkan', tone: 'coral' },
}

export const ORDER_STATUS_OPTIONS: OrderStatus[] = [
  'draf',
  'menunggu_admin',
  'menunggu_bayar',
  'cek_bayar',
  'disiapkan',
  'dikirim',
  'cek_bukti',
  'selesai',
  'batal',
]

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: Tone }> = {
  menunggu: { label: 'Menunggu pembayaran', tone: 'sky' },
  bukti_masuk: { label: 'Bukti masuk', tone: 'violet' },
  lunas: { label: 'Lunas', tone: 'lime' },
  ditolak: { label: 'Bukti ditolak', tone: 'coral' },
  refund: { label: 'Refund', tone: 'neutral' },
}

export const PAYMENT_STATUS_OPTIONS: PaymentStatus[] = [
  'menunggu',
  'bukti_masuk',
  'lunas',
  'ditolak',
  'refund',
]

export const DELIVERY_STATUS: Record<DeliveryStatus, { label: string; tone: Tone }> = {
  dijadwalkan: { label: 'Dijadwalkan', tone: 'sky' },
  dikirim: { label: 'Dikirim', tone: 'lime' },
  bukti_masuk: { label: 'Bukti masuk', tone: 'amber' },
  gagal: { label: 'Gagal kirim', tone: 'coral' },
  diterima: { label: 'Diterima', tone: 'lime' },
  batal: { label: 'Dibatalkan', tone: 'neutral' },
}

export const METODE: Record<Order['metode_bayar'], string> = {
  transfer: 'Transfer bank',
  bon: 'Bon',
  toko: 'Bayar di toko',
}

export const PENGAMBILAN: Record<Order['pengambilan'], string> = {
  antar: 'Diantar',
  ambil: 'Ambil sendiri',
}

export function statusStok(p: Product): { label: string; tone: Tone; kritis: 'habis' | 'menipis' | null } {
  if (!p.aktif) return { label: 'Nonaktif', tone: 'neutral', kritis: null }
  const t = p.tersedia
  if (t <= 0) return { label: 'Habis', tone: 'coral', kritis: 'habis' }
  if (t < p.stok_minimum) return { label: 'Hampir habis', tone: 'amber', kritis: 'menipis' }
  return { label: 'Tersedia', tone: 'lime', kritis: null }
}

export function statusBon(d: { sisa: number; jatuh_tempo: string }): { label: string; tone: Tone } {
  if (d.sisa <= 0) return { label: 'Lunas', tone: 'lime' }
  const batas = new Date(`${d.jatuh_tempo}T23:59:59`)
  if (!Number.isNaN(batas.getTime()) && batas.getTime() < Date.now()) {
    return { label: 'Lewat jatuh tempo', tone: 'coral' }
  }
  return { label: 'Aktif', tone: 'amber' }
}

export function paymentBadge(payment: PaymentInfo | null | undefined): { label: string; tone: Tone } {
  if (!payment) return { label: 'Belum ada tagihan', tone: 'neutral' }
  return PAYMENT_STATUS[payment.status]
}

export function labelKey(key: string): string {
  return key.replace(/_/g, ' ')
}

export function unduhCSV(nama: string, rows: (string | number)[][]): void {
  const isi = rows
    .map((r) =>
      r
        .map((c) => {
          const s = String(c ?? '')
          return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(';'),
    )
    .join('\n')
  const blob = new Blob(['\ufeff' + isi], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nama
  a.click()
  URL.revokeObjectURL(url)
}

export function salin(teks: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(teks)
  return Promise.resolve()
}

export async function kompresGambar(file: File, maksSisi = 1600): Promise<File> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('Gagal membaca file'))
    fr.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('File bukan gambar yang valid'))
    i.src = dataUrl
  })
  const skala = Math.min(1, maksSisi / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * skala))
  const h = Math.max(1, Math.round(img.height * skala))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  if (!blob) return file
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'foto'}.jpg`, { type: 'image/jpeg' })
}

/** "sekitar 12 km, 30-50 menit", atau "2-3 jam" untuk yang jauh. */
export function teksPerjalanan(p: Perjalanan): string {
  const lama =
    p.menit_sampai < 120
      ? `${p.menit_dari}-${p.menit_sampai} menit`
      : `${angka(Math.round(p.menit_dari / 30) / 2)}-${angka(Math.round(p.menit_sampai / 30) / 2)} jam`
  return `sekitar ${p.km} km, ${lama}`
}

/** 45 -> "45 detik", 150 -> "3 menit", 5400 -> "1,5 jam" */
export function lamaWaktu(detik: number): string {
  if (detik < 60) return `${angka(Math.round(detik))} detik`
  if (detik < 3570) return `${angka(Math.round(detik / 60))} menit`
  return `${angka(Math.round(detik / 360) / 10)} jam`
}
