import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Moon, Search, Sun, X } from './ikon'
import { GambarProduk } from './GambarProduk'
import { Lambang } from './Logo'
import { rupiah, waLink } from '../lib/format'
import { FILTER_KOSONG, GRUP_KATEGORI, gradasi, gulirKe, saringProduk } from '../lib/katalog'
import type { FilterKatalog } from '../lib/katalog'
import { useTema } from '../lib/theme'
import type { BerandaPublik } from '../lib/types'

export type PanelNavbar = 'menu' | 'cari' | null

const DASAR_UBIN = '#f6f1ec'
const BATAS_HASIL = 12

const TAUTAN = [
  { label: 'Katalog', id: 'katalog' },
  { label: 'Cara pesan', id: 'cara-pesan' },
  { label: 'Lokasi', id: 'lokasi' },
]

/** Baris teks yang naik dari bawah saat panel dibuka. Urutan menentukan jedanya. */
function Naik({ urutan, children }: { urutan: number; children: ReactNode }) {
  return (
    <span className="navbar-naik" style={{ '--i': urutan } as CSSProperties}>
      <span>{children}</span>
    </span>
  )
}

export function NavbarToko({
  data,
  panel,
  setPanel,
  setFilter,
}: {
  data: BerandaPublik | null
  panel: PanelNavbar
  setPanel: (panel: PanelNavbar) => void
  setFilter: (filter: FilterKatalog) => void
}) {
  const { gelap, gantiTema } = useTema()
  const labelTema = gelap ? 'Pakai mode terang' : 'Pakai mode gelap'
  const navigate = useNavigate()
  const [kata, setKata] = useState('')
  const tombolMenu = useRef<HTMLButtonElement>(null)
  const tombolCari = useRef<HTMLButtonElement>(null)
  const kolomCari = useRef<HTMLInputElement>(null)

  const produk = data?.produk
  const merek = useMemo(
    () => [...new Set(saringProduk(produk, FILTER_KOSONG).map((p) => p.merek))].sort((a, b) => a.localeCompare(b, 'id')),
    [produk],
  )
  const hasil = useMemo(
    () => (kata.trim() ? saringProduk(produk, { ...FILTER_KOSONG, cari: kata }) : []),
    [produk, kata],
  )

  const nomorWa = data?.nomor_wa?.trim() || ''
  const petaUrl = data?.koordinat
    ? `https://www.google.com/maps/search/?api=1&query=${data.koordinat.lintang},${data.koordinat.bujur}`
    : ''

  useEffect(() => {
    if (!panel) return
    const pemicu = panel === 'menu' ? tombolMenu.current : tombolCari.current
    if (panel === 'cari') kolomCari.current?.focus()
    const tekan = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setPanel(null)
      pemicu?.focus()
    }
    const akar = document.documentElement
    if (!akar.classList.contains('navbar-kunci')) {
      akar.style.setProperty('--lebar-gulir', `${window.innerWidth - akar.clientWidth}px`)
    }
    akar.classList.add('navbar-kunci')
    window.addEventListener('keydown', tekan)
    return () => {
      akar.classList.remove('navbar-kunci')
      window.removeEventListener('keydown', tekan)
    }
  }, [panel, setPanel])

  function pergiKe(id: string) {
    setPanel(null)
    // Di halaman lain bagiannya belum ada. Beranda yang menggulir setelah siap.
    if (!document.getElementById(id)) {
      navigate(`/#${id}`)
      return
    }
    // Tunggu kunci gulir dilepas dulu.
    window.setTimeout(() => gulirKe(id), 60)
  }

  function tampilkan(filter: Partial<FilterKatalog>) {
    setFilter({ ...FILTER_KOSONG, ...filter })
    setKata('')
    pergiKe('katalog')
  }

  function kirimCari(e: FormEvent) {
    e.preventDefault()
    tampilkan({ cari: kata.trim() })
  }

  return (
    <header className="navbar-toko no-print" data-panel={panel ?? 'tutup'}>
      <div className="navbar-baris">
        <div className="navbar-kotak">
          <button
            ref={tombolMenu}
            type="button"
            className="navbar-sisi"
            aria-label="Menu toko"
            aria-expanded={panel === 'menu'}
            aria-controls="panel-menu"
            onClick={() => setPanel(panel === 'menu' ? null : 'menu')}
          >
            <span className="navbar-garis" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="navbar-label">Menu toko</span>
          </button>
          <Link
            to="/"
            className="navbar-logo"
            aria-label="PANDAI, ke atas halaman"
            onClick={() => {
              setPanel(null)
              window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 60)
            }}
          >
            <Lambang size={24} />
            <span>PANDAI</span>
          </Link>
          <button
            ref={tombolCari}
            type="button"
            className="navbar-sisi navbar-sisi-kanan"
            aria-label="Cari barang"
            aria-expanded={panel === 'cari'}
            aria-controls="panel-cari"
            onClick={() => setPanel(panel === 'cari' ? null : 'cari')}
          >
            <Search size={20} aria-hidden="true" />
            <span className="navbar-label">Cari barang</span>
          </button>
        </div>
        <button type="button" className="navbar-tutup" onClick={() => setPanel(null)} aria-label="Tutup">
          <span className="hidden md:inline">Tutup</span>
          <X size={18} aria-hidden="true" />
        </button>
        <button type="button" className="navbar-tema" onClick={gantiTema} aria-label={labelTema} title={labelTema}>
          <Sun size={20} aria-hidden="true" data-tampil={gelap} />
          <Moon size={20} aria-hidden="true" data-tampil={!gelap} />
        </button>
      </div>

      {/* Menu layar penuh */}
      <div id="panel-menu" className="navbar-panel" data-buka={panel === 'menu'}>
        <div className="navbar-isi">
          <i className="navbar-rentang" aria-hidden="true" />
          <div className="grid flex-1 md:grid-cols-[1fr_2fr]">
            <nav aria-label="Navigasi toko" className="py-6 md:pr-8">
              <div className="flex items-center justify-between gap-4">
                <p className="navbar-judul">Navigasi</p>
                {/* Di layar lebar tombolnya ada di pojok kanan atas. */}
                <div className="md:hidden">
                  <button type="button" className="navbar-tautan navbar-saklar" onClick={gantiTema}>
                    {gelap ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                    {labelTema}
                  </button>
                </div>
              </div>
              <ul className="mt-3">
                {TAUTAN.map((t, i) => (
                  <li key={t.id}>
                    <button type="button" className="navbar-besar" onClick={() => pergiKe(t.id)}>
                      <Naik urutan={i}>{t.label}</Naik>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="navbar-kolom grid content-start md:grid-cols-2">
              <div className="navbar-sel">
                <p className="navbar-judul">Kelompok barang</p>
                <ul className="mt-3 space-y-1">
                  {GRUP_KATEGORI.map((g, i) => (
                    <li key={g.kode}>
                      <button type="button" className="navbar-tautan" onClick={() => tampilkan({ grup: g.kode })}>
                        <Naik urutan={i + 2}>{g.label}</Naik>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="navbar-sel navbar-sel-garis">
                <p className="navbar-judul">Info toko</p>
                <ul className="mt-3 space-y-1">
                  {data?.alamat ? <li className="navbar-teks">{data.alamat}</li> : null}
                  {data?.jam_buka ? <li className="navbar-teks">{data.jam_buka}</li> : null}
                  {data?.wilayah_antar ? <li className="navbar-teks">Antar: {data.wilayah_antar}</li> : null}
                  {nomorWa ? (
                    <li>
                      <a
                        className="navbar-tautan"
                        href={waLink(nomorWa, 'Halo, saya mau tanya barang di toko.')}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Naik urutan={3}>Chat WhatsApp</Naik>
                      </a>
                    </li>
                  ) : null}
                  {petaUrl ? (
                    <li>
                      <a className="navbar-tautan" href={petaUrl} target="_blank" rel="noopener noreferrer">
                        <Naik urutan={4}>Buka di Google Maps</Naik>
                      </a>
                    </li>
                  ) : null}
                  <li>
                    <Link className="navbar-tautan" to="/internal">
                      <Naik urutan={5}>Portal admin &amp; supir</Naik>
                    </Link>
                  </li>
                </ul>
              </div>
              {merek.length ? (
                <div className="navbar-sel navbar-sel-atas md:col-span-2">
                  <p className="navbar-judul">Merek</p>
                  <ul className="navbar-pudar mt-3 flex flex-wrap gap-x-4 gap-y-1">
                    {merek.map((m) => (
                      <li key={m}>
                        <button type="button" className="navbar-tautan" onClick={() => tampilkan({ cari: m })}>
                          {m}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Pencarian layar penuh */}
      <div id="panel-cari" className="navbar-panel" data-buka={panel === 'cari'}>
        <div className="navbar-isi">
          <i className="navbar-rentang" aria-hidden="true" />
          <form role="search" onSubmit={kirimCari} className="flex items-center gap-4 py-4">
            <input
              ref={kolomCari}
              type="text"
              enterKeyHint="search"
              className="navbar-input"
              placeholder="Cari barang apa?"
              aria-label="Cari barang atau merek"
              value={kata}
              onChange={(e) => setKata(e.target.value)}
            />
            <button type="submit" className="navbar-kirim">
              <span className="hidden sm:inline">Cari</span>
              <Search size={18} aria-hidden="true" />
              <span className="sr-only sm:hidden">Cari</span>
            </button>
          </form>
          <i className="navbar-rentang" aria-hidden="true" />

          {kata.trim() ? (
            <section aria-live="polite" className="py-6">
              <h2 className="navbar-subjudul">{hasil.length ? 'Barang' : 'Tidak ada barang yang cocok'}</h2>
              {hasil.length ? (
                <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
                  {hasil.slice(0, BATAS_HASIL).map((p) => (
                    <li key={p.id}>
                      <button type="button" className="navbar-ubin" onClick={() => tampilkan({ cari: p.nama })}>
                        <span className="navbar-gambar aspect-square">
                          <GambarProduk p={p} dasar={DASAR_UBIN} />
                        </span>
                        <span className="mt-2.5 line-clamp-2 block font-semibold leading-snug">{p.nama}</span>
                        <span className="tnum mt-0.5 block text-[13px] opacity-85">
                          {rupiah(p.harga)} / {p.satuan}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[15px] opacity-85">Coba nama barang lain, atau cari lewat mereknya.</p>
              )}
              {hasil.length > BATAS_HASIL ? (
                <button type="button" className="navbar-pil mt-6" onClick={() => tampilkan({ cari: kata.trim() })}>
                  Lihat semua hasil
                </button>
              ) : null}
            </section>
          ) : (
            <div className="grid md:grid-cols-2">
              <section className="py-6 md:pr-8">
                <h2 className="navbar-subjudul">Kelompok barang</h2>
                <ul className="mt-4 grid grid-cols-3 gap-4">
                  {GRUP_KATEGORI.map((g) => (
                    <li key={g.kode}>
                      <button type="button" className="navbar-ubin" onClick={() => tampilkan({ grup: g.kode })}>
                        <span className="navbar-gambar aspect-[4/3]">
                          <span className="block h-full w-full" style={{ background: gradasi(g.warna, DASAR_UBIN) }} />
                        </span>
                        <span className="mt-2.5 block font-semibold leading-snug">{g.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="navbar-kolom py-6 md:pl-8">
                <h2 className="navbar-subjudul">Cari lewat merek</h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {merek.map((m) => (
                    <li key={m}>
                      <button type="button" className="navbar-pil" onClick={() => tampilkan({ cari: m })}>
                        {m}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
