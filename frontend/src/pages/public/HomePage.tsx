import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Clock, MapPin, RefreshCw, Search, Truck } from '../../components/ikon'
import { api } from '../../lib/api'
import { qtyFmt, rupiah } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import { Badge, Empty } from '../../components/ui'
import { Pilih } from '../../components/Pilih'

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

  const kartu: { kode: FilterStatus; label: string; jumlah: number; warna: string }[] = data
    ? [
        { kode: 'semua', label: 'Total produk', jumlah: data.ringkasan.total_produk, warna: 'var(--color-lime)' },
        { kode: 'tersedia', label: 'Stok aman', jumlah: data.ringkasan.tersedia, warna: 'var(--color-positive)' },
        { kode: 'menipis', label: 'Stok menipis', jumlah: data.ringkasan.menipis, warna: 'var(--color-amber)' },
        { kode: 'habis', label: 'Stok habis', jumlah: data.ringkasan.habis, warna: 'var(--color-coral)' },
      ]
    : []

  const jamMuat = `${String(terakhirMuat.getHours()).padStart(2, '0')}.${String(terakhirMuat.getMinutes()).padStart(2, '0')}`

  return (
    <div>
      <section className="border-b border-[var(--color-line)]">
        <div className="mx-auto max-w-6xl px-4 py-8 md:px-6 md:py-10">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="min-w-0">
              <h1 className="hero-title truncate text-3xl text-[var(--color-ink)] sm:text-4xl">{namaToko}</h1>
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

            <button
              type="button"
              className="btn btn-outline btn-sm shrink-0 self-start md:self-auto"
              onClick={sumber.reload}
              disabled={sumber.loading}
            >
              <RefreshCw size={14} /> Muat ulang
            </button>
          </div>

          {data ? (
            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {kartu.map((k) => (
                <button
                  key={k.kode}
                  type="button"
                  aria-pressed={statusFilter === k.kode}
                  onClick={() => setStatusFilter(statusFilter === k.kode ? 'semua' : k.kode)}
                  className="card card-nada card-pilih p-4 text-left"
                  style={{ '--nada': k.warna } as CSSProperties}
                >
                  <div className="text-[13px] text-[var(--color-mute)]">{k.label}</div>
                  <div className="tnum display mt-1.5 text-3xl">{k.jumlah}</div>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="display text-xl">Stok barang</h2>
            <p className="mt-0.5 text-xs text-[var(--color-mute)]">
              {produkTampil.length} dari {data?.ringkasan.total_produk ?? 0} produk, diperbarui pukul {jamMuat} WIB
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Pilih
              className="sm:w-60"
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              aria-label="Filter kategori"
            >
              <option value="">Semua kategori</option>
              {(data?.kategori ?? []).map((kat) => (
                <option key={kat} value={kat}>
                  {kat} ({jumlahPerKategori.get(kat) ?? 0})
                </option>
              ))}
            </Pilih>
            <div className="relative w-full sm:w-72">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
              />
              <input
                className="input pl-9"
                placeholder="Cari barang atau merek"
                value={cari}
                onChange={(e) => setCari(e.target.value)}
                aria-label="Cari stok barang"
              />
            </div>
          </div>
        </div>

        {sumber.error ? (
          <div className="card mt-5 p-6 text-center text-sm text-[var(--color-coral)]">
            Gagal memuat stok: {sumber.error}
          </div>
        ) : sumber.loading && !data ? (
          <div className="card mt-5 p-10 text-center text-sm text-[var(--color-mute)]">
            Memuat stok barang...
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
                <thead className="border-b border-[var(--color-line)] bg-[var(--color-panel2)] text-xs font-medium text-[var(--color-mute)]">
                  <tr>
                    <th className="px-4 py-3">Barang</th>
                    <th className="hidden px-4 py-3 sm:table-cell">Kategori</th>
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
                        <td className="hidden px-4 py-3 sm:table-cell">
                          <span className="capitalize text-[var(--color-mute)]">{p.kategori}</span>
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
