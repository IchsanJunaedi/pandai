export type Role = 'admin' | 'supir'

export interface User {
  id: number
  username: string
  role: Role
  nama: string
}

export interface Session {
  token: string
  kedaluwarsa: string
  user: User
}

export interface Page<T> {
  data: T[]
  halaman: number
  per_halaman: number
  total: number
}

export interface Product {
  id: number
  nama: string
  merek: string
  kategori: string
  spesifikasi: string
  kegunaan: string
  satuan: string
  berat_kg: number | null
  harga: number
  aktif: boolean
  foto_path: string | null
  jumlah_fisik: number
  jumlah_ditahan: number
  tersedia: number
  stok_minimum: number
}

export type StatusStokPublik = 'tersedia' | 'terbatas' | 'habis'

export interface Koordinat {
  lintang: number
  bujur: number
}

export interface ProdukPublik {
  id: number
  nama: string
  merek: string
  kategori: string
  satuan: string
  harga: number
  foto_path: string | null
  status: StatusStokPublik
}

export interface BerandaPublik {
  nama_toko: string
  penawaran: string | null
  nomor_wa: string | null
  foto_toko: string | null
  alamat: string | null
  jam_buka: string | null
  wilayah_antar: string | null
  koordinat: Koordinat | null
  kategori: string[]
  produk: ProdukPublik[]
}

export interface Etalase {
  penawaran: string | null
  nomor_wa_toko: string | null
  foto_toko: string | null
  lintang: number | null
  bujur: number | null
  diubah_pada: string | null
  koordinat_bawaan: Koordinat | null
}

export interface EtalaseForm {
  penawaran: string
  nomor_wa_toko: string
  lintang: string
  bujur: string
}

export type OrderStatus =
  | 'draf'
  | 'menunggu_admin'
  | 'menunggu_bayar'
  | 'cek_bayar'
  | 'disiapkan'
  | 'dikirim'
  | 'cek_bukti'
  | 'selesai'
  | 'batal'

export type MetodeBayar = 'transfer' | 'bon' | 'toko'
export type Pengambilan = 'antar' | 'ambil'
export type PaymentStatus = 'menunggu' | 'bukti_masuk' | 'lunas' | 'ditolak' | 'refund'
export type DeliveryStatus = 'dijadwalkan' | 'dikirim' | 'bukti_masuk' | 'gagal' | 'diterima' | 'batal'
export type Tone = 'lime' | 'amber' | 'coral' | 'sky' | 'violet' | 'neutral'

export interface Order {
  id: number
  created_at: string
  customer_id: number | null
  sumber: 'whatsapp' | 'kasir'
  status: OrderStatus
  metode_bayar: MetodeBayar
  pengambilan: Pengambilan
  alamat: string | null
  ongkir: number
  /** false = ongkir belum diisi admin, jadi total baru berisi harga barang. */
  ongkir_diisi: boolean
  total: number
  kode_unik: number | null
  batas_waktu: string | null
  perlu_cek_mutasi: boolean
  alasan_batal: string | null
  disetujui_pada: string | null
  siap_pada: string | null
  selesai_pada: string | null
}

export interface OrderItem {
  product_id: number
  nama: string
  merek: string
  satuan: string
  jumlah: number
  harga_satuan: number
  harga_khusus?: boolean
}

export interface PaymentInfo {
  nominal: number
  nominal_masuk: number | null
  status: PaymentStatus
  bukti_path: string | null
  link_kedaluwarsa: string | null
  link_percobaan: number
  ref_mutasi: string | null
  diverifikasi_oleh: number | null
  lunas_pada: string | null
  refund_pada: string | null
  catatan: string | null
}

export interface Delivery {
  id: number
  supir_id: number
  replacement_id: number | null
  jadwal: string
  status: DeliveryStatus
  foto_path: string | null
  catatan_gagal: string | null
  tiba_dari: string | null
  tiba_sampai: string | null
}

export interface OrderDetail extends Order {
  items: OrderItem[]
  customer: { id: number; nomor_wa: string; nama: string | null } | null
  bon: RingkasanBon | null
  /** Bon yang tercatat untuk order ini, dipakai di nota. */
  utang: Pick<Debt, 'jumlah' | 'sisa' | 'jatuh_tempo'> | null
  pembayaran: PaymentInfo | null
  pengiriman: Delivery[]
  riwayat: AuditLog[]
  perjalanan: Perjalanan | null
  saran_ongkir: SaranOngkir | null
}

export interface SaranOngkir {
  nominal: number
  sumber: 'pelanggan' | 'daerah' | 'tarif'
}

