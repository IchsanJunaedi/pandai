import { useState } from 'react'
import { publikFileUrl } from '../lib/api'
import { fotoBawaan } from '../lib/fotoBawaan'
import { gradasi, warnaKategori } from '../lib/katalog'
import type { ProdukPublik } from '../lib/types'

/** Foto dari admin. Kalau belum ada, foto ilustrasi sesuai jenis barangnya, lalu gradient. */
export function GambarProduk({ p, dasar }: { p: ProdukPublik; dasar?: string }) {
  const [gagal, setGagal] = useState<string[]>([])
  const asli = publikFileUrl(p.foto_path)
  const url = [asli, fotoBawaan(p.nama)].find((u) => u && !gagal.includes(u))
  if (url) {
    return (
      <img
        src={url}
        alt={`${p.nama} ${p.merek}`}
        loading="lazy"
        decoding="async"
        className={url === asli ? 'h-full w-full object-contain' : 'h-full w-full object-cover'}
        onError={() => setGagal((g) => [...g, url])}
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
