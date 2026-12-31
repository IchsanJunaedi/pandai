import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { IsiPotongan, TeksSilinder } from './TeksSilinder'
import type { PotonganTeks } from './TeksSilinder'
import { waLink } from '../lib/format'
import { pantauGelap, tanpaGerak } from '../lib/gerak'
import type { BerandaPublik } from '../lib/types'

const LAYAR_TEGAK = '(max-aspect-ratio: 1/1)'

/** Kalimat pembuka. Bagian akhirnya diganti kalimat penawaran kalau admin mengisinya. */
function susunTeks(namaToko: string, penawaran: string, nomorWa: string): PotonganTeks[] {
  return [
    { teks: 'Mau bangun apa hari ini?', tebal: true, gantiBaris: true },
    { teks: 'Di' },
    { teks: `${namaToko},`, tebal: true },
    { teks: 'semen, besi, cat, sampai paku tinggal' },
    {
      teks: 'sebut lewat WhatsApp.',
      tebal: true,
      href: nomorWa ? waLink(nomorWa, 'Halo, saya mau pesan barang.') : undefined,
    },
    ...(penawaran
      ? [{ teks: penawaran }]
      : [
          { teks: 'Harga dan stoknya langsung dijawab,' },
          { teks: 'totalnya jelas', tebal: true },
          { teks: 'sebelum bayar. Barangnya' },
          { teks: 'kami antar', tebal: true },
          { teks: 'ke lokasi, atau ambil sendiri di toko.' },
        ]),
  ]
}

/** Video tembok bata yang terus tersusun. Dibuat di Blender, awal dan akhirnya menyambung. */
export function HeroToko({ data, namaToko }: { data: BerandaPublik | null; namaToko: string }) {
  const bagian = useRef<HTMLElement>(null)
  const gelap = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [main, setMain] = useState(false)
  // Pengunjung yang mematikan animasi atau menghemat kuota cukup melihat gambar diamnya.
  const [diam] = useState(tanpaGerak)
  const [pakaiVideo] = useState(() => {
    const hemat = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    return !hemat && !diam
  })

  useEffect(() => {
    const el = bagian.current
    if (!el || !gelap.current) return
    const lepasNavbar = pantauGelap(gelap.current)
    const layar = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) video.current?.play().catch(() => undefined)
      else video.current?.pause()
    })
    layar.observe(el)
    return () => {
      lepasNavbar()
      layar.disconnect()
    }
  }, [])

  const nomorWa = data?.nomor_wa?.trim() || ''
  const penawaran = data?.penawaran?.trim() || ''
  const teks = useMemo(() => susunTeks(namaToko, penawaran, nomorWa), [namaToko, penawaran, nomorWa])

  return (
    <section ref={bagian} className="hero-toko" data-diam={diam}>
      <div className="hero-panggung">
        <picture>
          <source media={LAYAR_TEGAK} srcSet="/hero/bata-hp.webp" />
          <img src="/hero/bata.webp" alt="" className="hero-media" fetchPriority="high" />
        </picture>
        {pakaiVideo ? (
          <video
            ref={video}
            className="hero-media hero-video"
            data-main={main}
            autoPlay
            muted
            loop
            playsInline
            disablePictureInPicture
            aria-hidden="true"
            tabIndex={-1}
            onPlaying={() => setMain(true)}
          >
            <source media={LAYAR_TEGAK} src="/hero/bata-hp.mp4" type="video/mp4" />
            <source src="/hero/bata.mp4" type="video/mp4" />
          </video>
        ) : null}
        <div className="hero-teks">
          <h1 className="sr-only">{namaToko}, toko material bangunan</h1>
          {diam ? (
            <p className="hero-teks-diam">
              {teks.map((p, i) => (
                <Fragment key={i}>
                  <IsiPotongan potongan={p} teks={p.teks} />{' '}
                </Fragment>
              ))}
            </p>
          ) : (
            <TeksSilinder isi={teks} lintasan={bagian} />
          )}
        </div>
      </div>
      <div ref={gelap} className="hero-gelap" />
      <div className="pudar" />
    </section>
  )
}
