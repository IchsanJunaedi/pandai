import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Clock,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Store,
  Truck,
} from 'lucide-react'
import { api } from '../../lib/api'
import { qtyFmt, rupiah } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import { Badge, Empty, cn } from '../../components/ui'

interface ProdukPublik {
  id: number
  nama: string
  merek: string
  kategori: string
  satuan: string
  harga: number
  tersedia: number
  stok_minimum: number
}

interface BerandaPublik {
  nama_toko: string
  alamat: string | null
  jam_buka: string | null
  wilayah_antar: string | null
  ringkasan: {
    total_produk: number
    tersedia: number
    menipis: number
    habis: number
  }
  kategori: string[]
  produk: ProdukPublik[]
}

type FilterStatus = 'semua' | 'tersedia' | 'menipis' | 'habis'

function statusProduk(p: ProdukPublik): { kode: Exclude<FilterStatus, 'semua'>; label: string; tone: 'lime' | 'amber' | 'coral' } {
  if (p.tersedia <= 0) return { kode: 'habis', label: 'Habis', tone: 'coral' }
  if (p.tersedia < p.stok_minimum) return { kode: 'menipis', label: 'Menipis', tone: 'amber' }
  return { kode: 'tersedia', label: 'Tersedia', tone: 'lime' }
}

