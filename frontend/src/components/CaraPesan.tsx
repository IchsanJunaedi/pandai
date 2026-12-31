import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { rupiah, waLink } from '../lib/format'
import { halus, ikutiScroll, jepit, pantauGelap, tanpaGerak } from '../lib/gerak'
import type { ProdukPublik } from '../lib/types'

const LANGKAH = [
  {
    judul: 'Sebut barangnya di WhatsApp',
    isi: 'Ketik seperti biasa. Singkatan dan salah ketik tetap dimengerti.',
  },
  {
    judul: 'Cek totalnya, balas SETUJU',
    isi: 'Rincian dan total harga dikirim dulu. Pembayaran baru setelah Anda setuju.',
  },
  {
    judul: 'Diantar, atau ambil sendiri',
    isi: 'Dikirim armada toko ke lokasi proyek, atau disiapkan untuk diambil di toko.',
  },
] as const

// Contoh pesanan memakai barang dan harga yang memang ada di katalog.
const CONTOH = [
  { cocok: /^semen portland/i, jumlah: 10 },
  { cocok: /^besi beton/i, jumlah: 20 },
  { cocok: /^bata merah/i, jumlah: 500 },
]

interface Barang {
  nama: string
  jumlah: string
  subtotal: number
}

function susunContoh(produk: ProdukPublik[] | undefined): Barang[] {
  const ada = (produk ?? []).filter((p) => p.status !== 'habis' && p.harga > 0)
  const dipakai = new Set<number>()
  return CONTOH.flatMap(({ cocok, jumlah }) => {
    const p = ada.find((x) => cocok.test(x.nama) && !dipakai.has(x.id)) ?? ada.find((x) => !dipakai.has(x.id))
    if (!p) return []
    dipakai.add(p.id)
    return [{ nama: p.nama, jumlah: `${jumlah} ${p.satuan}`, subtotal: p.harga * jumlah }]
  })
}

const WARNA_BATA = ['#b4573f', '#a34a35', '#c06a4e', '#97412f', '#b96048', '#8c3d2d']

/** Tumpukan bata 27 x 14.4 satuan, sama dengan ukuran muatan di atas truk. */
function TumpukanBata() {
  const baris = 5
  const tinggi = 14.4 / baris
  const lebar = 5.4
  return (
    <svg viewBox="0 0 27 14.4" preserveAspectRatio="none" className="morf-bata">
      <rect width="27" height="14.4" fill="#d9cdbf" />
      {Array.from({ length: baris }, (_, b) =>
        Array.from({ length: 6 }, (_, k) => (
          <rect
            key={`${b}-${k}`}
            x={k * lebar - (b % 2 ? lebar / 2 : 0) + 0.09}
            y={b * tinggi + 0.09}
            width={lebar - 0.18}
            height={tinggi - 0.18}
            fill={WARNA_BATA[(b * 5 + k * 2) % WARNA_BATA.length]}
          />
        )),
      )}
    </svg>
  )
}

