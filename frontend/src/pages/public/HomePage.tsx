import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Search,
  Store,
  Truck,
  X,
} from '../../components/ikon'
import { Lambang } from '../../components/Logo'
import { Pilih } from '../../components/Pilih'
import { Badge, Empty, ProductVisual, cn } from '../../components/ui'
import { apiRequest, publikFileUrl } from '../../lib/api'
import { rupiah, waLink } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import type { BerandaPublik, ProdukPublik, StatusStokPublik } from '../../lib/types'

type FilterStatus = 'semua' | StatusStokPublik

const BATAS_AWAL = 24

const STATUS_META: Record<StatusStokPublik, { label: string; tone: 'lime' | 'amber' | 'coral' }> = {
  tersedia: { label: 'Tersedia', tone: 'lime' },
  terbatas: { label: 'Stok terbatas', tone: 'amber' },
  habis: { label: 'Habis', tone: 'coral' },
}

const FILTER_STATUS: { kode: FilterStatus; label: string }[] = [
  { kode: 'semua', label: 'Semua' },
  { kode: 'tersedia', label: 'Tersedia' },
  { kode: 'terbatas', label: 'Stok terbatas' },
  { kode: 'habis', label: 'Habis' },
]

const LANGKAH_PESAN = [
  {
    nomor: '01',
    judul: 'Chat via WhatsApp',
    deskripsi: 'Sebutkan barang yang dicari atau tanyakan perkiraan kebutuhan bahan proyek Anda langsung di WhatsApp.',
    Icon: MessageCircle,
  },
  {
    nomor: '02',
    judul: 'Konfirmasi Pesanan',
    deskripsi: 'Kami kirimkan ringkasan barang beserta totalnya. Balas SETUJU, lalu selesaikan pembayaran sesuai kesepakatan.',
    Icon: CheckCircle2,
  },
  {
    nomor: '03',
    judul: 'Diantar atau Diambil',
    deskripsi: 'Pesanan langsung disiapkan untuk dikirim oleh armada toko ke lokasi Anda atau diambil sendiri di toko.',
    Icon: Truck,
  },
]

function statusAman(p: Partial<ProdukPublik> & { tersedia?: number; stok_minimum?: number }): StatusStokPublik {
  if (p.status === 'tersedia' || p.status === 'terbatas' || p.status === 'habis') return p.status
  if (typeof p.tersedia === 'number') {
    if (p.tersedia <= 0) return 'habis'
    if (typeof p.stok_minimum === 'number' && p.tersedia < p.stok_minimum) return 'terbatas'
  }
  return 'tersedia'
}

function teksPesanWa(p: ProdukPublik, status: StatusStokPublik): string {
  if (status === 'habis') {
    return `Halo, saya mau tanya stok ${p.nama} (${p.merek})`
  }
  return `Halo, saya mau pesan ${p.nama} (${p.merek})`
}

