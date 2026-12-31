/** Batasi nilai ke rentang 0 sampai 1. */
export function jepit(n: number): number {
  return Math.min(1, Math.max(0, n))
}

/** Percepat di awal, perlambat di akhir. */
export function halus(n: number): number {
  const t = jepit(n)
  return t * t * (3 - 2 * t)
}

export function tanpaGerak(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Panggil `gambar` dengan nilai yang mengejar `sasaran()` secara halus setiap kali halaman digulir.
 * Berhenti sendiri saat nilainya sudah sampai. Mengembalikan fungsi untuk melepasnya.
 */
export function ikutiScroll(sasaran: () => number, gambar: (nilai: number) => void, mulaiDari?: number): () => void {
  let nilai = mulaiDari ?? sasaran()
  let bingkai = 0
  let waktu = 0
  const jalan = (kini: number) => {
    const selang = waktu ? Math.min(0.05, (kini - waktu) / 1000) : 1 / 60
    waktu = kini
    const tuju = sasaran()
    nilai += (tuju - nilai) * (1 - Math.exp(-selang * 8))
    const sampai = Math.abs(tuju - nilai) < 0.0005
    if (sampai) nilai = tuju
    gambar(nilai)
    if (sampai) {
      bingkai = 0
      waktu = 0
    } else bingkai = requestAnimationFrame(jalan)
  }
  const mulai = () => {
    if (!bingkai) bingkai = requestAnimationFrame(jalan)
  }
  gambar(nilai)
  mulai()
  window.addEventListener('scroll', mulai, { passive: true })
  window.addEventListener('resize', mulai)
  return () => {
    cancelAnimationFrame(bingkai)
    window.removeEventListener('scroll', mulai)
    window.removeEventListener('resize', mulai)
  }
}

const gelapDiNavbar = new Set<Element>()

/** Selama `el` yang gelap lewat di balik navbar, navbar memakai teks terang. */
export function pantauGelap(el: Element): () => void {
  let pengamat: IntersectionObserver | undefined
  const catat = (kena: boolean) => {
    if (kena) gelapDiNavbar.add(el)
    else gelapDiNavbar.delete(el)
    // Di layar lebar peta hanya mengisi sisi kiri, jadi tombol tema di pojok kanan tetap di atas warna halaman.
    const kiri = [...gelapDiNavbar].every((e) => e.matches('.peta'))
    if (gelapDiNavbar.size > 0) document.documentElement.dataset.heroGelap = kiri ? 'kiri' : 'penuh'
    else delete document.documentElement.dataset.heroGelap
  }
  const pasang = () => {
    pengamat?.disconnect()
    // Garis setinggi 2px tepat di tengah navbar.
    pengamat = new IntersectionObserver(([e]) => catat(e.isIntersecting), {
      rootMargin: `-46px 0px ${-Math.max(0, window.innerHeight - 48)}px 0px`,
    })
    pengamat.observe(el)
  }
  pasang()
  window.addEventListener('resize', pasang)
  return () => {
    window.removeEventListener('resize', pasang)
    pengamat?.disconnect()
    catat(false)
  }
}
