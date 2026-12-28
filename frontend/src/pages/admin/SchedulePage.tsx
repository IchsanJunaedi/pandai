import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CalendarClock,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from '../../components/ikon'
import { FileImage } from '../../components/FileImage'
import { Alert, Badge, Empty, Modal, PageHead, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import {
  DELIVERY_STATUS,
  angka,
  datetimeLocalValue,
  geserHari,
  hariKey,
  jam,
  keIsoLokal,
  qtyFmt,
  tanggalLengkap,
  waTampil,
} from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  Delivery,
  DeliveryStatus,
  Order,
  OrderDetail,
  OrderItem,
  Penggantian,
  User,
} from '../../lib/types'
import { DeliveryBadge } from './shared'
import { Pilih } from '../../components/Pilih'

type FilterTanggal = 'semua' | 'hari_ini' | 'besok' | 'tanggal'
type FilterStatus = 'semua' | DeliveryStatus | 'belum'
type BarangJadwal = Pick<OrderItem, 'product_id' | 'nama' | 'merek' | 'satuan' | 'jumlah' | 'harga_satuan'>

interface JadwalItem {
  key: string
  sumber: 'order' | 'penggantian'
  delivery: Delivery | null
  order_id: number
  replacement_id: number | null
  alamat: string
  nama_customer: string | null
  items: BarangJadwal[]
  status_order: Order['status'] | null
  status_penggantian: Penggantian['status'] | null
  alasan: string | null
  jadwal: string | null
  bisaDijadwalkan: boolean
}

interface GrupJadwal {
  key: string
  label: string
  relatif: string | null
  items: JadwalItem[]
}

interface DataJadwal {
  items: JadwalItem[]
  supir: User[]
  peringatan: string[]
}

const DAFTAR_STATUS: DeliveryStatus[] = [
  'dijadwalkan',
  'dikirim',
  'bukti_masuk',
  'gagal',
  'diterima',
  'batal',
]

const OPSI_TANGGAL: { key: FilterTanggal; label: string }[] = [
  { key: 'semua', label: 'Semua tanggal' },
  { key: 'hari_ini', label: 'Hari ini' },
  { key: 'besok', label: 'Besok' },
  { key: 'tanggal', label: 'Pilih tanggal' },
]

function deliveryTerakhir(daftar: Delivery[]): Delivery | null {
  if (daftar.length === 0) return null
  return daftar.reduce((terakhir, d) => (d.id > terakhir.id ? d : terakhir))
}

function namaPelanggan(detail: OrderDetail | undefined): string | null {
  const customer = detail?.customer
  if (!customer) return null
  const nama = customer.nama?.trim()
  return nama || (customer.nomor_wa ? waTampil(customer.nomor_wa) : '') || `Pelanggan #${customer.id}`
}

function formatEta(delivery: Delivery): string | null {
  if (!delivery.tiba_dari && !delivery.tiba_sampai) return null
  const awal = delivery.tiba_dari ? jam(delivery.tiba_dari) : null
  const akhir = delivery.tiba_sampai ? jam(delivery.tiba_sampai) : null
  if (awal && akhir) return `${awal}–${akhir}`
  return awal ?? akhir
}

