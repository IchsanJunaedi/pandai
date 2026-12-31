import daftar from './fotoBawaan.json'

const FOTO: Record<string, string> = daftar

/** Foto ilustrasi untuk barang yang belum difoto toko. Kuncinya nama barang huruf kecil, tanpa merek. */
export function fotoBawaan(nama: string): string | null {
  const berkas = FOTO[nama.trim().toLowerCase()]
  return berkas ? `/foto-barang/${berkas}.webp` : null
}
