import { useEffect, useMemo, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import {
  ArrowRight,
  ChevronRight,
  Menu,
  X,
} from '../../components/ikon'
import { CaraPesan } from '../../components/CaraPesan'
import { GambarProduk } from '../../components/GambarProduk'
import { HeroToko } from '../../components/HeroToko'
import { LokasiToko } from '../../components/LokasiToko'
import { Empty, cn } from '../../components/ui'
import { rupiah, waLink } from '../../lib/format'
import { FILTER_KOSONG, GRUP_KATEGORI, gulirKe, saringProduk, statusAman } from '../../lib/katalog'
import type { KonteksToko } from '../../lib/katalog'
import type { ProdukPublik } from '../../lib/types'

const BATAS_AWAL = 24

function teksPesanWa(p: ProdukPublik): string {
  return `Halo, saya mau pesan ${p.nama} (${p.merek})`
}

export function HomePage() {
  const { sumber, filter, setFilter } = useOutletContext<KonteksToko>()
  const { cari, kategori, grup: grupKategori } = filter
  const [drawer, setDrawer] = useState(false)
  // Jumlah yang tampil kembali ke awal setiap kali filter berganti.
  const [tampil, setTampil] = useState({ filter, batas: BATAS_AWAL })
  const batas = tampil.filter === filter ? tampil.batas : BATAS_AWAL

  useEffect(() => {
    if (!drawer) return
    const tutup = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', tutup)
    return () => window.removeEventListener('keydown', tutup)
  }, [drawer])

  const data = sumber.data
  const namaToko = data?.nama_toko || 'TB Sinar Jaya'

  useEffect(() => {
    if (data?.nama_toko) {
      document.title = `${data.nama_toko} — Material Bangunan`
    }
  }, [data?.nama_toko])

  // Tautan seperti /#lokasi. Ditunggu sampai katalog terisi supaya posisinya tepat.
  const { hash } = useLocation()
  const siap = data !== null
  useEffect(() => {
    if (siap && hash) gulirKe(hash.slice(1))
  }, [siap, hash])

  const produkData = data?.produk
  const produkTampil = useMemo(() => saringProduk(produkData, filter), [produkData, filter])

  const grupAktif = GRUP_KATEGORI.find((g) => g.kode === grupKategori) ?? null
  const produkTerpotong = produkTampil.slice(0, batas)
  const adaSisa = produkTampil.length > produkTerpotong.length

  const nomorWa = data?.nomor_wa?.trim() || ''

  function pilihKategori(nilai: string) {
    setFilter({ ...FILTER_KOSONG, kategori: nilai })
    setDrawer(false)
    gulirKe('katalog')
  }

  function pilihGrup(kode: string) {
    setFilter({ ...FILTER_KOSONG, grup: kode })
    setDrawer(false)
    gulirKe('katalog')
  }

  function resetFilter() {
    setFilter(FILTER_KOSONG)
  }

  function pilihSemua() {
    resetFilter()
    setDrawer(false)
  }

  const adaFilter = cari.trim() !== '' || kategori !== '' || grupKategori !== ''
  const judul = cari.trim() ? `“${cari.trim()}”` : grupAktif ? grupAktif.label : kategori || 'Katalog'

  return (
    <div>
      <HeroToko data={data} namaToko={namaToko} />

      {/* Katalog */}
      <section id="katalog" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 md:px-6 md:py-14">
        <div className="flex items-center gap-2">
          <h2 className="display min-w-0 truncate text-2xl first-letter:uppercase sm:text-3xl">{judul}</h2>
          {adaFilter ? (
            <button
              type="button"
              className="btn btn-ghost btn-icon shrink-0"
              onClick={resetFilter}
              aria-label="Tampilkan semua barang"
              title="Tampilkan semua barang"
            >
              <X size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="baris-kelompok -mx-4 mt-4 flex items-center gap-5 overflow-x-auto px-4 md:mx-0 md:gap-6 md:px-0">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="btn btn-outline shrink-0"
            aria-haspopup="dialog"
            aria-expanded={drawer}
          >
            <Menu size={16} aria-hidden="true" />
            Kategori
          </button>
          <button type="button" className="tab-kelompok" aria-pressed={!adaFilter} onClick={resetFilter}>
            Semua
          </button>
          {GRUP_KATEGORI.map((g) => (
            <button
              key={g.kode}
              type="button"
              className="tab-kelompok"
              aria-pressed={grupKategori === g.kode}
              onClick={() => setFilter({ ...FILTER_KOSONG, grup: g.kode })}
            >
              {g.label}
            </button>
          ))}
        </div>

        {sumber.error ? (
          <div className="card mt-6 p-6 text-center text-sm text-[var(--color-coral)]">
            Gagal memuat katalog: {sumber.error}
          </div>
        ) : sumber.loading && !data ? (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="rounded-3xl bg-[var(--color-panel)] p-5 shadow-[0_2px_16px_rgba(0,0,0,.06)]">
                <div className="skeleton aspect-square w-full rounded-2xl" />
                <div className="skeleton mt-5 h-3 w-12 rounded" />
                <div className="skeleton mt-3 h-5 w-3/4 rounded" />
                <div className="skeleton mt-6 h-4 w-1/2 rounded" />
              </div>
            ))}
          </div>
        ) : produkTampil.length === 0 ? (
          <div className="mt-8">
            <Empty
              title="Produk tidak ditemukan"
              desc="Coba kata kunci lain atau pilih kategori lain."
              action={
                adaFilter ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                    Tampilkan semua barang
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {produkTerpotong.map((p) => {
                const terbatas = statusAman(p) === 'terbatas'
                const linkBarang = nomorWa ? waLink(nomorWa, teksPesanWa(p)) : ''
                const isi = (
                  <>
                    <div className="grid aspect-square place-items-center overflow-hidden rounded-2xl">
                      <GambarProduk p={p} />
                    </div>
                    <div className="mt-5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide">
                      <span className="truncate text-[var(--color-bata)]">{p.kategori}</span>
                      {terbatas ? <span className="shrink-0 text-[var(--color-amber)]">· Stok terbatas</span> : null}
                    </div>
                    <h3 className="mt-1 line-clamp-2 text-lg font-semibold leading-snug text-[var(--color-ink)]">
                      {p.nama}
                    </h3>
                    <p className="mt-0.5 text-sm text-[var(--color-mute)]">{p.merek}</p>
                    <p className="tnum mt-auto pt-4 text-[15px] text-[var(--color-ink)]">
                      {rupiah(p.harga)}
                      <span className="text-[var(--color-mute)]"> / {p.satuan}</span>
                    </p>
                  </>
                )
                const kelas =
                  'flex flex-col rounded-3xl bg-[var(--color-panel)] p-5 shadow-[0_2px_16px_rgba(0,0,0,.06)] transition hover:-translate-y-0.5 hover:shadow-[0_8px_28px_rgba(0,0,0,.10)]'
                return linkBarang ? (
                  <a
                    key={p.id}
                    href={linkBarang}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={kelas}
                    data-kartu
                  >
                    {isi}
                  </a>
                ) : (
                  <article key={p.id} className={kelas} data-kartu>
                    {isi}
                  </article>
                )
              })}
            </div>
            {adaSisa ? (
              <div className="mt-10 flex justify-center">
                <button
                  type="button"
                  className="btn btn-outline"
                  data-lagi
                  onClick={() => setTampil({ filter, batas: batas + BATAS_AWAL })}
                >
                  Tampilkan lebih banyak
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* Drawer kategori ala Amazon */}
      {drawer ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Kategori">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Tutup"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[min(340px,88vw)] flex-col bg-[var(--color-panel)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-line)] px-5 py-4">
              <span className="text-lg font-semibold">Kategori</span>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDrawer(false)} aria-label="Tutup">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-2">
              <button
                type="button"
                onClick={() => pilihSemua()}
                className={cn(
                  'flex w-full items-center justify-between px-5 py-3 text-left text-[15px] hover:bg-[var(--surface-hover)]',
                  !adaFilter && 'font-semibold',
                )}
              >
                Semua barang
              </button>
              <div className="px-5 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-[var(--color-dim)]">
                Belanja per kelompok
              </div>
              {GRUP_KATEGORI.map((g) => (
                <button
                  key={g.kode}
                  type="button"
                  onClick={() => pilihGrup(g.kode)}
                  className={cn(
                    'flex w-full items-center justify-between px-5 py-3 text-left text-[15px] hover:bg-[var(--surface-hover)]',
                    grupKategori === g.kode && 'font-semibold text-[var(--color-bata)]',
                  )}
                >
                  {g.label}
                  <ChevronRight size={16} className="text-[var(--color-dim)]" aria-hidden="true" />
                </button>
              ))}
              <div className="mt-2 border-t border-[var(--color-line)] px-5 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-[var(--color-dim)]">
                Semua kategori
              </div>
              {(Array.isArray(data?.kategori) ? data.kategori : []).map((kat) => (
                <button
                  key={kat}
                  type="button"
                  onClick={() => pilihKategori(kat)}
                  className={cn(
                    'block w-full px-5 py-2.5 text-left text-[15px] capitalize hover:bg-[var(--surface-hover)]',
                    kategori === kat && 'font-semibold text-[var(--color-bata)]',
                  )}
                >
                  {kat}
                </button>
              ))}
            </div>
          </aside>
        </div>
      ) : null}

      <CaraPesan produk={produkData} nomorWa={nomorWa} />
      <LokasiToko data={data} namaToko={namaToko} />
    </div>
  )
}