/** Perkiraan dari toko ke desa atau kecamatan tujuan. */
export interface Perjalanan {
  tujuan: string
  km: number
  menit_dari: number
  menit_sampai: number
}

export interface RingkasanBon {
  limit_bon: number
  tunggakan: number
  lewat_jatuh_tempo: number
  belum_selesai: number
  lewat_limit: number
}

export interface Customer {
  id: number
  nomor_wa: string
  nama: string | null
}

export interface CustomerDetail extends Customer {
  alamat: string | null
  limit_bon: number
  tunggakan: number
  jumlah_order: number
}

export interface AuditLog {
  created_at: string
  aktor: string
  aksi: string
  sebelum: unknown
  sesudah: unknown
}

export type PengirimChat = 'customer' | 'ai' | 'admin' | 'sistem'

export interface ChatMessage {
  id: string
  waktu: string
  pengirim: PengirimChat
  jenis: string
  isi: string
  lampiran: string | null
  status_kirim: string | null
}

export interface TimeWindow {
  tiba_dari: string | null
  tiba_sampai: string | null
}

export interface Tugas extends Delivery {
  order_id: number
  alamat: string | null
  nama_customer: string | null
  nomor_customer: string | null
  items: OrderItem[]
}

export interface Nota {
  nota: string
}

export interface HasilKasir extends Order {
  kembalian: number
  nota: string
}

export interface HasilSerah extends Order {
  kembalian: number
}

export interface PenggantianItem {
  product_id: number
  nama: string
  merek: string
  satuan: string
  jumlah: number
  kembali_layak: number
  kembali_rusak: number
  harga_satuan: number
}

export interface Penggantian {
  id: number
  created_at: string
  order_id: number
  alasan: string
  alamat: string | null
  status: 'diproses' | 'selesai' | 'batal'
  selesai_pada: string | null
  alasan_batal: string | null
  items: PenggantianItem[]
  pengiriman: Delivery[]
}

export interface Rencana {
  id: number
  created_at: string
  diubah_pada: string
  customer_id: number
  nama_customer: string | null
  nomor_customer: string
  tujuan: string
  status: 'aktif' | 'selesai' | 'dihentikan'
  versi: number
  luas_m2: number | null
  jenis_bata: string | null
  budget: number | null
  order_id: number | null
  status_order: OrderStatus | null
}

export interface LangkahRencana {
  versi: number
  urutan: number
  jenis: string
  alasan: string
  status: 'menunggu' | 'selesai' | 'gagal' | 'diubah'
  hasil: unknown
  alasan_ubah: string | null
  dijalankan_pada: string | null
  agent_log_id: number | null
}

export interface RencanaDetail extends Rencana {
  catatan: string
  langkah: LangkahRencana[]
}

export interface Debt {
  id: number
  created_at: string
  customer_id: number
  nomor_wa: string
  nama: string | null
  order_id: number
  jumlah: number
  sisa: number
  jatuh_tempo: string
}

export interface Reminder {
  id: number
  created_at: string
  debt_id: number
  isi_draf: string
  status: 'draf' | 'disetujui' | 'terkirim'
}

export interface RestockSuggestion {
  id: number
  created_at: string
  product_id: number
  jumlah_saran: number
  status: 'draf' | 'disetujui' | 'ditolak'
  /** null = data penjualan belum cukup, saran memakai batas minimal. */
  terjual: number | null
  hari_data: number | null
  sisa_hari: number | null
}

export interface BarangDicari {
  id: number
  barang: string
  /** null = belum dijual toko. */
  product_id: number | null
  tersedia: number | null
  satuan: string | null
  jumlah: number | null
  /** null = belum ada harganya. */
  nilai: number | null
  orang: {
    id: number
    created_at: string
    customer_id: number
    nama: string | null
    nomor_wa: string
    jumlah: number
    satuan: string
    belanja: number
  }[]
}

export interface BarangSisa {
  id: number
  product_id: number
  nama: string
  merek: string
  satuan: string
  harga_biasa: number
  harga: number
  tersedia: number
}

export interface LamaTidakLaku {
  product_id: number
  nama: string
  merek: string
  satuan: string
  harga_biasa: number
  tersedia: number
  nilai: number
  terakhir_laku: string | null
}

export interface LaporanPenyelamat {
  dicari: { orang: number; barang: number; nilai: number; tanpa_harga: number }
  jadi_beli: { pesanan: number; nilai: number }
  sisa: { pesanan: number; nilai: number }
  jadi_ditanya: { pesanan: number; nilai: number }
  tidak_jadi: { pesanan: number; nilai: number; alasan: { alasan: AlasanLepas; pesanan: number; nilai: number }[] }
  diselamatkan: number
}

