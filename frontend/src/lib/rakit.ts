/**
 * Pembuka halaman depan: kawanan kursor menyusun halaman di depan pengunjung.
 *
 * Terinspirasi "Swarm" karya Joel Califa (https://califa.github.io/swarm-site/). Kodenya ditulis sendiri.
 * Isi halaman tidak disalin atau diubah. Elemen asli hanya disembunyikan lewat atribut `data-antre`,
 * lalu dibuka dengan `clip-path`, jadi React tetap bebas memperbarui halaman kapan saja.
 */

type Jenis = 'teks' | 'kotak' | 'kartu'
type Mode = 'panah' | 'silang' | 'ketik'
type Langkah = Generator<undefined, void, number>

interface Tugas {
  el: HTMLElement
  jenis: Jenis
  status: 'antre' | 'jalan' | 'jadi'
  /** Kotak dan gambarnya sudah jadi, jadi kartu lain boleh menggandakannya. */
  contoh: boolean
}

interface Kursor {
  el: HTMLElement
  /** Posisi yang dituju oleh pekerjaannya. Boleh patah, karena yang digambar `lukisan`. */
  x: number
  y: number
  lukisan: Titik
  laju: Titik
  /** Selisih lukisan dari tujuan. Selalu dipegas balik ke nol. */
  selisih: Titik
  lajuSelisih: Titik
  lalu: Titik
  lajuLalu: Titik
  pusat: Titik | null
  atas: number | null
  putar: number
  terang: number
  mode: Mode
  kerja: Langkah | null
  tugas: Tugas | null
  senggang: number
}

interface Titik {
  x: number
  y: number
}

/** Video hero sengaja tidak ada di sini. Urutan tidak penting, yang terlihat dikerjakan dari atas. */
const SASARAN: [Jenis, string][] = [
  ['kotak', '.navbar-kotak'],
  ['kotak', '.navbar-tema'],
  ['teks', '.silinder-baris'],
  ['teks', '#katalog h2'],
  ['kotak', '#katalog .baris-kelompok > .btn'],
  ['teks', '#katalog .tab-kelompok'],
  ['kartu', '#katalog [data-kartu]'],
  ['kotak', '#katalog [data-lagi]'],
  ['kotak', '.cara-kartu[data-ke="1"]'],
  ['teks', '.cara-kartu :is(h3, p)'],
  ['kotak', '.cara-panggung > .morf'],
  ['kotak', '.peta'],
  ['kotak', '.lokasi-foto'],
  ['teks', '.lokasi-teks :is(h2, p, a)'],
  ['kotak', '.etalase-footer .grid > :first-child > :first-child'],
  ['teks', '.etalase-footer :is(p, li, .uppercase)'],
  ['teks', '.etalase-footer .flex-col > *'],
  ['kotak', '.tombol-wa'],
]

const WARNA = ['#f2542d', '#2f8cff', '#12b76a', '#8b5cf6', '#f79009', '#ee46bc', '#06aed4', '#fdb022']
const PANAH = 'M1.5 1.2 17.6 8.1c.9.4.8 1.7-.1 2l-6.3 1.9a1.2 1.2 0 0 0-.8.8l-2 6.3c-.3.9-1.6 1-2 .1z'

