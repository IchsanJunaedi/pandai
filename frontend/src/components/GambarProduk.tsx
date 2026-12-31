import { useState } from 'react'
import { publikFileUrl } from '../lib/api'
import { gradasi, warnaKategori } from '../lib/katalog'
import type { ProdukPublik } from '../lib/types'

/** Foto produk. Kalau belum ada fotonya, gradient sesuai kelompok barang. */
export function GambarProduk({ p, dasar }: { p: ProdukPublik; dasar?: string }) {
  const [gagal, setGagal] = useState(false)
  const url = publikFileUrl(p.foto_path)
  if (url && !gagal) {
    return (
      <img
        src={url}
        alt={`${p.nama} ${p.merek}`}
        loading="lazy"
        className="h-full w-full object-contain"
        onError={() => setGagal(true)}
      />
    )
  }
  return (
    <div
      aria-hidden="true"
      className="h-full w-full"
      style={{ background: gradasi(warnaKategori(p.kategori), dasar) }}
    />
  )
}