function Roda({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 31.6)`}>
      <circle r="3.3" fill="#0d0b0a" />
      <circle r="3.3" fill="none" stroke="#5b5049" strokeWidth="0.35" />
      <g className="morf-roda">
        <circle r="1.75" fill="#d8cbbd" />
        {[0, 72, 144, 216, 288].map((d) => (
          <circle key={d} r="0.27" cx="1.05" transform={`rotate(${d})`} fill="#4a403a" />
        ))}
        <circle r="0.45" fill="#4a403a" />
      </g>
    </g>
  )
}

/** Satu benda yang berubah wujud: gelembung chat, lalu nota, lalu muatan bata di atas truk. */
function BendaMorf({ barang, gaya }: { barang: Barang[]; gaya?: CSSProperties }) {
  const total = barang.reduce((n, b) => n + b.subtotal, 0)
  return (
    <div className="morf" style={gaya} aria-hidden="true">
      <svg viewBox="0 0 44 46" className="morf-truk">
        <rect x="1.4" y="29.4" width="33" height="1.3" fill="#3f3630" />
        <rect x="1" y="27.9" width="30.4" height="1.6" rx="0.3" fill="#d8cbbd" />
        <path
          d="M30.6 31.2V16.6q0-1.8 1.8-1.8h4.9q1.5 0 2.1 1.4l2.3 5.5q1.5.5 1.5 2.2v5.8q0 1.5-1.5 1.5z"
          fill="#f3e7da"
        />
        <path d="M33 17h4q.7 0 1 .7l1.9 4.5H33z" fill="#2b2522" />
        <path d="M32.2 16.2v14M39.9 22.6v7.6M32.2 27.4h10.9" fill="none" stroke="#d3c3b3" strokeWidth="0.22" />
        <rect x="33" y="24.2" width="2.1" height="0.5" rx="0.25" fill="#a8988a" />
        <rect x="40.4" y="19.4" width="0.7" height="2.4" rx="0.3" fill="#2b2522" />
        <rect x="41.7" y="25" width="1.5" height="1.9" rx="0.5" fill="#ffcf8a" />
        <Roda x={7} />
        <Roda x={14.4} />
        <Roda x={36.6} />
      </svg>
      <div className="morf-badan">
        <TumpukanBata />
        <span className="morf-sapa">Halo, mau pesan</span>
        <span className="morf-nota">Nota pesanan</span>
        {barang.map((b, i) => (
          <span key={b.nama} className="morf-barang" style={{ '--i': i } as CSSProperties}>
            <span className="morf-jumlah">{b.jumlah}</span>
            <span className="morf-nama">{b.nama}</span>
            <span className="morf-harga">{rupiah(b.subtotal)}</span>
          </span>
        ))}
        <span className="morf-total">
          <span>Total</span>
          <span>{rupiah(total)}</span>
        </span>
      </div>
      <span className="morf-setuju">SETUJU</span>
    </div>
  )
}

export function CaraPesan({ produk, nomorWa }: { produk: ProdukPublik[] | undefined; nomorWa: string }) {
  const bagian = useRef<HTMLElement>(null)
  const panggung = useRef<HTMLDivElement>(null)
  const [diam] = useState(tanpaGerak)
  const barang = useMemo(() => susunContoh(produk), [produk])

  useEffect(() => {
    const kartuGelap = panggung.current?.querySelector('[data-ke="3"]')
    return kartuGelap ? pantauGelap(kartuGelap) : undefined
  }, [])

  useEffect(() => {
    const jalur = bagian.current
    const el = panggung.current
    if (!jalur || !el || diam) return
    return ikutiScroll(
      () => {
        const jarak = jalur.offsetHeight - el.offsetHeight
        return jarak > 0 ? jepit(-jalur.getBoundingClientRect().top / jarak) * 2.5 : 0
      },
      (p) => {
        // Tiap kartu diam sebentar supaya sempat dibaca, baru ditimpa kartu berikutnya.
        const geser = [jepit((p - 0.2) / 0.65), jepit((p - 1.2) / 0.65)]
        el.style.setProperty('--k1', geser[0].toFixed(4))
        el.style.setProperty('--k2', geser[1].toFixed(4))
        el.style.setProperty('--a', halus((geser[0] - 0.3) / 0.7).toFixed(4))
        el.style.setProperty('--b', halus((geser[1] - 0.25) / 0.75).toFixed(4))
      },
    )
  }, [diam])

  return (
    <section ref={bagian} id="cara-pesan" className="cara" data-diam={diam}>
      <h2 className="sr-only">Cara pesan</h2>
      <div ref={panggung} className="cara-panggung">
        {LANGKAH.map((l, i) => (
          <article key={l.judul} className="cara-kartu" data-ke={i + 1}>
            <h3>{l.judul}</h3>
            <p>
              {l.isi}
              {i === 0 && nomorWa ? (
                <>
                  {' '}
                  <a href={waLink(nomorWa, 'Halo, saya mau pesan barang.')} target="_blank" rel="noopener noreferrer">
                    Mulai chat
                  </a>
                </>
              ) : null}
            </p>
            {diam ? (
              <BendaMorf barang={barang} gaya={{ '--a': i > 0 ? 1 : 0, '--b': i > 1 ? 1 : 0 } as CSSProperties} />
            ) : null}
          </article>
        ))}
        {diam ? null : <BendaMorf barang={barang} />}
      </div>
      {diam ? null : <div className="pudar" />}
    </section>
  )
}
