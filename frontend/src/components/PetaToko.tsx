import { useEffect, useRef, useState } from 'react'
import { halus, ikutiScroll, jepit, pantauGelap, tanpaGerak } from '../lib/gerak'

const JAUH = 9.6
const DEKAT = 15.2

/** Peta yang mendekat ke toko mengikuti scroll. Mesin petanya baru diunduh saat hampir terlihat. */
export function PetaToko({ lintang, bujur, nama }: { lintang: number; bujur: number; nama: string }) {
  const bingkai = useRef<HTMLDivElement>(null)
  const wadah = useRef<HTMLDivElement>(null)
  const [siap, setSiap] = useState(false)

  useEffect(() => (bingkai.current ? pantauGelap(bingkai.current) : undefined), [])

  useEffect(() => {
    const el = wadah.current
    if (!el) return
    let batal = false
    let lepas = () => {}

    const pasang = async () => {
      const [{ Map, setWorkerUrl }, { default: urlPekerja }, { GAYA_PETA }] = await Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
        import('../lib/gayaPeta'),
        import('maplibre-gl/dist/maplibre-gl.css'),
      ])
      if (batal) return
      setWorkerUrl(urlPekerja)
      const peta = new Map({
        container: el,
        style: GAYA_PETA,
        center: [bujur, lintang],
        zoom: JAUH,
        interactive: false,
        attributionControl: { compact: false },
        fadeDuration: 150,
      })
      let berhenti = () => {}
      peta.once('load', () => {
        setSiap(true)
        const diam = tanpaGerak()
        berhenti = ikutiScroll(
          () => {
            if (diam) return 1
            // 0 saat peta baru masuk dari bawah layar, 1 saat sudah di tengah.
            const r = el.getBoundingClientRect()
            const tengah = (window.innerHeight - r.height) / 2
            return jepit((window.innerHeight - r.top) / (window.innerHeight - tengah))
          },
          (n) => {
            const t = halus(n)
            peta.jumpTo({ zoom: JAUH + (DEKAT - JAUH) * t, pitch: 50 * t, bearing: -24 * t })
          },
          diam ? undefined : 0,
        )
      })
      lepas = () => {
        berhenti()
        peta.remove()
      }
    }

    const pengamat = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        pengamat.disconnect()
        // Tanpa WebGL atau internet, bidangnya tetap polos dan tautan Google Maps tetap ada.
        pasang().catch(() => undefined)
      },
      { rootMargin: '600px 0px' },
    )
    pengamat.observe(el)
    return () => {
      batal = true
      pengamat.disconnect()
      lepas()
    }
  }, [lintang, bujur])

  return (
    <div ref={bingkai} className="peta" role="img" aria-label={`Peta lokasi ${nama}`}>
      <div ref={wadah} className="peta-kanvas" data-siap={siap} />
      <span className="peta-titik" aria-hidden="true" />
    </div>
  )
}