export function HomePage() {
  const [cari, setCari] = useState('')
  const [kategori, setKategori] = useState('')
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('semua')
  const [batas, setBatas] = useState(BATAS_AWAL)
  const [gagalFotoToko, setGagalFotoToko] = useState<string | null>(null)

  const sumber = useAsyncData<BerandaPublik>(
    () => apiRequest<BerandaPublik>('/publik/beranda', { auth: false }),
    [],
  )
  const reloadRef = useRef(sumber.reload)

  useEffect(() => {
    reloadRef.current = sumber.reload
  })

  useEffect(() => {
    const id = window.setInterval(() => {
      reloadRef.current()
    }, 30000)
    return () => window.clearInterval(id)
  }, [])

  const data = sumber.data
  const namaToko = data?.nama_toko || 'TB Sinar Jaya'

  useEffect(() => {
    if (data?.nama_toko) {
      document.title = `${data.nama_toko} — Material Bangunan`
    }
  }, [data?.nama_toko])

  const produkData = data?.produk
  const produkTampil = useMemo(() => {
    const list = Array.isArray(produkData) ? produkData : []
    const q = cari.trim().toLowerCase()
    return list.filter((p) => {
      if (kategori && p.kategori !== kategori) return false
      if (statusFilter !== 'semua' && statusAman(p) !== statusFilter) return false
      if (!q) return true
      return `${p.nama} ${p.merek} ${p.kategori}`.toLowerCase().includes(q)
    })
  }, [produkData, cari, kategori, statusFilter])

  const produkTerpotong = produkTampil.slice(0, batas)
  const adaSisa = produkTampil.length > produkTerpotong.length

  const fotoTokoUrl = publikFileUrl(data?.foto_toko)
  const tampilFotoToko = Boolean(fotoTokoUrl && data?.foto_toko && gagalFotoToko !== data.foto_toko)
  const nomorWa = data?.nomor_wa?.trim() || ''
  const waUtama = nomorWa ? waLink(nomorWa, 'Halo, saya mau pesan barang.') : ''

  const koordinat = data?.koordinat ?? null
  const osmEmbedUrl = useMemo(() => {
    if (!koordinat) return ''
    const { lintang: lat, bujur: lng } = koordinat
    const delta = 0.008
    const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta).toFixed(5)}`
    return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat},${lng}`
  }, [koordinat])
  const googleMapsUrl = koordinat
    ? `https://www.google.com/maps/search/?api=1&query=${koordinat.lintang},${koordinat.bujur}`
    : ''

  function ubahCari(nilai: string) {
    setCari(nilai)
    setBatas(BATAS_AWAL)
  }

  function ubahKategori(nilai: string) {
    setKategori(nilai)
    setBatas(BATAS_AWAL)
  }

  function ubahStatus(nilai: FilterStatus) {
    setStatusFilter(nilai)
    setBatas(BATAS_AWAL)
  }

  function resetFilter() {
    setCari('')
    setKategori('')
    setStatusFilter('semua')
    setBatas(BATAS_AWAL)
  }

  const adaFilter = cari.trim() !== '' || kategori !== '' || statusFilter !== 'semua'

  return (
    <div>
      {/* 1. Hero Split */}
      <section className="border-b border-[var(--color-line)]">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-[1.15fr_.85fr] md:items-center md:px-6 md:py-14">
          <div className="min-w-0">
            <div className="eyebrow mb-3 inline-flex items-center gap-2">
              <Store size={15} className="text-[var(--color-lime)]" aria-hidden="true" />
              Toko Material Bangunan
            </div>
            <h1 className="hero-title text-3xl text-[var(--color-ink)] sm:text-5xl">{namaToko}</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--color-mute)]">
              {data?.penawaran ||
                'Material bangunan lengkap untuk kebutuhan proyek dan rumah Anda, siap antar atau ambil langsung di toko.'}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              {waUtama ? (
                <a
                  href={waUtama}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-lg"
                >
                  <MessageCircle size={18} aria-hidden="true" />
                  Pesan via WhatsApp
                </a>
              ) : (
                <a href="#lokasi" className="btn btn-primary btn-lg">
                  <MapPin size={18} aria-hidden="true" />
                  Lihat lokasi toko
                </a>
              )}
              <a href="#katalog" className="btn btn-outline btn-lg">
                Lihat katalog
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
            {data?.jam_buka || data?.wilayah_antar ? (
              <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--color-mute)] sm:text-sm">
                {data.jam_buka ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} className="text-[var(--color-sky)]" aria-hidden="true" />
                    {data.jam_buka}
                  </span>
                ) : null}
                {data.wilayah_antar ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Truck size={14} className="text-[var(--color-positive)]" aria-hidden="true" />
                    Antar: {data.wilayah_antar}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="card overflow-hidden p-2">
            {tampilFotoToko && fotoTokoUrl ? (
              <img
                src={fotoTokoUrl}
                alt={`Foto ${namaToko}`}
                className="aspect-[4/3] w-full rounded-xl object-cover"
                onError={() => setGagalFotoToko(data?.foto_toko ?? null)}
              />
            ) : (
              <div
                className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-xl border border-[var(--color-line)] px-6 text-center"
                style={{
                  background:
                    'linear-gradient(150deg, color-mix(in srgb, var(--color-lime) 14%, var(--color-panel2)), var(--color-panel))',
                }}
              >
                <div className="mb-4 grid size-16 place-items-center rounded-2xl border border-[var(--color-line2)] bg-[var(--color-panel)]">
                  <Lambang size={34} />
                </div>
                <div className="display text-lg text-[var(--color-ink)]">{namaToko}</div>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--color-mute)]">
                  Cek ketersediaan bahan di katalog, lalu pesan cepat lewat WhatsApp.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Katalog Produk Berbentuk Kartu */}
      <section id="katalog" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 md:px-6 md:py-12">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="display text-2xl sm:text-3xl">Katalog produk</h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Menampilkan {produkTerpotong.length} dari {produkTampil.length} barang sesuai filter.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Pilih
              className="sm:w-56"
              value={kategori}
              onChange={(e) => ubahKategori(e.target.value)}
              aria-label="Filter kategori"
            >
              <option value="">Semua kategori</option>
              {(Array.isArray(data?.kategori) ? data.kategori : []).map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
            </Pilih>
            <div className="relative w-full sm:w-72">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
              />
              <input
                className="input pl-9 pr-9"
                placeholder="Cari barang atau merek..."
                value={cari}
                onChange={(e) => ubahCari(e.target.value)}
                aria-label="Cari produk di katalog"
              />
              {cari ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon absolute right-1 top-1/2 size-7 -translate-y-1/2"
                  onClick={() => ubahCari('')}
                  aria-label="Hapus kata kunci"
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {FILTER_STATUS.map((item) => {
            const aktif = statusFilter === item.kode
            return (
              <button
                key={item.kode}
                type="button"
                className={cn('chip', aktif && 'chip-on')}
                aria-pressed={aktif}
                onClick={() => ubahStatus(item.kode)}
              >
                {item.label}
              </button>
            )
          })}
          {adaFilter ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
              Reset filter
            </button>
          ) : null}
        </div>

        {sumber.error ? (
          <div className="card mt-6 p-6 text-center text-sm text-[var(--color-coral)]">
            Gagal memuat katalog: {sumber.error}
          </div>
        ) : sumber.loading && !data ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="card p-4">
                <div className="skeleton h-40 w-full rounded-2xl" />
                <div className="skeleton mt-4 h-4 w-3/4 rounded" />
                <div className="skeleton mt-2 h-3 w-1/2 rounded" />
                <div className="skeleton mt-5 h-9 w-full rounded-lg" />
              </div>
            ))}
          </div>
        ) : produkTampil.length === 0 ? (
          <div className="mt-6">
            <Empty
              title="Produk tidak ditemukan"
              desc="Coba ubah kata kunci pencarian, kategori, atau filter status ketersediaan."
              action={
                adaFilter ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                    Reset filter
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {produkTerpotong.map((p) => {
                const status = statusAman(p)
                const st = STATUS_META[status]
                const linkBarang = nomorWa ? waLink(nomorWa, teksPesanWa(p, status)) : ''
                return (
                  <article key={p.id} className="card card-hover flex flex-col p-3.5">
                    <ProductVisual
                      kategori={p.kategori}
                      fotoPath={p.foto_path}
                      alt={`${p.nama} ${p.merek}`}
                      size="md"
                    />
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="truncate text-xs capitalize text-[var(--color-mute)]">{p.kategori}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <h3 className="mt-2 line-clamp-2 text-[15px] font-semibold leading-snug text-[var(--color-ink)]">
                      {p.nama}
                    </h3>
                    <div className="mt-0.5 text-xs text-[var(--color-mute)]">{p.merek}</div>
                    <div className="mt-auto pt-4">
                      <div className="tnum text-lg font-semibold text-[var(--color-ink)]">
                        {rupiah(p.harga)}
                        <span className="text-xs font-normal text-[var(--color-dim)]">/{p.satuan}</span>
                      </div>
                      {linkBarang ? (
                        <a
                          href={linkBarang}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(
                            'btn btn-sm mt-3 w-full',
                            status === 'habis' ? 'btn-outline' : 'btn-primary',
                          )}
                        >
                          <MessageCircle size={14} aria-hidden="true" />
                          {status === 'habis' ? 'Tanya stok via WA' : 'Pesan via WA'}
                        </a>
                      ) : (
                        <div className="mt-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2 text-center text-xs text-[var(--color-mute)]">
                          Nomor WhatsApp toko belum diatur
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
            {adaSisa ? (
              <div className="mt-7 flex justify-center">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setBatas((prev) => prev + BATAS_AWAL)}
                >
                  Tampilkan lebih banyak ({produkTampil.length - produkTerpotong.length} tersisa)
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* 3. Cara Pesan 3 Langkah */}
      <section className="border-t border-[var(--color-line)] bg-[var(--color-panel)]/40">
        <div className="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-12">
          <div className="max-w-xl">
            <h2 className="display text-2xl sm:text-3xl">Cara pesan dalam 3 langkah</h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Pemesanan praktis lewat WhatsApp, dari konsultasi bahan hingga barang sampai.
            </p>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {LANGKAH_PESAN.map((step) => (
              <div key={step.nomor} className="card p-5">
                <div className="flex items-center justify-between">
                  <span className="mono text-xs font-semibold text-[var(--color-lime)]">LANGKAH {step.nomor}</span>
                  <span className="grid size-9 place-items-center rounded-xl border border-[rgba(var(--aksen),.22)] bg-[rgba(var(--aksen),.12)] text-[var(--color-lime)]">
                    <step.Icon size={17} aria-hidden="true" />
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold text-[var(--color-ink)]">{step.judul}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-mute)]">{step.deskripsi}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Lokasi, Jam Buka, Wilayah Antar & Peta */}
      <section id="lokasi" className="border-t border-[var(--color-line)]">
        <div className="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-12">
          <h2 className="display text-2xl sm:text-3xl">Lokasi &amp; informasi toko</h2>
          <div className="mt-6 grid gap-5 lg:grid-cols-[.95fr_1.05fr]">
            <div className="card flex flex-col justify-between gap-5 p-6">
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-lime)]">
                    <MapPin size={17} aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[var(--color-dim)]">Alamat toko</div>
                    <div className="mt-1 text-sm leading-relaxed text-[var(--color-ink)]">
                      {data?.alamat || 'Alamat toko belum diisi oleh pengelola.'}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-sky)]">
                    <Clock size={17} aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[var(--color-dim)]">Jam buka</div>
                    <div className="mt-1 text-sm leading-relaxed text-[var(--color-ink)]">
                      {data?.jam_buka || 'Jam operasional belum diisi oleh pengelola.'}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-positive)]">
                    <Truck size={17} aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[var(--color-dim)]">Wilayah antar</div>
                    <div className="mt-1 text-sm leading-relaxed text-[var(--color-ink)]">
                      {data?.wilayah_antar || 'Wilayah pengantaran dapat ditanyakan langsung lewat WhatsApp.'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-[var(--color-line)] pt-4">
                {googleMapsUrl ? (
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline btn-sm"
                  >
                    Buka di Google Maps
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : null}
                {waUtama ? (
                  <a
                    href={waUtama}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    <MessageCircle size={14} aria-hidden="true" />
                    Hubungi via WhatsApp
                  </a>
                ) : null}
              </div>
            </div>

            <div className="card overflow-hidden p-2">
              {osmEmbedUrl ? (
                <iframe
                  title={`Peta lokasi ${namaToko}`}
                  src={osmEmbedUrl}
                  loading="lazy"
                  className="h-72 w-full rounded-xl border border-[var(--color-line)] md:h-full md:min-h-[300px]"
                />
              ) : (
                <div className="flex h-72 w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-line2)] px-4 text-center text-sm text-[var(--color-mute)] md:h-full md:min-h-[300px]">
                  <MapPin size={24} className="mb-2 text-[var(--color-dim)]" aria-hidden="true" />
                  Titik peta toko belum diatur.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