async function muatJadwal(): Promise<DataJadwal> {
  const [orders, penggantian, supir] = await Promise.all([
    getAllPages<Order>('/orders'),
    getAllPages<Penggantian>('/penggantian'),
    api.get<User[]>('/supir'),
  ])

  const idOrder = new Set<number>()
  for (const o of orders) {
    if (o.pengambilan === 'antar' && o.status !== 'draf' && o.status !== 'batal') {
      idOrder.add(o.id)
    }
  }
  for (const p of penggantian) {
    idOrder.add(p.order_id)
  }

  const hasilDetail = await Promise.all(
    [...idOrder].map(async (id) => {
      try {
        const detail = await api.get<OrderDetail>(`/orders/${id}`)
        return { ok: true as const, id, detail }
      } catch (e) {
        return { ok: false as const, id, pesan: pesanError(e) }
      }
    }),
  )

  const detailPerId = new Map<number, OrderDetail>()
  const peringatan: string[] = []
  for (const hasil of hasilDetail) {
    if (hasil.ok) {
      detailPerId.set(hasil.id, hasil.detail)
    } else {
      peringatan.push(`Detail order #${hasil.id} gagal dimuat: ${hasil.pesan}`)
    }
  }

  const items: JadwalItem[] = []

  for (const order of orders) {
    if (order.pengambilan !== 'antar' || order.status === 'draf' || order.status === 'batal') continue
    const detail = detailPerId.get(order.id)
    if (!detail) continue
    const kirimanOrder = detail.pengiriman.filter((d) => d.replacement_id === null)
    const terakhir = deliveryTerakhir(kirimanOrder)
    if (!terakhir && detail.status !== 'disiapkan') continue
    items.push({
      key: terakhir ? `order-delivery-${terakhir.id}` : `order-${detail.id}`,
      sumber: 'order',
      delivery: terakhir,
      order_id: detail.id,
      replacement_id: null,
      alamat: detail.alamat?.trim() ?? '',
      nama_customer: namaPelanggan(detail),
      items: detail.items,
      status_order: detail.status,
      status_penggantian: null,
      alasan: null,
      jadwal: terakhir?.jadwal ?? null,
      bisaDijadwalkan:
        detail.status === 'disiapkan' &&
        (!terakhir || terakhir.status === 'dijadwalkan' || terakhir.status === 'gagal'),
    })
  }

  for (const ganti of penggantian) {
    const terakhir = deliveryTerakhir(ganti.pengiriman)
    if (!terakhir && ganti.status !== 'diproses') continue
    const detailOrder = detailPerId.get(ganti.order_id)
    const alamat = ganti.alamat?.trim() || detailOrder?.alamat?.trim() || ''
    items.push({
      key: terakhir ? `ganti-delivery-${terakhir.id}` : `ganti-${ganti.id}`,
      sumber: 'penggantian',
      delivery: terakhir,
      order_id: ganti.order_id,
      replacement_id: ganti.id,
      alamat,
      nama_customer: namaPelanggan(detailOrder),
      items: ganti.items,
      status_order: detailOrder?.status ?? null,
      status_penggantian: ganti.status,
      alasan: ganti.alasan,
      jadwal: terakhir?.jadwal ?? null,
      bisaDijadwalkan:
        ganti.status === 'diproses' &&
        (!terakhir || terakhir.status === 'dijadwalkan' || terakhir.status === 'gagal'),
    })
  }

  return { items, supir, peringatan }
}