export function HomePage() {
  const [cari, setCari] = useState('')
  const [kategori, setKategori] = useState('')
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('semua')
  const [terakhirMuat, setTerakhirMuat] = useState(() => new Date())

  const sumber = useAsyncData<BerandaPublik>(() => api.get<BerandaPublik>('/publik/beranda'), [])

  useEffect(() => {
    if (sumber.data) setTerakhirMuat(new Date())
  }, [sumber.data])

  useEffect(() => {
    const id = window.setInterval(() => {
      sumber.reload()
    }, 30000)
    return () => window.clearInterval(id)
  }, [sumber.reload])

  const data = sumber.data
  const namaToko = data?.nama_toko || 'Toko Material'

  const jumlahPerKategori = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of data?.produk ?? []) {
      map.set(p.kategori, (map.get(p.kategori) ?? 0) + 1)
    }
    return map
  }, [data?.produk])

  const produkTampil = useMemo(() => {
    const list = data?.produk ?? []
    const q = cari.trim().toLowerCase()
    return list.filter((p) => {
      if (kategori && p.kategori !== kategori) return false
      if (statusFilter !== 'semua' && statusProduk(p).kode !== statusFilter) return false
      if (!q) return true
      return `${p.nama} ${p.merek} ${p.kategori}`.toLowerCase().includes(q)
    })
  }, [data?.produk, cari, kategori, statusFilter])

  const jamMuat = `${String(terakhirMuat.getHours()).padStart(2, '0')}.${String(terakhirMuat.getMinutes()).padStart(2, '0')}.${String(terakhirMuat.getSeconds()).padStart(2, '0')}`

  return (
    <div>
      <section className="relative overflow-hidden border-b border-[var(--color-line)]">
        <div className="pointer-events-none absolute inset-0 dot-grid opacity-25" />
        <div className="pointer-events-none absolute -right-24 -top-20 size-[380px] rounded-full bg-[rgba(124,140,255,.14)] blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-8 md:px-6 md:py-10">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="min-w-0">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--surface-soft)] px-3 py-1 text-xs font-medium text-[var(--color-mute)]">
                <span className="pulse-dot size-2 rounded-full bg-[var(--color-positive)]" />
                Live Stock · Sinkron pukul {jamMuat} WIB
              </div>
              <h1 className="hero-title flex items-center gap-3 text-2xl text-[var(--color-ink)] sm:text-4xl">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--color-lime)] text-[var(--color-accent-ink)] sm:size-11">
                  <Store size={22} />
                </span>
                <span className="truncate">{namaToko}</span>
              </h1>
              {data?.alamat || data?.jam_buka || data?.wilayah_antar ? (
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[var(--color-mute)] sm:text-sm">
                  {data.alamat ? (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={14} className="text-[var(--color-lime)]" /> {data.alamat}
                    </span>
                  ) : null}
                  {data.jam_buka ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={14} className="text-[var(--color-sky)]" /> {data.jam_buka}
                    </span>
                  ) : null}
                  {data.wilayah_antar ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Truck size={14} className="text-[var(--color-positive)]" /> {data.wilayah_antar}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={sumber.reload}
                disabled={sumber.loading}
              >
                <RefreshCw size={14} className={sumber.loading ? 'spin-slow' : ''} /> Muat ulang
              </button>
              <Link to="/login" className="btn btn-primary btn-sm">
                Masuk <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          {data ? (
            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setStatusFilter('semua')}
                className={cn(
                  'rounded-2xl border bg-[var(--color-panel)] p-3.5 text-left transition',
                  statusFilter === 'semua'
                    ? 'border-[rgba(124,140,255,.45)]'
                    : 'border-[var(--color-line)] hover:border-[var(--color-line2)]',
                )}
              >
                <div className="text-xs text-[var(--color-mute)]">Total produk</div>
                <div className="tnum display mt-1 text-2xl font-bold">{data.ringkasan.total_produk}</div>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'tersedia' ? 'semua' : 'tersedia')}
                className={cn(
                  'rounded-2xl border bg-[var(--color-panel)] p-3.5 text-left transition',
                  statusFilter === 'tersedia'
                    ? 'border-[rgba(79,209,161,.5)]'
                    : 'border-[var(--color-line)] hover:border-[var(--color-line2)]',
                )}
              >
                <div className="text-xs text-[var(--color-mute)]">Stok aman</div>
                <div className="tnum display mt-1 text-2xl font-bold text-[var(--color-positive)]">
                  {data.ringkasan.tersedia}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'menipis' ? 'semua' : 'menipis')}
                className={cn(
                  'rounded-2xl border bg-[var(--color-panel)] p-3.5 text-left transition',
                  statusFilter === 'menipis'
                    ? 'border-[rgba(240,179,91,.5)]'
                    : 'border-[var(--color-line)] hover:border-[var(--color-line2)]',
                )}
              >
                <div className="text-xs text-[var(--color-mute)]">Stok menipis</div>
                <div className="tnum display mt-1 text-2xl font-bold text-[var(--color-amber)]">
                  {data.ringkasan.menipis}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'habis' ? 'semua' : 'habis')}
                className={cn(
                  'rounded-2xl border bg-[var(--color-panel)] p-3.5 text-left transition',
                  statusFilter === 'habis'
                    ? 'border-[rgba(255,123,123,.5)]'
                    : 'border-[var(--color-line)] hover:border-[var(--color-line2)]',
                )}
              >
                <div className="text-xs text-[var(--color-mute)]">Stok habis</div>
                <div className="tnum display mt-1 text-2xl font-bold text-[var(--color-coral)]">
                  {data.ringkasan.habis}
                </div>
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="display flex items-center gap-2 text-lg font-semibold">
              <Package size={18} className="text-[var(--color-lime)]" /> Ketersediaan Stok Barang
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-mute)]">
              Menampilkan {produkTampil.length} dari {data?.ringkasan.total_produk ?? 0} produk
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              className="input w-full capitalize sm:w-52"
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              aria-label="Filter kategori"
            >
              <option value="">Semua kategori ({data?.kategori.length ?? 0})</option>
              {(data?.kategori ?? []).map((kat) => (
                <option key={kat} value={kat}>
                  {kat} ({jumlahPerKategori.get(kat) ?? 0})
                </option>
              ))}
            </select>
            <div className="relative w-full sm:w-64">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
              />
              <input
                className="input pl-9"
                placeholder="Cari barang atau merek..."
                value={cari}
                onChange={(e) => setCari(e.target.value)}
                aria-label="Cari stok barang"
              />
            </div>
          </div>
        </div>

        {sumber.error ? (
          <div className="card mt-5 p-6 text-center text-sm text-[var(--color-coral)]">
            Gagal memuat live stock: {sumber.error}
          </div>
        ) : sumber.loading && !data ? (
          <div className="card mt-5 p-10 text-center text-sm text-[var(--color-mute)]">
            Memuat data live stock dari server...
          </div>
        ) : produkTampil.length === 0 ? (
          <div className="mt-5">
            <Empty
              title="Produk tidak ditemukan"
              desc="Coba ubah kata kunci pencarian, kategori, atau filter status."
              action={
                cari || kategori || statusFilter !== 'semua' ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setCari('')
                      setKategori('')
                      setStatusFilter('semua')
                    }}
                  >
                    Reset filter
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="card mt-4 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--color-line)] bg-[var(--color-panel2)] text-[11px] font-semibold uppercase tracking-wider text-[var(--color-dim)]">
                  <tr>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3">Kategori</th>
                    <th className="px-4 py-3 text-right">Harga</th>
                    <th className="px-4 py-3 text-right">Stok tersedia</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {produkTampil.map((p) => {
                    const st = statusProduk(p)
                    return (
                      <tr key={p.id} className="transition-colors hover:bg-[var(--surface-hover)]">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[var(--color-ink)]">{p.nama}</div>
                          <div className="text-xs text-[var(--color-mute)]">{p.merek}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="chip capitalize text-[11px]">{p.kategori}</span>
                        </td>
                        <td className="tnum px-4 py-3 text-right font-medium">
                          {rupiah(p.harga)}
                          <span className="text-xs font-normal text-[var(--color-dim)]">/{p.satuan}</span>
                        </td>
                        <td className="tnum px-4 py-3 text-right font-semibold">
                          {qtyFmt(Math.max(0, p.tersedia))}{' '}
                          <span className="text-xs font-normal text-[var(--color-mute)]">{p.satuan}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
