import { useState } from 'react'
import { PetaToko } from './PetaToko'
import { publikFileUrl } from '../lib/api'
import { waLink } from '../lib/format'
import type { BerandaPublik } from '../lib/types'

/** Satu peta besar dan teks polos. Data yang belum diisi admin tidak ditampilkan. */
export function LokasiToko({ data, namaToko }: { data: BerandaPublik | null; namaToko: string }) {
  const [gagalFoto, setGagalFoto] = useState<string | null>(null)
  const koordinat = data?.koordinat ?? null
  const nomorWa = data?.nomor_wa?.trim() || ''
  const foto = data?.foto_toko && gagalFoto !== data.foto_toko ? publikFileUrl(data.foto_toko) : ''

  return (
    <section id="lokasi" className="lokasi" data-peta={koordinat !== null}>
      {koordinat ? <PetaToko lintang={koordinat.lintang} bujur={koordinat.bujur} nama={namaToko} /> : null}
      <div className="lokasi-teks">
        {foto ? (
          <img
            src={foto}
            alt={`Foto ${namaToko}`}
            loading="lazy"
            className="lokasi-foto"
            onError={() => setGagalFoto(data?.foto_toko ?? null)}
          />
        ) : null}
        <h2>{namaToko}</h2>
        {data?.alamat ? <p>{data.alamat}</p> : null}
        {data?.jam_buka ? <p>{data.jam_buka}</p> : null}
        {data?.wilayah_antar ? <p>Antar ke {data.wilayah_antar}</p> : null}
        <div className="lokasi-tautan">
          {koordinat ? (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${koordinat.lintang},${koordinat.bujur}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Buka di Google Maps
            </a>
          ) : null}
          {nomorWa ? (
            <a href={waLink(nomorWa, 'Halo, saya mau tanya barang di toko.')} target="_blank" rel="noopener noreferrer">
              Chat WhatsApp
            </a>
          ) : null}
        </div>
      </div>
    </section>
  )
}
