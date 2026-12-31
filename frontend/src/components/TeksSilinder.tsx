import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { ikutiScroll, jepit } from '../lib/gerak'

export interface PotonganTeks {
  teks: string
  tebal?: boolean
  href?: string
  /** Baris berikutnya dimulai setelah potongan ini. */
  gantiBaris?: boolean
}

interface Kata {
  teks: string
  potongan: number
}

interface Baris {
  kata: Kata[]
  /** Baris penutup yang pendek dibiarkan rata kiri, tidak ditarik sampai ujung. */
  penuh: boolean
}

// Sudut (radian) saat baris mulai memudar dan saat hilang di balik silinder.
const MULAI_PUDAR = 0.7
const HILANG = 1.08
/** Baris yang ada di atas titik tengah saat teks berada di posisi awal, dan di bawahnya saat akhir. */
const TEPI = 1.6

/** Pilih pemenggalan baris yang paling rata, supaya jarak antarkata tidak bolong-bolong. */
function susunBaris(kata: Kata[], lebar: number[], spasi: number, maks: number): Baris[] {
  const n = kata.length
  const biaya = new Array<number>(n + 1).fill(Infinity)
  const potong = new Array<number>(n + 1).fill(n)
  const isiBaris = new Array<number>(n + 1).fill(0)
  biaya[n] = 0
  for (let i = n - 1; i >= 0; i--) {
    let isi = -spasi
    for (let j = i; j < n; j++) {
      isi += lebar[j] + spasi
      if (isi > maks && j > i) break
      const penuh = Math.min(1, isi / maks)
      // Baris terakhir boleh pendek, asal tidak tinggal satu kata.
      const sisa = j === n - 1 ? Math.max(0, 0.5 - penuh) : 1 - penuh
      const nilai = sisa * sisa + biaya[j + 1]
      if (nilai < biaya[i]) {
        biaya[i] = nilai
        potong[i] = j + 1
        isiBaris[i] = penuh
      }
    }
  }
  const baris: Baris[] = []
  for (let i = 0; i < n; i = potong[i]) {
    baris.push({ kata: kata.slice(i, potong[i]), penuh: potong[i] < n || isiBaris[i] > 0.76 })
  }
  return baris
}

/** Gabungkan lagi kata sebaris yang berasal dari potongan yang sama, supaya satu tautan tetap satu. */
function gabung(kata: Kata[]): Kata[] {
  const hasil: Kata[] = []
  for (const k of kata) {
    const akhir = hasil.at(-1)
    if (akhir?.potongan === k.potongan) akhir.teks += ` ${k.teks}`
    else hasil.push({ ...k })
  }
  return hasil
}

export function IsiPotongan({ potongan, teks }: { potongan: PotonganTeks; teks: string }) {
  const isi = potongan.tebal ? <strong>{teks}</strong> : teks
  return potongan.href ? (
    <a href={potongan.href} target="_blank" rel="noopener noreferrer">
      {isi}
    </a>
  ) : (
    isi
  )
}

/** Paragraf yang menempel di silinder dan berputar mengikuti scroll selama `lintasan` lewat di layar. */
export function TeksSilinder({
  isi,
  lintasan,
}: {
  isi: PotonganTeks[]
  lintasan: RefObject<HTMLElement | null>
}) {
  const kotak = useRef<HTMLParagraphElement>(null)
  const ukur = useRef<HTMLSpanElement>(null)
  const posisi = useRef<number | null>(null)
  const [baris, setBaris] = useState<Baris[]>([])

  const kata = useMemo(
    () =>
      isi.flatMap((p, potongan) =>
        p.teks
          .split(' ')
          .filter(Boolean)
          .map((teks) => ({ teks, potongan })),
      ),
    [isi],
  )

  useLayoutEffect(() => {
    const el = kotak.current
    const alat = ukur.current
    if (!el || !alat) return
    let batal = false
    const hitung = () => {
      if (batal) return
      const lebar = [...alat.children].map((k) => k.getBoundingClientRect().width)
      const spasi = parseFloat(getComputedStyle(el).fontSize) * 0.26
      const hasil: Baris[] = []
      let mulai = 0
      kata.forEach((k, i) => {
        const habis = i === kata.length - 1
        if (!habis && !(isi[k.potongan].gantiBaris && kata[i + 1].potongan !== k.potongan)) return
        hasil.push(...susunBaris(kata.slice(mulai, i + 1), lebar.slice(mulai, i + 1), spasi, el.clientWidth))
        mulai = i + 1
      })
      setBaris(hasil)
    }
    hitung()
    const pengamat = new ResizeObserver(hitung)
    pengamat.observe(el)
    void document.fonts.ready.then(hitung)
    return () => {
      batal = true
      pengamat.disconnect()
    }
  }, [kata, isi])

  useEffect(() => {
    const el = kotak.current
    const jalur = lintasan.current
    if (!el || !jalur || baris.length === 0) return
    const elemen = [...el.querySelectorAll<HTMLElement>('.silinder-baris')]
    const gaya = getComputedStyle(el)
    const langkah = parseFloat(gaya.getPropertyValue('--silinder-langkah'))
    const jari = elemen[0].offsetHeight / langkah
    el.style.perspective = `${jari * 2.42}px`

    const awal = Math.min(TEPI, (baris.length - 1) / 2)
    const akhir = baris.length - 1 - awal

    return ikutiScroll(
      () => {
        const jarak = jalur.offsetHeight - window.innerHeight
        const maju = jarak > 0 ? -jalur.getBoundingClientRect().top / jarak : 0
        return awal + (akhir - awal) * jepit(maju)
      },
      (p) => {
        posisi.current = p
        elemen.forEach((b, i) => {
          const sudut = (p - i) * langkah
          const terang = jepit((HILANG - Math.abs(sudut)) / (HILANG - MULAI_PUDAR))
          b.style.transform = `translateZ(${-jari}px) rotateX(${sudut}rad) translateZ(${jari}px)`
          b.style.opacity = String(terang)
          b.style.pointerEvents = terang > 0.4 ? '' : 'none'
        })
      },
      // Pertama kali tampil, teks berputar masuk dari bawah.
      posisi.current ?? awal - 4,
    )
  }, [baris, lintasan])

  return (
    <p ref={kotak} className="silinder">
      <span ref={ukur} className="silinder-ukur" aria-hidden="true">
        {kata.map((k, i) => (
          <span key={i}>{isi[k.potongan].tebal ? <strong>{k.teks}</strong> : k.teks}</span>
        ))}
      </span>
      {baris.map((b, i) => (
        <span key={i} className="silinder-baris" data-penuh={b.penuh}>
          {gabung(b.kata).map((k) => (
            <Fragment key={k.potongan}>
              <IsiPotongan potongan={isi[k.potongan]} teks={k.teks} />{' '}
            </Fragment>
          ))}
        </span>
      ))}
    </p>
  )
}