/** Tombol untuk menggulir dan pintasan browser, bukan tanda orang mau memakai halaman. */
const TOMBOL_GULIR = new Set(
  ['Shift', 'Control', 'Alt', 'Meta', ' ', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'],
)

const jepit = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
/** Lintasan "minimum jerk": pola gerak tangan orang saat meraih sesuatu. */
const luwes = (t: number) => t * t * t * (10 + t * (6 * t - 15))
const titik = (x = 0, y = 0): Titik => ({ x, y })

function buat(kelas: string, induk: HTMLElement): HTMLElement {
  const el = document.createElement('div')
  el.className = kelas
  induk.append(el)
  return el
}

/** Posisi tiap huruf (atau kata, untuk teks panjang) sebagai bagian 0..1 dari kotak elemennya. */
function bacaHuruf(el: HTMLElement) {
  const kotak = el.getBoundingClientRect()
  const hasil: { kiri: number; x: number; atas: number; bawah: number; baris: number }[] = []
  if (!kotak.width || !kotak.height) return hasil
  const perKata = (el.textContent?.length ?? 0) > 70
  const jalan = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const rentang = document.createRange()
  let baris = 0
  while (jalan.nextNode()) {
    const teks = jalan.currentNode.textContent ?? ''
    for (const cocok of teks.matchAll(perKata ? /\S+\s*/g : /\S\s*/gu)) {
      rentang.setStart(jalan.currentNode, cocok.index)
      rentang.setEnd(jalan.currentNode, cocok.index + cocok[0].trimEnd().length)
      const r = [...rentang.getClientRects()].at(-1)
      if (!r?.width) continue
      const huruf = {
        kiri: (r.left - kotak.left) / kotak.width,
        x: (r.right - kotak.left) / kotak.width,
        atas: (r.top - kotak.top) / kotak.height,
        bawah: (r.bottom - kotak.top) / kotak.height,
        baris,
      }
      const lalu = hasil.at(-1)
      if (lalu && huruf.atas > lalu.atas + (lalu.bawah - lalu.atas) * 0.6) huruf.baris = ++baris
      else if (lalu) huruf.kiri = lalu.x
      hasil.push(huruf)
    }
  }
  return hasil
}

export function mulaiRakit(): void {
  const akar = document.documentElement
  const lapisan = buat('rakit', document.body)
  lapisan.setAttribute('aria-hidden', 'true')

  const jumlah = window.innerWidth < 768 ? 9 : 16
  const kawanan: Kursor[] = Array.from({ length: jumlah }, (_, i) => {
    const el = buat('rakit-kursor', lapisan)
    el.style.color = WARNA[i % WARNA.length]
    el.innerHTML =
      `<svg viewBox="0 0 20 21" data-untuk="panah"><path d="${PANAH}" fill="currentColor" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>` +
      '<svg viewBox="0 0 20 20" data-untuk="silang"><path d="M10 1v18M1 10h18" stroke="#fff" stroke-width="3.4"/><path d="M10 1.6v16.8M1.6 10h16.8" stroke="currentColor" stroke-width="1.6"/></svg>' +
      '<svg viewBox="0 0 20 20" data-untuk="ketik"><path d="M6.5 2H9l1 1 1-1h2.5M6.5 18H9l1-1 1 1h2.5M10 3v14" fill="none" stroke="#fff" stroke-width="3.6"/><path d="M6.5 2H9l1 1 1-1h2.5M6.5 18H9l1-1 1 1h2.5M10 3v14" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>'
    const sudut = (i / jumlah) * Math.PI * 2
    const jauh = Math.hypot(window.innerWidth, window.innerHeight) * 0.6
    const x = window.innerWidth / 2 + Math.cos(sudut) * jauh
    const y = window.innerHeight / 2 + Math.sin(sudut) * jauh
    return {
      el,
      x,
      y,
      lukisan: titik(x, y),
      laju: titik(),
      selisih: titik(),
      lajuSelisih: titik(),
      lalu: titik(x, y),
      lajuLalu: titik(),
      pusat: null,
      atas: null,
      putar: 0,
      terang: 1,
      mode: 'panah',
      kerja: null,
      tugas: null,
      senggang: 0,
    }
  })

  let daftar: Tugas[] = []
  let tahap: 'kumpul' | 'rakit' | 'pamit' = 'kumpul'
  let umur = 0
  let umurTahap = 0
  let cekLagi = 0
  let laju = 1
  let bingkai = 0
  let siaga = 0
  let batasLihat = 0
  let waktuLalu = 0
  let gulirLalu = window.scrollY
  let tetikus: Titik | null = null
  let usai = false

  // ---------------------------------------------------------------- elemen

  const beres = (t: Tugas) => {
    t.status = 'jadi'
    t.contoh = true
    for (const el of [t.el, ...t.el.querySelectorAll<HTMLElement>(':scope > [data-tampak]')]) {
      el.removeAttribute('data-tampak')
      for (const sifat of ['clip-path', 'translate', 'z-index', 'transition']) el.style.removeProperty(sifat)
    }
    t.el.removeAttribute('data-antre')
  }

  const siapkan = () => {
    const sudah = new Set<Element>()
    for (const [jenis, pilih] of SASARAN) {
      for (const el of document.querySelectorAll<HTMLElement>(`.etalase ${pilih}`)) {
        if (sudah.has(el)) continue
        sudah.add(el)
        el.dataset.antre = jenis
        daftar.push({ el, jenis, status: 'antre', contoh: false })
      }
    }
    akar.dataset.rakit = 'jalan'
  }

  /** null: belum waktunya. false: tidak akan terlihat, langsung tampilkan. */
  const terlihat = (el: HTMLElement): DOMRect | null | false => {
    const r = el.getBoundingClientRect()
    if (el.getClientRects().length === 0) return false
    // Terlewat karena digulir cepat. Orang yang balik ke atas mencari barang, bukan menonton lagi.
    if (r.bottom < -40) return false
    if (!r.width || r.bottom < 8 || r.top > batasLihat) return null
    if (r.left >= window.innerWidth - 4 || r.right <= 4) return false
    // Baris teks hero yang sedang di balik silinder dikerjakan saat sudah berputar ke depan.
    if (el.classList.contains('silinder-baris') && Number(el.style.opacity) < 0.3) return null
    return r
  }

  /** Sudah digulir keluar layar atau dicabut React: tidak perlu diselesaikan pelan-pelan. */
  const lewat = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return !el.isConnected || r.bottom < 0 || r.top > window.innerHeight
  }

  // ---------------------------------------------------------------- gerakan kursor

  function* gerak(k: Kursor, tujuan: () => Titik): Langkah {
    // Dihitung dari tujuannya, supaya kursor yang sedang terbang ikut bergeser saat halaman digulir.
    const akhir = tujuan()
    const dx = k.lukisan.x - akhir.x
    const dy = k.lukisan.y - akhir.y
    const lama = jepit(0.22 + Math.hypot(dx, dy) / 1900, 0.24, 0.75)
    const lengkung = (Math.random() - 0.5) * 0.3
    for (let t = 0; t < lama; t += yield) {
      const e = luwes(t / lama)
      const a = tujuan()
      const busur = Math.sin(e * Math.PI) * lengkung
      k.x = a.x + dx * (1 - e) + dy * busur
      k.y = a.y + dy * (1 - e) - dx * busur
    }
    Object.assign(k, tujuan())
  }

  function* tunggu(lama: number): Langkah {
    for (let t = 0; t < lama; t += yield);
  }

  // ---------------------------------------------------------------- kotak seleksi

  const buatGaris = (berlabel: boolean) => {
    const el = buat('rakit-garis', lapisan)
    el.innerHTML = '<i></i><i></i><i></i><i></i>' + (berlabel ? '<b></b>' : '')
    const label = el.querySelector('b')
    let lebar = -1
    let tinggi = -1
    return {
      pasang(x: number, y: number, w: number, h: number) {
        el.style.transform = `translate(${x}px, ${y}px)`
        // Ukuran hanya ditulis kalau berubah, karena memaksa browser menata ulang.
        if (Math.abs(w - lebar) < 0.1 && Math.abs(h - tinggi) < 0.1) return
        lebar = w
        tinggi = h
        el.style.width = `${w}px`
        el.style.height = `${h}px`
        if (label) label.textContent = `${Math.round(w)} × ${Math.round(h)}`
      },
      lepas() {
        el.dataset.lepas = ''
        window.setTimeout(() => el.remove(), 260)
      },
    }
  }

  // ---------------------------------------------------------------- pekerjaan

  function* ketik(k: Kursor, el: HTMLElement, lamaMaks: number, buka: () => void): Langkah {
    const huruf = bacaHuruf(el)
    if (!huruf.length) {
      buka()
      return
    }
    const barisAkhir = huruf[huruf.length - 1].baris
    k.mode = 'ketik'
    yield* gerak(k, () => {
      const r = el.getBoundingClientRect()
      return { x: r.left + huruf[0].kiri * r.width + 3, y: r.top + ((huruf[0].atas + huruf[0].bawah) / 2) * r.height }
    })
    const garis = buatGaris(false)
    const lama = jepit(huruf.length * 0.026, 0.12, lamaMaks)
    try {
      for (let t = 0; t < lama; t += yield) {
        const maju = (t / lama) * huruf.length
        const h = huruf[Math.min(huruf.length - 1, Math.floor(maju))]
        const tepi = h.kiri + (h.x - h.kiri) * (maju % 1)
        const x = (tepi * 100).toFixed(2)
        const atas = h.baris === 0 ? -30 : h.atas * 100
        const bawah = h.baris === barisAkhir ? 130 : h.bawah * 100
        el.style.clipPath = `polygon(-4% -30%, 104% -30%, 104% ${atas}%, ${x}% ${atas}%, ${x}% ${bawah}%, -4% ${bawah}%)`
        if (t === 0) buka()
        const r = el.getBoundingClientRect()
        k.x = r.left + tepi * r.width + 3
        k.y = r.top + ((h.atas + h.bawah) / 2) * r.height
        garis.pasang(r.left - 4, r.top - 2, r.width + 8, r.height + 4)
      }
      el.style.removeProperty('clip-path')
    } finally {
      garis.lepas()
      k.mode = 'panah'
    }
  }

  function* sapu(el: HTMLElement, lama: number, buka: () => void): Langkah {
    for (let t = 0; t < lama; t += yield) {
      el.style.clipPath = `inset(-2% -2% ${(1 - luwes(t / lama)) * 102 - 2}% -2%)`
      if (t === 0) buka()
    }
    el.style.removeProperty('clip-path')
  }

  function* gambarKotak(k: Kursor, el: HTMLElement, buka: () => void): Langkah {
    const batas = () => {
      const r = el.getBoundingClientRect()
      const x = Math.max(r.left, 2)
      const y = Math.max(r.top, 2)
      return { x, y, w: Math.min(r.right, window.innerWidth - 2) - x, h: Math.min(r.bottom, window.innerHeight - 2) - y }
    }
    k.mode = 'silang'
    yield* gerak(k, batas)
    const garis = buatGaris(true)
    try {
      const { w, h } = batas()
      const lama = jepit(0.22 + Math.hypot(w, h) / 2600, 0.24, 0.6)
      for (let t = 0; t < lama; t += yield) {
        const b = batas()
        const e = luwes(t / lama)
        garis.pasang(b.x, b.y, b.w * e, b.h * e)
        k.x = b.x + b.w * e
        k.y = b.y + b.h * e
      }
      k.mode = 'panah'
      for (const jalan = sapu(el, 0.24, buka); ; ) {
        const b = batas()
        garis.pasang(b.x, b.y, b.w, b.h)
        if (jalan.next(yield).done) break
      }
    } finally {
      garis.lepas()
      k.mode = 'panah'
    }
  }

  const bukaAnak = (el: Element) => el.setAttribute('data-tampak', '')

  function* ketikIsiKartu(k: Kursor, kartu: HTMLElement): Langkah {
    for (const anak of [...kartu.children].slice(1) as HTMLElement[]) {
      yield* ketik(k, anak, 0.26, () => bukaAnak(anak))
    }
  }

  function* kerjakanKartu(k: Kursor, t: Tugas): Langkah {
    const kartu = t.el
    const gambar = kartu.children[0] as HTMLElement
    const pusat = (el: HTMLElement): Titik => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.42 }
    }
    // Kartu yang sudah jadi digandakan lalu ditarik ke tempatnya. Kalau belum ada, digambar dari nol.
    const induk = daftar
      .filter((d) => d.jenis === 'kartu' && d.contoh && d.el.isConnected)
      .map((d) => ({ el: d.el, r: d.el.getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > 60 && r.top < window.innerHeight - 60)
      .map((d) => ({ ...d, jarak: Math.hypot(pusat(d.el).x - pusat(kartu).x, pusat(d.el).y - pusat(kartu).y) }))
      .sort((a, b) => a.jarak - b.jarak)[0]?.el
    if (!induk) {
      yield* gambarKotak(k, kartu, () => (kartu.dataset.antre = 'isi'))
      yield* sapu(gambar, 0.2, () => bukaAnak(gambar))
      t.contoh = true
      yield* ketikIsiKartu(k, kartu)
      return
    }
    yield* gerak(k, () => pusat(induk))
    const garis = buatGaris(true)
    try {
      kartu.style.transition = 'none'
      kartu.style.zIndex = '5'
      const lama = 0.5
      for (let s = 0; s < lama; s += yield) {
        kartu.style.translate = 'none'
        const a = induk.getBoundingClientRect()
        const b = kartu.getBoundingClientRect()
        const sisa = 1 - luwes(s / lama)
        const dx = (a.left - b.left) * sisa
        const dy = (a.top - b.top) * sisa
        kartu.style.translate = `${dx}px ${dy}px`
        if (s === 0) {
          bukaAnak(gambar)
          kartu.dataset.antre = 'isi'
        }
        garis.pasang(b.left + dx, b.top + dy, b.width, b.height)
        k.x = b.left + dx + b.width * 0.5
        k.y = b.top + dy + b.height * 0.42
      }
      kartu.style.removeProperty('translate')
      kartu.style.removeProperty('z-index')
    } finally {
      garis.lepas()
    }
    yield* ketikIsiKartu(k, kartu)
  }

  function* kerjakan(k: Kursor, t: Tugas): Langkah {
    const buka = () => t.el.removeAttribute('data-antre')
    if (t.jenis === 'teks') yield* ketik(k, t.el, 0.9, buka)
    else if (t.jenis === 'kotak') yield* gambarKotak(k, t.el, buka)
    else yield* kerjakanKartu(k, t)
    yield* tunggu(0.04)
  }

  // ---------------------------------------------------------------- pembagian tugas

  const jauhDari = (k: Kursor, r: DOMRect) => Math.hypot(k.lukisan.x - r.left, k.lukisan.y - r.top)

  const bagiTugas = () => {
    const siap: { t: Tugas; r: DOMRect }[] = []
    let sisa = 0
    const adaContoh = daftar.some((d) => d.jenis === 'kartu' && d.contoh)
    const halaman = document.documentElement
    const mentok = window.scrollY + window.innerHeight >= halaman.scrollHeight - 4
    batasLihat = window.innerHeight * (mentok ? 1 : 0.94)
    for (const t of daftar) {
      if (t.status === 'jadi') continue
      if (!t.el.isConnected) {
        t.status = 'jadi'
        continue
      }
      sisa++
      if (t.status === 'jalan' || t.el.parentElement?.closest('[data-antre]')) continue
      const r = terlihat(t.el)
      if (r === false) beres(t)
      else if (r) siap.push({ t, r })
    }
    siap.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
    laju = 1 + jepit(siap.length / 14, 0, 1.4) + jepit(Math.abs(window.scrollY - gulirLalu) / 260, 0, 1.4)
    gulirLalu = window.scrollY

    let kartuPertama = !adaContoh
    for (const { t, r } of siap) {
      // Kartu lain menunggu satu contoh dulu, karena mereka salinannya.
      if (t.jenis === 'kartu' && !adaContoh) {
        if (!kartuPertama || daftar.some((d) => d.jenis === 'kartu' && d.status === 'jalan')) continue
        kartuPertama = false
      }
      const k = kawanan
        .filter((c) => !c.kerja)
        .sort((a, b) => jauhDari(a, r) - jauhDari(b, r))[0]
      if (!k) break
      t.status = 'jalan'
      k.tugas = t
      k.kerja = kerjakan(k, t)
    }
    return sisa
  }

  // ---------------------------------------------------------------- perulangan gambar

  const melayang = (k: Kursor, i: number) => {
    const kumpul = tahap === 'kumpul'
    const jari =
      (kumpul ? Math.min(window.innerWidth, window.innerHeight) * 0.17 : 74) * (1 + 0.16 * Math.sin(umur * 2.1 + i * 2.4))
    const sudut = (i / kawanan.length) * Math.PI * 2 + umur * 2.1 + 0.3 * Math.sin(umur * 1.3 + i * 1.7)
    k.x = k.pusat!.x + Math.cos(sudut) * jari
    k.y = k.pusat!.y + Math.sin(sudut) * jari
  }

  /** Pusat kawanan mengejar tetikus. Tiap kursor telatnya beda, jadi mereka terulur seperti kawanan. */
  const geserPusat = (k: Kursor, i: number, dt: number) => {
    const tengah =
      tahap === 'kumpul' || !tetikus
        ? titik(window.innerWidth / 2, window.innerHeight * (tahap === 'kumpul' ? 0.5 : 0.6))
        : tetikus
    k.pusat ??= { ...tengah }
    const tarik = 1 - Math.exp(-dt * (3 + (i % 5)))
    k.pusat.x += (tengah.x - k.pusat.x) * tarik
    k.pusat.y += (tengah.y - k.pusat.y) * tarik
  }

  /**
   * Kalau tujuan tiba-tiba berubah (pindah baris, ganti tugas), lukisan meneruskan posisi dan kecepatan
   * terakhirnya, lalu selisihnya dipegas ke nol. Tanpa perubahan, lukisan persis di tujuan tanpa telat.
   */
  const haluskan = (k: Kursor, dt: number, kuat: number) => {
    const baru = titik((k.x - k.lalu.x) / dt, (k.y - k.lalu.y) / dt)
    const patah = Math.hypot(baru.x - k.lajuLalu.x, baru.y - k.lajuLalu.y)
    if (patah > 260) {
      // Loncatan posisi bukan kecepatan. Anggap tujuan barunya diam dulu.
      if (patah * dt > 14) Object.assign(baru, titik())
      for (const s of ['x', 'y'] as const) {
        k.selisih[s] = k.lukisan[s] - (k[s] - baru[s] * dt)
        k.lajuSelisih[s] = k.laju[s] - baru[s]
      }
    }
    const redam = Math.exp(-kuat * dt)
    for (const s of ['x', 'y'] as const) {
      const a = k.lajuSelisih[s] + kuat * k.selisih[s]
      k.selisih[s] = (k.selisih[s] + a * dt) * redam
      k.lajuSelisih[s] = (k.lajuSelisih[s] - kuat * a * dt) * redam
      const lukisan = k[s] + k.selisih[s]
      k.laju[s] = (lukisan - k.lukisan[s]) / dt
      k.lukisan[s] = lukisan
      k.lalu[s] = k[s]
      k.lajuLalu[s] = baru[s]
    }
  }

  const lukis = (kini: number) => {
    bingkai = 0
    const dt = waktuLalu ? jepit((kini - waktuLalu) / 1000, 0.002, 0.05) : 1 / 60
    waktuLalu = kini
    umur += dt
    umurTahap += dt

    if (tahap === 'kumpul') {
      // Berputar sampai halaman siap: huruf termuat dan katalog sudah datang.
      const adaTeks = document.querySelector('.silinder-baris') !== null
      const adaKatalog = document.querySelector('#katalog [data-kartu]') !== null
      if (umur > 1.1 && adaTeks && document.fonts.status === 'loaded' && (adaKatalog || umur > 3)) {
        siapkan()
        tahap = 'rakit'
        umurTahap = 0
      } else if (umur > 7) return tuntaskan()
    }

    if (tahap === 'rakit') {
      cekLagi -= dt
      if (cekLagi <= 0) {
        cekLagi = 0.08
        if (bagiTugas() === 0) {
          tahap = 'pamit'
          umurTahap = 0
        }
      }
    }
    if (tahap === 'pamit' && umurTahap > 1.6) return tuntaskan()

    siaga -= dt
    let sibuk = tahap !== 'rakit' || siaga > 0
    kawanan.forEach((k, i) => {
      geserPusat(k, i, dt)
      const bekerja = k.kerja !== null
      if (k.kerja && k.tugas) {
        k.senggang = 0
        k.putar *= Math.exp(-dt * 14)
        // Halaman digulir: kursor yang bekerja ikut bergeser bersama elemennya.
        const atas = k.tugas.el.parentElement?.getBoundingClientRect().top ?? 0
        const geser = k.atas === null ? 0 : atas - k.atas
        k.atas = atas
        k.lalu.y += geser
        k.lukisan.y += geser
        if (lewat(k.tugas.el) || k.kerja.next(dt * laju).done) {
          k.kerja.return()
          beres(k.tugas)
          k.kerja = null
          k.tugas = null
          k.atas = null
        }
      } else {
        k.senggang += dt
        k.mode = 'panah'
        melayang(k, i)
      }
      haluskan(k, dt, bekerja ? 24 : 5 + (i % 4))
      if (!bekerja && Math.hypot(k.laju.x, k.laju.y) > 40) {
        const arah = Math.atan2(k.laju.y, k.laju.x) + Math.PI * 0.75
        k.putar += Math.atan2(Math.sin(arah - k.putar), Math.cos(arah - k.putar)) * (1 - Math.exp(-dt * 9))
      }
      // Yang menganggur menghilang, supaya tidak mengganggu orang yang sedang melihat barang.
      const redup = tahap === 'kumpul' ? false : tahap === 'pamit' ? umurTahap > 1.1 : k.senggang > 0.9
      k.terang += ((redup ? 0 : 1) - k.terang) * (1 - Math.exp(-dt * 9))
      if (k.terang > 0.02) sibuk = true
      k.el.dataset.mode = k.mode
      k.el.style.opacity = k.terang.toFixed(3)
      k.el.style.transform = `translate(${k.lukisan.x}px, ${k.lukisan.y}px) rotate(${k.mode === 'panah' ? k.putar : 0}rad)`
    })
    if (sibuk) bangun()
    else waktuLalu = 0
  }

  const aman = (kini: number) => {
    try {
      lukis(kini)
    } catch (galat) {
      // Pembuka tidak boleh pernah menahan isi halaman.
      console.error(galat)
      tuntaskan()
    }
  }
  const bangun = () => {
    if (!usai && !bingkai) bingkai = requestAnimationFrame(aman)
  }
  // Setelah digulir tetap berjaga sebentar, karena teks silinder dan kartu masih bergerak menyusul.
  const digulir = () => {
    siaga = 1.2
    bangun()
  }

  // ---------------------------------------------------------------- selesai

  const catatTetikus = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') tetikus = { x: e.clientX, y: e.clientY }
  }
  const ditekan = (e: KeyboardEvent) => {
    if (!TOMBOL_GULIR.has(e.key)) tuntaskan()
  }
  const tuntaskan = () => {
    if (usai) return
    usai = true
    cancelAnimationFrame(bingkai)
    for (const k of kawanan) k.kerja?.return()
    for (const t of daftar) beres(t)
    daftar = []
    delete akar.dataset.rakit
    lapisan.dataset.lepas = ''
    window.setTimeout(() => lapisan.remove(), 300)
    window.removeEventListener('scroll', digulir, true)
    window.removeEventListener('resize', digulir)
    window.removeEventListener('pointermove', catatTetikus)
    window.removeEventListener('click', tuntaskan, true)
    window.removeEventListener('keydown', ditekan, true)
  }
  window.addEventListener('scroll', digulir, { capture: true, passive: true })
  window.addEventListener('resize', digulir)
  window.addEventListener('pointermove', catatTetikus, { passive: true })
  // Klik atau tombol selain gulir berarti orangnya sudah mau memakai halaman: tampilkan semuanya.
  window.addEventListener('click', tuntaskan, true)
  window.addEventListener('keydown', ditekan, true)
  bangun()
}
