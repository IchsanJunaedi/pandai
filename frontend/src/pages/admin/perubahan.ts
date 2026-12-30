import { DELIVERY_STATUS, METODE, ORDER_STATUS, PAYMENT_STATUS, PENGAMBILAN, qtyFmt, rupiah, tanggalJam } from '../../lib/format'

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
  ref_mutasi: 'Nomor referensi',
  jumlah_fisik: 'Stok di toko',
  stok_minimum: 'Batas minimal',
  nama: 'Nama',
  merek: 'Merek',
  harga: 'Harga',
  jumlah: 'Jumlah',
  sisa: 'Sisa bon',
  dasar: 'Tarif ongkir',
  limit_bon: 'Limit bon',
  isi: 'Isi pesan',
  harga_khusus: 'Harga khusus',
  supir_id: 'ID Supir',
  delivery_id: 'ID Pengiriman',
  terima_selisih: 'Terima selisih',
  kesalahan_toko: 'Kesalahan toko',
  perlu_cek_mutasi: 'Perlu cek rekening',
  sudah_cek_mutasi: 'Sudah cek rekening',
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
  'sisa',
  'dasar',
  'limit_bon',
])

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
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(val)) return tanggalJam(val.replace(' ', 'T'))
    return val
  }
  if (Array.isArray(val)) {
    return `${val.length} item`
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
    return entries.map(([k, v]) => `${LABEL_FIELD[k] ?? k.replace(/_/g, ' ')}: ${formatNilaiField(k, v)}`).join(', ')
  }
  return String(val)
}

/** Satu baris per hal yang berubah. Jam kejadian dan nilai kosong tidak diulang. */
export function daftarPerubahan(sebelum: unknown, sesudah: unknown): { label: string; nilai: string }[] {
  const objek = (v: unknown): Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  const kosong = (v: unknown) => v === null || v === undefined || v === '' || v === false
  const lama = objek(sebelum)
  const baru = objek(sesudah)
  return [...new Set([...Object.keys(lama), ...Object.keys(baru)])]
    .filter((k) => !k.endsWith('_pada') && !(kosong(lama[k]) && kosong(baru[k])))
    .map((k) => {
      const dari = formatNilaiField(k, lama[k])
      const jadi = formatNilaiField(k, baru[k])
      return {
        label: LABEL_FIELD[k] ?? k.replace(/_/g, ' '),
        nilai: k in lama && k in baru && dari !== jadi ? `${dari} → ${jadi}` : k in baru ? jadi : dari,
      }
    })
}
