import type { AsyncState } from './hooks'
import type { BerandaPublik, ProdukPublik, StatusStokPublik } from './types'

export const GRUP_KATEGORI = [
  {
    kode: 'semen',
    warna: '#8d8f94',
    label: 'Semen & Agregat',
    pola: /(?<!atap )semen|kompon|perekat|nat|lem|agregat|pasir|batu/i,
  },
  {
    kode: 'bata',
    warna: '#c4593a',
    label: 'Bata & Keramik',
    pola: /bata|roster|paving|keramik/i,
  },
  {
    kode: 'pipa',
    warna: '#3f86b5',
    label: 'Pipa & Sanitasi',
    pola: /pipa(?! listrik)|elbow|tee\b|soket|seal tape|keran|stop kran|selang|tandon|sanitasi|wastafel|bak cuci|saringan/i,
  },
  {
    kode: 'cat',
    warna: '#d79a2b',
    label: 'Cat & Pelapis',
    pola: /cat|kuas|rol|pengencer|anti bocor|dempul/i,
  },
  {
    kode: 'besi',
    warna: '#5c6f86',
    label: 'Besi & Perkakas',
    pola: /besi|wiremesh|paku|sekrup|fisher|cangkul|sekop|alat|ember|gerobak|terpal|kunci|engsel|gembok/i,
  },
  {
    kode: 'listrik',
    warna: '#4f8a63',
    label: 'Listrik & Atap',
    pola: /kabel|listrik|saklar|lampu|fitting|isolasi|pipa listrik|genteng|atap|seng|baja ringan|reng baja|kayu|triplek|papan|plafon|pintu/i,
  },
] as const

export interface FilterKatalog {
  cari: string
  kategori: string
  grup: string
}

export const FILTER_KOSONG: FilterKatalog = { cari: '', kategori: '', grup: '' }

/** Dibagikan PublicLayout ke halaman lewat Outlet, supaya navbar dan katalog memakai data dan filter yang sama. */
export interface KonteksToko {
  sumber: AsyncState<BerandaPublik>
  filter: FilterKatalog
  setFilter: (filter: FilterKatalog) => void
}

export function statusAman(
  p: Partial<ProdukPublik> & { tersedia?: number; stok_minimum?: number },
): StatusStokPublik {
  if (p.status === 'tersedia' || p.status === 'terbatas' || p.status === 'habis') return p.status
  if (typeof p.tersedia === 'number') {
    if (p.tersedia <= 0) return 'habis'
    if (typeof p.stok_minimum === 'number' && p.tersedia < p.stok_minimum) return 'terbatas'
  }
  return 'tersedia'
}

/** Barang yang habis tidak pernah ditampilkan di etalase. */
export function saringProduk(produk: ProdukPublik[] | undefined, filter: FilterKatalog): ProdukPublik[] {
  if (!Array.isArray(produk)) return []
  const q = filter.cari.trim().toLowerCase()
  const grupPola = GRUP_KATEGORI.find((g) => g.kode === filter.grup)?.pola ?? null
  return produk.filter((p) => {
    if (statusAman(p) === 'habis') return false
    if (filter.kategori && p.kategori !== filter.kategori) return false
    if (grupPola && !grupPola.test(p.kategori)) return false
    if (!q) return true
    return `${p.nama} ${p.merek} ${p.kategori}`.toLowerCase().includes(q)
  })
}

export function warnaKategori(kategori: string): string {
  return GRUP_KATEGORI.find((g) => g.pola.test(kategori))?.warna ?? '#8d8f94'
}

export function gradasi(warna: string, dasar = 'var(--color-panel2)'): string {
  const campur = (persen: number) => `color-mix(in srgb, ${warna} ${persen}%, ${dasar})`
  return `radial-gradient(ellipse at 85% 15%, ${campur(80)} 0%, ${campur(45)} 38%, ${campur(18)} 72%, ${campur(10)} 100%)`
}

export function gulirKe(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
