import { tanpaGerak } from './gerak'

const KUNCI = 'pandai.rakit'

/** Hard refresh mengunduh ulang skrip utama secara penuh. Refresh biasa memakai simpanan browser. */
function hardRefresh(alamatSkrip: string): boolean {
  const [halaman] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (halaman?.type !== 'reload') return false
  const skrip = performance.getEntriesByName(alamatSkrip)[0] as PerformanceResourceTiming | undefined
  return Boolean(skrip?.encodedBodySize && skrip.transferSize >= skrip.encodedBodySize)
}

function pertamaKali(): boolean {
  try {
    const pertama = localStorage.getItem(KUNCI) === null
    localStorage.setItem(KUNCI, '1')
    return pertama
  } catch {
    return false
  }
}

/** Putar pembuka di halaman depan pada kunjungan pertama dan hard refresh. `?rakit` memaksanya. */
export function siapkanPembuka(alamatSkrip: string): void {
  if (window.location.pathname !== '/' || tanpaGerak()) return
  const paksa = new URLSearchParams(window.location.search).has('rakit')
  if (![pertamaKali(), hardRefresh(alamatSkrip), paksa].some(Boolean)) return
  const akar = document.documentElement
  akar.dataset.rakit = 'tunggu'
  const batal = () => {
    if (akar.dataset.rakit === 'tunggu') delete akar.dataset.rakit
  }
  window.setTimeout(batal, 9000)
  import('./rakit').then((m) => m.mulaiRakit()).catch(batal)
}