function KartuJadwal({
  item,
  namaSupir,
  onJadwal,
}: {
  item: JadwalItem
  namaSupir: Map<number, string>
  onJadwal: (item: JadwalItem) => void
}) {
  const delivery = item.delivery
  const gagal = delivery?.status === 'gagal'
  const supirNama = delivery ? (namaSupir.get(delivery.supir_id) ?? `Supir #${delivery.supir_id}`) : null
  const eta = delivery ? formatEta(delivery) : null
  const batal = item.status_penggantian === 'batal'
  const tautanSumber =
    item.sumber === 'penggantian'
      ? `/admin/penggantian?order_id=${item.order_id}`
      : `/admin/transaksi/${item.order_id}`
  const labelSumber =
    item.sumber === 'penggantian'
      ? `Penggantian #${item.replacement_id}, Order #${item.order_id}`
      : `Order #${item.order_id}`

  return (
    <article className="card grid gap-x-6 gap-y-4 p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_160px]">
      <div className="min-w-0 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={tautanSumber} className="text-base font-semibold hover:text-[var(--color-lime)]">
            {labelSumber}
          </Link>
          {delivery ? <DeliveryBadge delivery={delivery} /> : <Badge tone="amber">Belum dijadwalkan</Badge>}
          {batal ? <Badge tone="coral">Penggantian batal</Badge> : null}
        </div>
        <div className="mt-2 font-medium">{item.nama_customer || 'Tanpa nama pelanggan'}</div>
        <p className="mt-0.5 leading-relaxed break-words text-[var(--color-mute)]">
          {item.alamat || 'Alamat belum diisi'}
        </p>
        {item.sumber === 'penggantian' && item.alasan ? (
          <p className="mt-2 break-words text-[var(--color-mute)]">Alasan: {item.alasan}</p>
        ) : null}
        {gagal ? (
          <p className="mt-2 break-words text-[var(--color-coral)]">
            {delivery?.catatan_gagal ? `Gagal: ${delivery.catatan_gagal}` : 'Gagal kirim tanpa catatan.'}
          </p>
        ) : null}
      </div>

      <div className="min-w-0 text-sm">
        {delivery ? (
          <p className="font-medium">
            {supirNama}
            {item.jadwal ? <span className="tnum">, jam {jam(item.jadwal)}</span> : null}
          </p>
        ) : null}
        {eta ? <p className="tnum mt-0.5 text-[var(--color-mute)]">Perkiraan tiba {eta}</p> : null}
        <ul className={cn('scroll-thin max-h-36 space-y-1 overflow-y-auto', delivery && 'mt-2')}>
          {item.items.map((barang, index) => (
            <li key={`${barang.product_id}-${index}`} className="break-words text-[var(--color-mute)]">
              <span className="tnum text-[var(--color-ink)]">
                {qtyFmt(barang.jumlah)} {barang.satuan}
              </span>{' '}
              {barang.nama}
              {barang.merek ? `, ${barang.merek}` : ''}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        {delivery?.foto_path ? (
          <FileImage
            path={delivery.foto_path}
            alt={`Foto bukti kirim ${labelSumber}`}
            className="h-28 w-full rounded-xl border border-[var(--color-line)] object-cover"
          />
        ) : null}
        {item.bisaDijadwalkan ? (
          <button
            type="button"
            className={cn('btn btn-sm justify-center', gagal || !delivery ? 'btn-primary' : 'btn-outline')}
            onClick={() => onJadwal(item)}
          >
            {gagal ? 'Jadwalkan ulang' : delivery ? 'Ubah jadwal' : 'Atur jadwal'}
          </button>
        ) : null}
      </div>
    </article>
  )
}

export default function SchedulePage() {
  const { refreshRingkasan } = usePandai()
  const sumber = useAsyncData<DataJadwal>(() => muatJadwal(), [])
  const aksi = useActionLoading()

  const [cari, setCari] = useState('')
  const [filterTanggal, setFilterTanggal] = useState<FilterTanggal>('semua')
  const [tanggalCustom, setTanggalCustom] = useState('')
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('semua')
  const [filterSupir, setFilterSupir] = useState('semua')
  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)

  const [target, setTarget] = useState<JadwalItem | null>(null)
  const [supirId, setSupirId] = useState('')
  const [waktu, setWaktu] = useState('')
  const [alamat, setAlamat] = useState('')
  const [hitungFisik, setHitungFisik] = useState(false)
  const [galatJadwal, setGalatJadwal] = useState('')

  const data = sumber.data
  const items = useMemo(() => data?.items ?? [], [data])
  const daftarSupir = useMemo(() => data?.supir ?? [], [data])
  const peringatan = data?.peringatan ?? []

  const hariIniKey = hariKey(new Date())
  const besokKey = hariKey(geserHari(new Date(), 1))

  const namaSupir = useMemo(() => {
    const map = new Map<number, string>()
    for (const s of daftarSupir) map.set(s.id, s.nama)
    return map
  }, [daftarSupir])

  const opsiSupir = useMemo(() => {
    const map = new Map<number, string>()
    for (const s of daftarSupir) map.set(s.id, s.nama)
    for (const item of items) {
      const id = item.delivery?.supir_id
      if (id !== undefined && !map.has(id)) map.set(id, `Supir #${id}`)
    }
    return [...map.entries()].map(([id, nama]) => ({ id, nama }))
  }, [daftarSupir, items])

  const jumlahStatus = useMemo(() => {
    const hasil: Record<DeliveryStatus, number> = {
      dijadwalkan: 0,
      dikirim: 0,
      bukti_masuk: 0,
      gagal: 0,
      diterima: 0,
      batal: 0,
    }
    for (const item of items) {
      if (item.delivery) hasil[item.delivery.status] += 1
    }
    return hasil
  }, [items])

  const belumDijadwalkan = useMemo(() => items.filter((item) => !item.delivery).length, [items])

  const aktifSupir = (id: number) =>
    items.filter(
      (item) =>
        item.delivery?.supir_id === id && ['dijadwalkan', 'dikirim', 'bukti_masuk'].includes(item.delivery.status),
    ).length

  const jadwalTersaring = useMemo(() => {
    const kueri = cari.trim().toLowerCase()
    return items.filter((item) => {
      if (filterStatus === 'belum') {
        if (item.delivery) return false
      } else if (filterStatus !== 'semua') {
        if (item.delivery?.status !== filterStatus) return false
      }
      if (filterSupir === 'belum') {
        if (item.delivery) return false
      } else if (filterSupir !== 'semua') {
        if (item.delivery?.supir_id !== Number(filterSupir)) return false
      }
      if (filterTanggal !== 'semua') {
        if (!item.jadwal) return false
        const kunci = hariKey(item.jadwal)
        if (filterTanggal === 'hari_ini' && kunci !== hariIniKey) return false
        if (filterTanggal === 'besok' && kunci !== besokKey) return false
        if (filterTanggal === 'tanggal' && (!tanggalCustom || kunci !== tanggalCustom)) return false
      }
      if (kueri) {
        const teks = [
          String(item.order_id),
          `#${item.order_id}`,
          item.replacement_id !== null ? `#${item.replacement_id}` : '',
          item.replacement_id !== null ? String(item.replacement_id) : '',
          item.nama_customer ?? '',
          item.alamat,
          item.alasan ?? '',
        ]
          .join(' ')
          .toLowerCase()
        if (!teks.includes(kueri)) return false
      }
      return true
    })
  }, [items, filterStatus, filterSupir, filterTanggal, tanggalCustom, cari, hariIniKey, besokKey])

  const grup = useMemo<GrupJadwal[]>(() => {
    const urut = [...jadwalTersaring].sort((a, b) => {
      if (a.jadwal && b.jadwal) {
        return (
          new Date(a.jadwal).getTime() - new Date(b.jadwal).getTime() || a.order_id - b.order_id
        )
      }
      if (a.jadwal) return -1
      if (b.jadwal) return 1
      return a.order_id - b.order_id || (a.replacement_id ?? 0) - (b.replacement_id ?? 0)
    })
    const map = new Map<string, GrupJadwal>()
    for (const item of urut) {
      const key = item.jadwal ? hariKey(item.jadwal) : 'tanpa-jadwal'
      const ada = map.get(key)
      if (ada) {
        ada.items.push(item)
      } else {
        const relatif = key === hariIniKey ? 'Hari ini' : key === besokKey ? 'Besok' : null
        map.set(key, {
          key,
          label: item.jadwal ? tanggalLengkap(item.jadwal) : 'Belum dijadwalkan',
          relatif,
          items: [item],
        })
      }
    }
    // Yang perlu dikerjakan di atas, riwayat yang sudah beres di bawah (terbaru dulu).
    const urutan = (g: GrupJadwal) => {
      if (g.key === 'tanpa-jadwal') return 0
      if (g.key >= hariIniKey) return 2
      return g.items.some((i) => i.delivery && !['diterima', 'batal'].includes(i.delivery.status)) ? 1 : 3
    }
    return [...map.values()].sort((a, b) => {
      const beda = urutan(a) - urutan(b)
      if (beda !== 0) return beda
      return urutan(a) === 3 ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key)
    })
  }, [jadwalTersaring, hariIniKey, besokKey])

  const adaFilter =
    cari.trim() !== '' ||
    filterTanggal !== 'semua' ||
    filterStatus !== 'semua' ||
    filterSupir !== 'semua'

  function muatUlang() {
    sumber.reload()
    void refreshRingkasan()
  }

  function pilihTanggal(mode: FilterTanggal) {
    setFilterTanggal(mode)
    if (mode === 'tanggal' && !tanggalCustom) setTanggalCustom(hariIniKey)
  }

  function resetFilter() {
    setCari('')
    setFilterTanggal('semua')
    setTanggalCustom('')
    setFilterStatus('semua')
    setFilterSupir('semua')
  }

  function bukaJadwal(item: JadwalItem) {
    setTarget(item)
    const supirAwal = item.delivery?.supir_id
    setSupirId(
      supirAwal !== undefined && daftarSupir.some((s) => s.id === supirAwal) ? String(supirAwal) : '',
    )
    setWaktu(datetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)))
    setAlamat(item.sumber === 'penggantian' ? item.alamat : '')
    setHitungFisik(false)
    setGalatJadwal('')
  }

  function tutupJadwal() {
    if (aksi.loading) return
    setTarget(null)
    setGalatJadwal('')
  }

  function selesaiJadwal(teks: string) {
    setNotice({ teks, ok: true })
    setTarget(null)
    setHitungFisik(false)
    setGalatJadwal('')
    sumber.reload()
    void refreshRingkasan()
  }

  async function simpanJadwal(e: FormEvent) {
    e.preventDefault()
    if (!target || aksi.loading) return
    setGalatJadwal('')
    if (!hitungFisik) {
      setGalatJadwal('Centang pernyataan hitung fisik sesuai sebelum menjadwalkan.')
      return
    }
    if (!supirId) {
      setGalatJadwal('Pilih supir untuk pengantaran.')
      return
    }
    const idSupir = Number(supirId)
    if (!Number.isInteger(idSupir) || idSupir <= 0) {
      setGalatJadwal('Supir yang dipilih tidak valid.')
      return
    }
    const isoJadwal = keIsoLokal(waktu)
    if (!isoJadwal) {
      setGalatJadwal('Pilih tanggal dan jam pengantaran yang valid.')
      return
    }
    const targetAktif = target
    if (targetAktif.sumber === 'penggantian') {
      const alamatBersih = alamat.trim()
      if (!alamatBersih) {
        setGalatJadwal('Alamat pengantaran penggantian wajib diisi.')
        return
      }
      if (targetAktif.replacement_id === null) {
        setGalatJadwal('Data penggantian tidak lengkap.')
        return
      }
      try {
        await aksi.jalankan(() =>
          api.post<Penggantian>(`/penggantian/${targetAktif.replacement_id}/jadwalkan`, {
            hitung_fisik_sesuai: true,
            supir_id: idSupir,
            jadwal: isoJadwal,
            alamat: alamatBersih,
          }),
        )
        selesaiJadwal(
          `Jadwal penggantian #${targetAktif.replacement_id} untuk order #${targetAktif.order_id} disimpan.`,
        )
      } catch (err) {
        setGalatJadwal(pesanError(err))
      }
      return
    }
    try {
      await aksi.jalankan(() =>
        api.post<Order>(`/orders/${targetAktif.order_id}/siapkan`, {
          hitung_fisik_sesuai: true,
          supir_id: idSupir,
          jadwal: isoJadwal,
        }),
      )
      selesaiJadwal(`Jadwal order #${targetAktif.order_id} disimpan.`)
    } catch (err) {
      setGalatJadwal(pesanError(err))
    }
  }

  return (
    <>
      <PageHead
        title="Jadwal kirim"
        action={
          <button
            type="button"
            className="btn btn-outline"
            onClick={muatUlang}
            disabled={sumber.loading}
            aria-label="Muat ulang jadwal kirim"
          >
            <RefreshCw size={15} className={cn(sumber.loading && 'animate-spin')} /> Muat ulang
          </button>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}
      {sumber.error && data ? <Alert message={sumber.error} ok={false} /> : null}
      {peringatan.length > 0 ? <Alert message={peringatan.join(' ')} ok={false} /> : null}

      {sumber.loading && !data ? (
        <div className="grid gap-4 xl:grid-cols-2" aria-live="polite" aria-busy="true">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="card p-5">
              <div className="skeleton h-5 w-48 rounded-lg" />
              <div className="skeleton mt-3 h-4 w-32 rounded-lg" />
              <div className="skeleton mt-4 h-20 w-full rounded-xl" />
              <div className="skeleton mt-3 h-24 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : sumber.error && !data ? (
        <div className="card flex flex-col items-center p-6 text-center">
          <Alert message={sumber.error} ok={false} />
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={muatUlang}
            disabled={sumber.loading}
          >
            <RefreshCw size={14} /> Coba lagi
          </button>
        </div>
      ) : (
        <>
          <section className="card mb-5 p-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_170px_200px_200px]">
              <div className="sm:col-span-3 lg:col-span-1">
                <label htmlFor="jadwal-cari" className="sr-only">
                  Cari jadwal pengiriman
                </label>
                <div className="relative">
                  <Search
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                  />
                  <input
                    id="jadwal-cari"
                    className="input pr-10 pl-10"
                    value={cari}
                    onChange={(e) => setCari(e.target.value)}
                    placeholder="Cari order, pelanggan, atau alamat"
                  />
                  {cari ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon absolute top-1/2 right-1 -translate-y-1/2"
                      onClick={() => setCari('')}
                      aria-label="Hapus pencarian"
                    >
                      <X size={15} />
                    </button>
                  ) : null}
                </div>
              </div>
              <Pilih
                id="jadwal-hari-filter"
                aria-label="Filter tanggal"
                value={filterTanggal}
                onChange={(e) => pilihTanggal(e.target.value as FilterTanggal)}
              >
                {OPSI_TANGGAL.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </Pilih>
              <Pilih
                id="jadwal-status-filter"
                aria-label="Filter status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as FilterStatus)}
              >
                <option value="semua">Semua status</option>
                <option value="belum">{`Belum dijadwalkan (${belumDijadwalkan})`}</option>
                {DAFTAR_STATUS.map((status) => (
                  <option key={status} value={status}>
                    {`${DELIVERY_STATUS[status].label} (${jumlahStatus[status]})`}
                  </option>
                ))}
              </Pilih>
              <div>
                <label htmlFor="jadwal-supir-filter" className="sr-only">
                  Filter supir
                </label>
                <Pilih
                  id="jadwal-supir-filter"
                  value={filterSupir}
                  onChange={(e) => setFilterSupir(e.target.value)}
                >
                  <option value="semua">Semua supir</option>
                  <option value="belum">Belum ditugaskan</option>
                  {opsiSupir.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {`${s.nama} (${aktifSupir(s.id)} aktif)`}
                    </option>
                  ))}
                </Pilih>
              </div>
            </div>

            {adaFilter ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[var(--color-mute)]">
                {filterTanggal === 'tanggal' ? (
                  <input
                    type="date"
                    aria-label="Tanggal pengiriman"
                    className="input !w-44"
                    value={tanggalCustom}
                    onChange={(e) => setTanggalCustom(e.target.value)}
                  />
                ) : null}
                <span>
                  {angka(jadwalTersaring.length)} dari {angka(items.length)} pengiriman
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilter}>
                  <RotateCcw size={13} /> Reset filter
                </button>
              </div>
            ) : null}
          </section>

          {grup.length === 0 ? (
            items.length === 0 ? (
              <Empty
                title="Belum ada jadwal pengiriman"
                desc="Order berstatus disiapkan yang diantar atau penggantian barang akan muncul di sini setelah dibuat."
              />
            ) : (
              <Empty
                title="Tidak ada jadwal yang cocok"
                desc="Ubah filter tanggal, status, supir, atau kata pencarian."
                action={
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetFilter}>
                    <RotateCcw size={14} /> Reset filter
                  </button>
                }
              />
            )
          ) : (
            <div className="space-y-7">
              {grup.map((g) => (
                <section key={g.key}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="display text-xl font-semibold">{g.label}</h2>
                      {g.relatif ? <Badge tone="lime">{g.relatif}</Badge> : null}
                    </div>
                  </div>
                  <div className="space-y-3">
                    {g.items.map((item) => (
                      <KartuJadwal
                        key={item.key}
                        item={item}
                        namaSupir={namaSupir}
                        onJadwal={bukaJadwal}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      <Modal
        open={target !== null}
        onClose={tutupJadwal}
        title={
          target
            ? target.delivery?.status === 'gagal'
              ? 'Jadwalkan ulang pengiriman'
              : target.sumber === 'penggantian'
                ? 'Atur jadwal pengiriman pengganti'
                : 'Atur jadwal pengantaran'
            : 'Atur jadwal'
        }
        desc={
          target
            ? `${target.sumber === 'penggantian' ? `Penggantian #${target.replacement_id}, ` : ''}Order #${target.order_id}, ${target.nama_customer || 'Tanpa nama pelanggan'}`
            : undefined
        }
      >
        {target ? (
          <form onSubmit={simpanJadwal} className="space-y-4" noValidate>
            {galatJadwal ? <Alert message={galatJadwal} ok={false} /> : null}
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
              <div className="font-medium">{target.nama_customer || 'Tanpa nama pelanggan'}</div>
              <div className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--color-mute)]">
                <MapPin size={13} className="mt-0.5 shrink-0" />
                <span className="break-words">
                  {(target.sumber === 'penggantian' ? alamat || target.alamat : target.alamat) ||
                    'Alamat belum diisi'}
                </span>
              </div>
              {target.delivery?.status === 'gagal' && target.delivery.catatan_gagal ? (
                <div className="mt-2 flex items-start gap-1.5 text-xs text-[var(--color-coral)]">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>Gagal sebelumnya: {target.delivery.catatan_gagal}</span>
                </div>
              ) : null}
              {target.sumber === 'order' ? (
                <div className="mt-2 text-xs text-[var(--color-mute)]">
                  Alamat pengantaran diambil otomatis dari order.
                </div>
              ) : null}
            </div>

            <div>
              <label className="label" htmlFor="jadwal-supir">
                Supir pengantaran
              </label>
              <Pilih
                id="jadwal-supir"
                value={supirId}
                onChange={(e) => {
                  setSupirId(e.target.value)
                  if (galatJadwal) setGalatJadwal('')
                }}
                disabled={aksi.loading}
              >
                <option value="">Pilih supir</option>
                {daftarSupir.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.nama}, @{s.username}
                  </option>
                ))}
              </Pilih>
              {daftarSupir.length === 0 ? (
                <p className="mt-1.5 text-xs text-[var(--color-amber)]">
                  Belum ada supir aktif yang bisa dipilih.
                </p>
              ) : null}
            </div>

            <div>
              <label className="label" htmlFor="jadwal-waktu">
                Jadwal pengantaran
              </label>
              <input
                id="jadwal-waktu"
                type="datetime-local"
                className="input"
                value={waktu}
                onChange={(e) => {
                  setWaktu(e.target.value)
                  if (galatJadwal) setGalatJadwal('')
                }}
                disabled={aksi.loading}
              />
              <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                Bawaan satu jam dari sekarang. Penjadwalan ulang membatalkan jadwal lama yang belum
                berangkat.
              </p>
            </div>

            {target.sumber === 'penggantian' ? (
              <div>
                <label className="label" htmlFor="jadwal-alamat">
                  Alamat pengantaran pengganti
                </label>
                <textarea
                  id="jadwal-alamat"
                  className="input min-h-20"
                  value={alamat}
                  onChange={(e) => {
                    setAlamat(e.target.value)
                    if (galatJadwal) setGalatJadwal('')
                  }}
                  placeholder="Alamat pengantaran barang pengganti"
                  disabled={aksi.loading}
                />
                <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                  Alamat terisi dari data penggantian atau order asal. Wajib diisi jika kosong.
                </p>
              </div>
            ) : null}

            <label
              htmlFor="jadwal-hitung"
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm"
            >
              <input
                id="jadwal-hitung"
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-lime)]"
                checked={hitungFisik}
                onChange={(e) => {
                  setHitungFisik(e.target.checked)
                  if (galatJadwal) setGalatJadwal('')
                }}
                disabled={aksi.loading}
              />
              <span>
                <span className="font-medium">Hitung fisik sesuai</span>
                <span className="mt-0.5 block text-xs text-[var(--color-mute)]">
                  Saya sudah menghitung barang dan jumlahnya sesuai. Barang tidak boleh keluar jika belum
                  sesuai.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={tutupJadwal}
                disabled={aksi.loading}
              >
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={aksi.loading}>
                {aksi.loading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <CalendarClock size={15} />
                )}{' '}
                Simpan jadwal
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  )
}