export type AlasanLepas =
  | 'ongkir'
  | 'harga'
  | 'beli_lain'
  | 'belum_butuh'
  | 'terlalu_lama'
  | 'salah_pesan'
  | 'lain'
  | 'belum_disebut'
  | 'tidak_menjawab'

/** Pesanan yang tidak jadi. kata = tulisan pelanggan apa adanya. */
export interface PesananLepas {
  id: number
  pada: string
  order_id: number
  alasan: AlasanLepas
  kata: string | null
  barang: string
  total: number
  customer_id: number
  nama: string | null
  nomor_wa: string
  belanja: number
  lepas: number
}

export interface HasilStok {
  /** Pelanggan yang menunggu barang ini dan baru saja dikabari. */
  pelanggan_dikabari: number
}

export interface KinerjaAI {
  hari: number
  jam_kerja: [number, number]
  percakapan: number
  dijawab_sendiri: number
  ditanyakan: number
  pesan: number
  pesan_luar_jam: number
  detik_ai: number | null
  admin: { pertanyaan: number; dibalas: number; detik: number | null }
  pesanan: {
    masuk: number
    langsung: number
    diubah: number
    ditolak: number
    belum: number
    selesai: number
    nilai_selesai: number
  }
}

export interface Notification {
  id: number
  created_at: string
  tujuan: string
  jenis: string
  isi: string
  status_kirim: 'antre' | 'mengirim' | 'terkirim' | 'simulasi' | 'gagal'
  percobaan: number
  galat: string | null
  customer_id: number | null
  ref_type: string | null
  ref_id: number | null
  lampiran: string | null
  dibalas_pada: string | null
}

export interface LogAgen {
  id: number
  created_at: string
  customer_id: number | null
  tool: string
  argumen: unknown
  hasil: unknown
  durasi: number
}

export interface LogAdmin {
  id: number
  created_at: string
  user_id: number
  admin: string
  aksi: string
  keterangan: string
  order_id: number | null
  entitas: string
  entitas_id: number
  sebelum: unknown
  sesudah: unknown
}

export interface TarifOngkir {
  dasar: number
  per_kg: number
  diubah_pada: string | null
}

export interface InfoToko {
  alamat: string | null
  jam_buka: string | null
  jadwal_antar: string | null
  wilayah_antar: string | null
  beli_eceran: string | null
  retur: string | null
  uang_muka: string | null
  harga_grosir: string | null
  pesan_barang: string | null
  isi_angkutan: string | null
  diubah_pada: string | null
  lokasi_terbaca: string | null
}

export type InfoTokoKey = Exclude<keyof InfoToko, 'diubah_pada' | 'lokasi_terbaca'>

export interface RekapPenjualan {
  jumlah_order: number
  total: number
  kasir: number
  whatsapp: number
  ongkir: number
}

export interface RekapUangMasuk {
  transfer: number
  toko: number
  pelunasan_bon: number
  total: number
  kode_unik: number
  selisih_lain: number
}

export interface RekapBon {
  baru: number
  koreksi: number
  sisa_semua: number
  lewat_jatuh_tempo: number
}

export interface StokMenipis {
  product_id: number
  nama: string
  merek: string
  satuan: string
  tersedia: number
  stok_minimum: number
}

export interface KirimanTertunda {
  order_id: number
  status: OrderStatus
  jadwal: string | null
}

export interface Rekap {
  tanggal: string
  penjualan: RekapPenjualan
  uang_masuk: RekapUangMasuk
  refund: number
  bon: RekapBon
  stok_menipis: StokMenipis[]
  kiriman_tertunda: KirimanTertunda[]
}

export interface Ringkasan {
  order_menunggu_admin: number
  bukti_bayar_perlu_dicek: number
  bukti_kirim_perlu_dicek: number
  order_perlu_cek_mutasi: number
  pertanyaan_belum_dibalas: number
  penggantian_diproses: number
  pengingat_menunggu: number
  restok_menunggu: number
  stok_menipis: number
  pesan_gagal_terkirim: number
}

export interface Hasil {
  ok: boolean
  pesan?: string
}

export interface UploadResult {
  id: number
  jenis: string
  isi: string
}

export interface Sehat {
  ok: boolean
  wa_mode: string
}

export interface InfoTokoForm {
  alamat: string
  jam_buka: string
  jadwal_antar: string
  wilayah_antar: string
  beli_eceran: string
  retur: string
  uang_muka: string
  harga_grosir: string
  pesan_barang: string
  isi_angkutan: string
}

export interface ReceiptState {
  kode: string
  id: number
  kembalian: number
  nota: string
  total: number
  uang_diterima: number
}
