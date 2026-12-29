import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Banknote,
  Check,
  ClipboardCheck,
  Clock,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Truck,
  X,
} from '../../components/ikon'
import type { TipeIkon } from '../../components/ikon'
import { FileImage } from '../../components/FileImage'
import { Alert, Badge, Empty, Modal, PageHead, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import {
  DELIVERY_STATUS,
  METODE,
  PENGAMBILAN,
  jam,
  qtyFmt,
  rupiah,
  sisaWaktu,
  tanggalJam,
  teksPerjalanan,
  waLink,
  waTampil,
} from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type {
  CustomerDetail,
  Delivery,
  MetodeBayar,
  Order,
  OrderDetail,
  Pengambilan,
  User,
} from '../../lib/types'
import {
  DeliveryBadge,
  IsianOngkir,
  ItemRows,
  OrderStatusBadge,
  PaymentBadge,
  isiSetujui,
  kabarSetujui,
  ongkirAwal,
} from './shared'
import { Pilih } from '../../components/Pilih'

type Tab = 'setuju' | 'bayar' | 'bukti' | 'refund'

interface Pesan {
  teks: string
  ok: boolean
}

interface EditItem {
  product_id: number
  nama: string
  merek: string
  satuan: string
  jumlah: string
  harga_satuan: number
  harga_khusus: boolean
  /** Isian harga admin. Dikirim hanya kalau berbeda, supaya harga toko tetap dibaca dari server. */
  harga: string
}

function hargaItem(item: EditItem): number {
  return /^\d+$/.test(item.harga.trim()) ? Number(item.harga) : 0
}

const TABS: { id: Tab; label: string; icon: TipeIkon }[] = [
  { id: 'setuju', label: 'Persetujuan', icon: ClipboardCheck },
  { id: 'bayar', label: 'Pembayaran', icon: Banknote },
  { id: 'bukti', label: 'Bukti terima', icon: Truck },
  { id: 'refund', label: 'Refund', icon: RotateCcw },
]

function parseDesimal(teks: string): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (bersih === '') return null
  const n = Number(bersih)
  return Number.isFinite(n) ? n : null
}

function bulat3(n: number): number {
  return Math.round(n * 1000) / 1000
}

function urutLama(a: Order, b: Order): number {
  const beda = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  return beda !== 0 ? beda : a.id - b.id
}

function urutBaru(a: Order, b: Order): number {
  const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  return beda !== 0 ? beda : b.id - a.id
}

function deliveryTerakhir(detail: OrderDetail): Delivery | null {
  if (detail.pengiriman.length === 0) return null
  return detail.pengiriman[detail.pengiriman.length - 1]
}

function formatEta(delivery: Delivery): string | null {
  const awal = delivery.tiba_dari ? jam(delivery.tiba_dari) : null
  const akhir = delivery.tiba_sampai ? jam(delivery.tiba_sampai) : null
  if (awal && akhir) return `${awal}–${akhir}`
  return awal ?? akhir
}

function namaPelanggan(order: Order, detail?: OrderDetail, peta?: Map<number, CustomerDetail>): string {
  const namaDetail = detail?.customer?.nama?.trim()
  if (namaDetail) return namaDetail
  if (order.customer_id !== null) {
    const c = peta?.get(order.customer_id)
    if (c) return c.nama?.trim() || waTampil(c.nomor_wa)
    return `Pelanggan #${order.customer_id}`
  }
  return order.sumber === 'kasir' ? 'Pembeli kasir' : 'Pelanggan WhatsApp'
}

function waPelanggan(order: Order, detail?: OrderDetail, peta?: Map<number, CustomerDetail>): string | null {
  if (detail?.customer?.nomor_wa) return detail.customer.nomor_wa
  if (order.customer_id !== null) return peta?.get(order.customer_id)?.nomor_wa ?? null
  return null
}

function bisaTandaiLunas(detail: OrderDetail): boolean {
  const payment = detail.pembayaran
  if (!payment || payment.status === 'lunas' || payment.status === 'refund') return false
  return detail.status === 'menunggu_bayar' || detail.status === 'cek_bayar' || detail.status === 'batal'
}

function bisaRefund(detail: OrderDetail): boolean {
  const payment = detail.pembayaran
  if (!payment || payment.status === 'refund') return false
  if (payment.status === 'lunas') return detail.status === 'disiapkan' || detail.status === 'selesai'
  return detail.status === 'batal'
}

function SisaWaktuChip({ target, sekarang }: { target: string | null; sekarang: number }) {
  if (!target) return null
  const sisa = sisaWaktu(target, sekarang)
  if (sisa.detik <= 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(255,123,123,.14)] px-2.5 py-1 text-xs font-medium text-[var(--color-coral)]">
        <Clock size={13} aria-hidden="true" /> Lewat batas
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        sisa.detik <= 300 ? 'bg-[rgba(240,179,91,.14)] text-[var(--color-amber)]' : 'bg-[var(--surface-hover)] text-[var(--color-mute)]',
      )}
    >
      <Clock size={13} aria-hidden="true" /> {sisa.teks}
    </span>
  )
}

function KartuDetailBelumSiap({
  order,
  memuat,
  galat,
  onRetry,
}: {
  order: Order
  memuat: boolean
  galat: string
  onRetry: () => void
}) {
  return (
    <article className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold">Order #{order.id}</div>
          <div className="mt-1 text-xs text-[var(--color-mute)]">Rincian pesanan belum tersedia.</div>
        </div>
        <OrderStatusBadge order={order} />
      </div>
      <div className="mt-4">
        {memuat || !galat ? (
          <div role="status" className="flex items-center gap-2 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat detail order…
          </div>
        ) : (
          <>
            <Alert message={galat} ok={false} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
                <RefreshCw size={14} aria-hidden="true" /> Coba lagi
              </button>
              <Link to={`/admin/transaksi/${order.id}`} className="btn btn-ghost btn-sm">
                Buka detail
              </Link>
            </div>
          </>
        )}
      </div>
    </article>
  )
}

export default function ApprovalsPage() {
  const { refreshRingkasan } = usePandai()
  const orderSumber = useAsyncData<Order[]>(() => getAllPages<Order>('/orders'), [])
  const pelangganSumber = useAsyncData<CustomerDetail[]>(() => getAllPages<CustomerDetail>('/pelanggan'), [])
  const supirSumber = useAsyncData<User[]>(() => api.get<User[]>('/supir'), [])
  const { loading: memproses, jalankan } = useActionLoading()

  const [tab, setTab] = useState<Tab>('setuju')
  const [notice, setNotice] = useState<Pesan | null>(null)
  const [sekarang, setSekarang] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setSekarang(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const orders = useMemo(() => orderSumber.data ?? [], [orderSumber.data])
  const pelanggan = useMemo(() => pelangganSumber.data ?? [], [pelangganSumber.data])
  const petaPelanggan = useMemo(() => new Map(pelanggan.map((item) => [item.id, item])), [pelanggan])
  const petaSupir = useMemo(
    () => new Map((supirSumber.data ?? []).map((item) => [item.id, item.nama])),
    [supirSumber.data],
  )

  const menunggu = useMemo(
    () => orders.filter((order) => order.status === 'menunggu_admin').sort(urutLama),
    [orders],
  )
  const pembayaran = useMemo(
    () =>
      orders
        .filter((order) => order.status === 'cek_bayar' || order.perlu_cek_mutasi)
        .sort(urutLama),
    [orders],
  )
  const cekBukti = useMemo(
    () => orders.filter((order) => order.status === 'cek_bukti').sort(urutLama),
    [orders],
  )
  const kandidatRefund = useMemo(
    () =>
      orders.filter(
        (order) => order.status === 'batal' || order.status === 'disiapkan' || order.status === 'selesai',
      ),
    [orders],
  )

  const perluDetailIds = useMemo(() => {
    const ids = new Set<number>()
    for (const order of orders) {
      if (
        order.status === 'menunggu_admin' ||
        order.status === 'cek_bukti' ||
        order.status === 'cek_bayar' ||
        order.perlu_cek_mutasi
      ) {
        ids.add(order.id)
      }
    }
    if (tab === 'refund') {
      for (const order of kandidatRefund) ids.add(order.id)
    }
    return [...ids]
  }, [orders, kandidatRefund, tab])

  const [detailMap, setDetailMap] = useState<Map<number, OrderDetail>>(new Map())
  const [memuatDetail, setMemuatDetail] = useState(false)
  const [galatDetail, setGalatDetail] = useState('')
  const [detailNonce, setDetailNonce] = useState(0)

  useEffect(() => {
    if (orderSumber.data === null) return
    let aktif = true
    const timer = window.setTimeout(() => {
      if (!aktif) return
      if (perluDetailIds.length === 0) {
        setDetailMap(new Map())
        setMemuatDetail(false)
        setGalatDetail('')
        return
      }
      setMemuatDetail(true)
      setGalatDetail('')
      void Promise.all(
        perluDetailIds.map(async (id) => {
          try {
            const detail = await api.get<OrderDetail>(`/orders/${id}`)
            return { id, detail, error: '' }
          } catch (e) {
            return { id, detail: null, error: pesanError(e) }
          }
        }),
      )
        .then((hasil) => {
          if (!aktif) return
          const baru = new Map<number, OrderDetail>()
          const galat: string[] = []
          for (const item of hasil) {
            if (item.detail) baru.set(item.id, item.detail)
            else galat.push(`Order #${item.id}: ${item.error}`)
          }
          setDetailMap(baru)
          setGalatDetail(galat.join(' '))
        })
        .finally(() => {
          if (aktif) setMemuatDetail(false)
        })
    }, 0)
    return () => {
      aktif = false
      window.clearTimeout(timer)
    }
  }, [orderSumber.data, perluDetailIds, detailNonce])

  const refunds = useMemo(
    () =>
      kandidatRefund
        .map((order) => detailMap.get(order.id))
        .filter((detail): detail is OrderDetail => detail !== undefined && bisaRefund(detail))
        .sort(urutBaru),
    [kandidatRefund, detailMap],
  )

  const jumlah: Record<Tab, number> = {
    setuju: menunggu.length,
    bayar: pembayaran.length,
    bukti: cekBukti.length,
    refund: refunds.length,
  }

  const memuatAwal =
    (orderSumber.loading && orderSumber.data === null) ||
    (pelangganSumber.loading && pelangganSumber.data === null)
  const galatAwal =
    !memuatAwal &&
    ((orderSumber.error !== '' && orderSumber.data === null) ||
      (pelangganSumber.error !== '' && pelangganSumber.data === null))
  const pesanGalatDasar = [orderSumber.error, pelangganSumber.error, supirSumber.error]
    .filter((pesan) => pesan !== '')
    .join(' ')
  const sedangMemuat = orderSumber.loading || pelangganSumber.loading || supirSumber.loading

  const [editTarget, setEditTarget] = useState<OrderDetail | null>(null)
  const [editItems, setEditItems] = useState<EditItem[]>([])
  const [editOngkir, setEditOngkir] = useState('')
  const [isiOngkir, setIsiOngkir] = useState<Record<number, string>>({})
  const [editMetode, setEditMetode] = useState<MetodeBayar>('transfer')
  const [editPengambilan, setEditPengambilan] = useState<Pengambilan>('antar')
  const [editAlamat, setEditAlamat] = useState('')
  const [editCatatan, setEditCatatan] = useState('')
  const [editError, setEditError] = useState('')

  const [tolakTarget, setTolakTarget] = useState<OrderDetail | null>(null)
  const [tolakAlasan, setTolakAlasan] = useState('')
  const [tolakError, setTolakError] = useState('')

  const [lunasTarget, setLunasTarget] = useState<OrderDetail | null>(null)
  const [lunasNominal, setLunasNominal] = useState('')
  const [lunasRef, setLunasRef] = useState('')
  const [lunasCatatan, setLunasCatatan] = useState('')
  const [lunasError, setLunasError] = useState('')

  const [tolakBayarTarget, setTolakBayarTarget] = useState<OrderDetail | null>(null)
  const [tolakBayarAlasan, setTolakBayarAlasan] = useState('')
  const [tolakBayarError, setTolakBayarError] = useState('')

  const [linkTarget, setLinkTarget] = useState<OrderDetail | null>(null)
  const [linkError, setLinkError] = useState('')

  const [gagalTarget, setGagalTarget] = useState<OrderDetail | null>(null)
  const [gagalAksi, setGagalAksi] = useState<'kirim_ulang' | 'batal'>('kirim_ulang')
  const [gagalAlasan, setGagalAlasan] = useState('')
  const [gagalDicek, setGagalDicek] = useState(false)
  const [gagalError, setGagalError] = useState('')

  const [refundTarget, setRefundTarget] = useState<OrderDetail | null>(null)
  const [refundAlasan, setRefundAlasan] = useState('')
  const [refundKesalahan, setRefundKesalahan] = useState(false)
  const [refundNominal, setRefundNominal] = useState('')
  const [refundRef, setRefundRef] = useState('')
  const [refundError, setRefundError] = useState('')

  function muatUlang() {
    orderSumber.reload()
    pelangganSumber.reload()
    supirSumber.reload()
    void refreshRingkasan()
  }

  function muatUlangDetail() {
    setDetailNonce((n) => n + 1)
  }

  async function prosesAksi<T>(
    aksi: () => Promise<T>,
  ): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    try {
      const data = await jalankan(aksi)
      return { ok: true, data }
    } catch (e) {
      return { ok: false, error: pesanError(e) }
    }
  }

  async function prosesSetujui(detail: OrderDetail) {
    setNotice(null)
    const isi = isiSetujui(detail, isiOngkir[detail.id] ?? ongkirAwal(detail))
    if (!isi) {
      setNotice({ teks: `Isi ongkir order #${detail.id} dulu. Kalau gratis, isi 0.`, ok: false })
      return
    }
    const hasil = await prosesAksi(() => api.post<Order>(`/orders/${detail.id}/setujui`, isi))
    if (!hasil.ok) {
      setNotice({ teks: hasil.error, ok: false })
      return
    }
    setNotice({ teks: kabarSetujui(hasil.data), ok: true })
    muatUlang()
  }

  function bukaEdit(detail: OrderDetail) {
    setEditTarget(detail)
    setEditItems(
      detail.items.map((item) => ({
        product_id: item.product_id,
        nama: item.nama,
        merek: item.merek,
        satuan: item.satuan,
        jumlah: String(item.jumlah),
        harga_satuan: item.harga_satuan,
        harga_khusus: item.harga_khusus ?? false,
        harga: String(item.harga_satuan),
      })),
    )
    setEditOngkir(ongkirAwal(detail))
    setEditMetode(detail.metode_bayar)
    setEditPengambilan(detail.pengambilan)
    setEditAlamat(detail.alamat ?? '')
    setEditCatatan('')
    setEditError('')
  }

  function tutupEdit() {
    if (memproses) return
    setEditTarget(null)
    setEditError('')
  }

  const editSubtotal = useMemo(
    () =>
      editItems.reduce((total, item) => {
        const n = parseDesimal(item.jumlah)
        return total + (n !== null && n > 0 ? n : 0) * hargaItem(item)
      }, 0),
    [editItems],
  )
  const editOngkirAngka = Number(editOngkir)
  const editOngkirValid =
    editOngkir.trim() !== '' && Number.isFinite(editOngkirAngka) && Number.isInteger(editOngkirAngka) && editOngkirAngka >= 0
  const editOngkirTampil = editPengambilan === 'ambil' ? 0 : editOngkirValid ? editOngkirAngka : 0

  async function simpanEdit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!editTarget) return
    setEditError('')
    const items: { product_id: number; jumlah: number; harga?: number }[] = []
    for (const item of editItems) {
      const n = parseDesimal(item.jumlah)
      if (n === null || n <= 0) {
        setEditError(`Jumlah ${item.nama} harus lebih dari 0.`)
        return
      }
      if (Math.abs(n - bulat3(n)) > 1e-9) {
        setEditError(`Jumlah ${item.nama} maksimal 3 angka desimal.`)
        return
      }
      const harga = hargaItem(item)
      if (harga <= 0) {
        setEditError(`Harga ${item.nama} harus bilangan bulat lebih dari 0.`)
        return
      }
      const khusus = item.harga_khusus || harga !== item.harga_satuan
      items.push({ product_id: item.product_id, jumlah: bulat3(n), ...(khusus ? { harga } : {}) })
    }
    if (items.length === 0) {
      setEditError('Order harus memiliki minimal satu barang.')
      return
    }
    if (editPengambilan === 'antar' && !editOngkirValid) {
      setEditError('Ongkir harus bilangan bulat minimal 0.')
      return
    }
    if (editMetode === 'toko' && editPengambilan !== 'ambil') {
      setEditError('Bayar di toko hanya untuk pengambilan ambil sendiri.')
      return
    }
    const alamat = editAlamat.trim()
    if (editPengambilan === 'antar' && !alamat) {
      setEditError('Alamat wajib diisi untuk pesanan yang diantar.')
      return
    }
    const catatan = editCatatan.trim()
    const body: {
      items: { product_id: number; jumlah: number; harga?: number }[]
      ongkir: number
      metode_bayar: MetodeBayar
      pengambilan: Pengambilan
      alamat?: string
      catatan?: string
    } = {
      items,
      ongkir: editOngkirTampil,
      metode_bayar: editMetode,
      pengambilan: editPengambilan,
    }
    if (editPengambilan === 'antar') body.alamat = alamat
    if (catatan) body.catatan = catatan
    const hasil = await prosesAksi(() => api.post<Order>(`/orders/${editTarget.id}/ubah`, body))
    if (!hasil.ok) {
      setEditError(hasil.error)
      return
    }
    setEditTarget(null)
    setNotice({
      teks: `Order #${editTarget.id} diubah dan dikembalikan ke draf. Pelanggan perlu mengonfirmasi ulang.`,
      ok: true,
    })
    muatUlang()
  }

  function bukaTolak(detail: OrderDetail) {
    setTolakTarget(detail)
    setTolakAlasan('')
    setTolakError('')
  }

  function tutupTolak() {
    if (memproses) return
    setTolakTarget(null)
    setTolakError('')
  }

  async function simpanTolak(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!tolakTarget) return
    const alasan = tolakAlasan.trim()
    if (!alasan) {
      setTolakError('Alasan penolakan wajib diisi.')
      return
    }
    setTolakError('')
    const hasil = await prosesAksi(() =>
      api.post<Order>(`/orders/${tolakTarget.id}/tolak`, { alasan }),
    )
    if (!hasil.ok) {
      setTolakError(hasil.error)
      return
    }
    setTolakTarget(null)
    setNotice({ teks: `Order #${tolakTarget.id} ditolak dan dibatalkan.`, ok: true })
    muatUlang()
  }

  function bukaLunas(detail: OrderDetail) {
    setLunasTarget(detail)
    setLunasNominal(String(detail.pembayaran?.nominal ?? ''))
    setLunasRef(detail.pembayaran?.ref_mutasi ?? '')
    setLunasCatatan('')
    setLunasError('')
  }

  function tutupLunas() {
    if (memproses) return
    setLunasTarget(null)
    setLunasError('')
  }

  const lunasNominalAngka = Number(lunasNominal)
  const lunasNominalValid =
    lunasNominal.trim() !== '' &&
    Number.isFinite(lunasNominalAngka) &&
    Number.isInteger(lunasNominalAngka) &&
    lunasNominalAngka > 0
  const lunasBeda =
    lunasTarget?.pembayaran !== null &&
    lunasTarget?.pembayaran !== undefined &&
    lunasNominalValid &&
    lunasNominalAngka !== lunasTarget.pembayaran.nominal
  const lunasCatatanWajib = Boolean(lunasBeda)
  const lunasValid =
    lunasNominalValid && lunasRef.trim() !== '' && (!lunasCatatanWajib || lunasCatatan.trim() !== '')

  async function simpanLunas(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!lunasTarget || !lunasTarget.pembayaran) return
    if (!lunasNominalValid) {
      setLunasError('Nominal masuk harus bilangan bulat lebih dari 0.')
      return
    }
    const ref = lunasRef.trim()
    if (!ref) {
      setLunasError('Nomor referensi transfer wajib diisi.')
      return
    }
    const beda = lunasNominalAngka !== lunasTarget.pembayaran.nominal
    const catatan = lunasCatatan.trim()
    if (beda && !catatan) {
      setLunasError('Nominal berbeda dari tagihan. Isi catatan alasan menerima selisih.')
      return
    }
    setLunasError('')
    const body: { nominal_masuk: number; ref_mutasi: string; terima_selisih: boolean; catatan?: string } = {
      nominal_masuk: lunasNominalAngka,
      ref_mutasi: ref,
      terima_selisih: beda,
    }
    if (catatan) body.catatan = catatan
    const hasil = await prosesAksi(() =>
      api.post<Order>(`/orders/${lunasTarget.id}/pembayaran/lunas`, body),
    )
    if (!hasil.ok) {
      setLunasError(hasil.error)
      return
    }
    const pesan =
      lunasTarget.status === 'batal'
        ? `Pembayaran order #${lunasTarget.id} dicatat lunas dan order diaktifkan kembali.`
        : `Pembayaran order #${lunasTarget.id} ditandai lunas.`
    setLunasTarget(null)
    setNotice({ teks: pesan, ok: true })
    muatUlang()
  }

  function bukaTolakBayar(detail: OrderDetail) {
    setTolakBayarTarget(detail)
    setTolakBayarAlasan('')
    setTolakBayarError('')
  }

  function tutupTolakBayar() {
    if (memproses) return
    setTolakBayarTarget(null)
    setTolakBayarError('')
  }

  async function simpanTolakBayar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!tolakBayarTarget) return
    const alasan = tolakBayarAlasan.trim()
    if (!alasan) {
      setTolakBayarError('Alasan penolakan bukti wajib diisi.')
      return
    }
    setTolakBayarError('')
    const hasil = await prosesAksi(() =>
      api.post<Order>(`/orders/${tolakBayarTarget.id}/pembayaran/tolak`, { alasan }),
    )
    if (!hasil.ok) {
      setTolakBayarError(hasil.error)
      return
    }
    setTolakBayarTarget(null)
    setNotice({ teks: `Bukti pembayaran order #${tolakBayarTarget.id} ditolak.`, ok: true })
    muatUlang()
  }

  function bukaLink(detail: OrderDetail) {
    setLinkTarget(detail)
    setLinkError('')
  }

  function tutupLink() {
    if (memproses) return
    setLinkTarget(null)
    setLinkError('')
  }

  async function kirimLink() {
    if (!linkTarget) return
    setLinkError('')
    const hasil = await prosesAksi(() => api.post<Order>(`/orders/${linkTarget.id}/pembayaran/link`))
    if (!hasil.ok) {
      setLinkError(hasil.error)
      return
    }
    setLinkTarget(null)
    setNotice({ teks: `Link pembayaran baru untuk order #${linkTarget.id} dikirim ke pelanggan.`, ok: true })
    muatUlang()
  }

  function bukaGagal(detail: OrderDetail) {
    setGagalTarget(detail)
    setGagalAksi('kirim_ulang')
    setGagalAlasan('')
    setGagalDicek(false)
    setGagalError('')
  }

  function tutupGagal() {
    if (memproses) return
    setGagalTarget(null)
    setGagalError('')
  }

  const gagalLunas = gagalTarget?.pembayaran?.status === 'lunas'

  async function simpanGagal(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!gagalTarget) return
    const alasan = gagalAlasan.trim()
    if (!alasan) {
      setGagalError('Alasan wajib diisi.')
      return
    }
    if (gagalAksi === 'batal') {
      if (gagalLunas) {
        setGagalError('Order sudah lunas. Pilih kirim ulang.')
        return
      }
      if (!gagalDicek) {
        setGagalError('Centang konfirmasi barang sudah dicek sebelum membatalkan.')
        return
      }
    }
    setGagalError('')
    const hasil = await prosesAksi(() =>
      api.post<Order>(`/orders/${gagalTarget.id}/bukti/gagal`, {
        aksi: gagalAksi,
        alasan,
        barang_sudah_dicek: gagalAksi === 'batal' ? true : false,
      }),
    )
    if (!hasil.ok) {
      setGagalError(hasil.error)
      return
    }
    setGagalTarget(null)
    setNotice({
      teks:
        gagalAksi === 'batal'
          ? `Pengiriman gagal diputuskan batal. Order #${gagalTarget.id} dibatalkan.`
          : `Pengiriman akan dijadwalkan ulang. Order #${gagalTarget.id} kembali ke disiapkan.`,
      ok: true,
    })
    muatUlang()
  }

  async function prosesTerimaBukti(detail: OrderDetail) {
    setNotice(null)
    const hasil = await prosesAksi(() => api.post<Order>(`/orders/${detail.id}/bukti/terima`))
    if (!hasil.ok) {
      setNotice({ teks: hasil.error, ok: false })
      return
    }
    setNotice({ teks: `Bukti terima order #${detail.id} diterima. Order selesai.`, ok: true })
    muatUlang()
  }

  function bukaRefund(detail: OrderDetail) {
    setRefundTarget(detail)
    setRefundAlasan('')
    setRefundKesalahan(false)
    setRefundNominal('')
    setRefundRef('')
    setRefundError('')
  }

  function tutupRefund() {
    if (memproses) return
    setRefundTarget(null)
    setRefundError('')
  }

  const refundLunas = refundTarget?.pembayaran?.status === 'lunas'
  const refundNominalAngka = Number(refundNominal)
  const refundNominalValid =
    refundNominal.trim() !== '' &&
    Number.isFinite(refundNominalAngka) &&
    Number.isInteger(refundNominalAngka) &&
    refundNominalAngka > 0
  const refundValid = refundLunas
    ? Boolean(refundTarget && refundKesalahan)
    : refundNominalValid && refundRef.trim() !== ''

  async function simpanRefund(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!refundTarget || !refundTarget.pembayaran) return
    const alasan = refundAlasan.trim()
    if (!alasan) {
      setRefundError('Alasan refund wajib diisi.')
      return
    }
    if (refundLunas) {
      if (!refundKesalahan) {
        setRefundError('Refund setelah lunas hanya untuk kesalahan toko. Centang konfirmasi.')
        return
      }
    } else {
      if (!refundNominalValid) {
        setRefundError('Nominal masuk harus bilangan bulat lebih dari 0.')
        return
      }
      if (!refundRef.trim()) {
        setRefundError('Nomor referensi transfer wajib diisi.')
        return
      }
    }
    setRefundError('')
    const body: {
      alasan: string
      kesalahan_toko: boolean
      nominal_masuk?: number
      ref_mutasi?: string
    } = {
      alasan,
      kesalahan_toko: refundLunas ? true : false,
    }
    if (!refundLunas) {
      body.nominal_masuk = refundNominalAngka
      body.ref_mutasi = refundRef.trim()
    }
    const hasil = await prosesAksi(() =>
      api.post<Order>(`/orders/${refundTarget.id}/pembayaran/refund`, body),
    )
    if (!hasil.ok) {
      setRefundError(hasil.error)
      return
    }
    setRefundTarget(null)
    setNotice({ teks: `Refund order #${refundTarget.id} dicatat.`, ok: true })
    muatUlang()
  }

  return (
    <>
      <PageHead
        title="Antrean tindakan"
        action={
          <>
            <button type="button" className="btn btn-outline" onClick={muatUlang} disabled={sedangMemuat || memproses}>
              {sedangMemuat ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              Muat ulang
            </button>
            <Link to="/admin/transaksi" className="btn btn-ghost">
              Semua transaksi
            </Link>
          </>
        }
      />

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      {memuatAwal ? (
        <div
          role="status"
          className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]"
        >
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memuat antrean tindakan…
        </div>
      ) : galatAwal ? (
        <div className="card p-5">
          <Alert message={pesanGalatDasar || 'Gagal memuat antrean tindakan.'} ok={false} />
          <button type="button" className="btn btn-outline" onClick={muatUlang}>
            <RefreshCw size={15} aria-hidden="true" /> Coba lagi
          </button>
        </div>
      ) : (
        <>
          {pesanGalatDasar ? <Alert message={pesanGalatDasar} ok={false} /> : null}

          <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Antrean tindakan">
            {TABS.map((item) => {
              const Ikon = item.icon
              const aktif = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={aktif}
                  aria-pressed={aktif}
                  className={cn('chip', aktif && 'chip-on')}
                  onClick={() => setTab(item.id)}
                >
                  <Ikon size={14} aria-hidden="true" />
                  {item.label}
                  <span className="tnum ml-0.5 opacity-75">{qtyFmt(jumlah[item.id])}</span>
                </button>
              )
            })}
          </div>

          {memuatDetail ? (
            <div role="status" className="mb-4 flex items-center gap-2 text-xs text-[var(--color-mute)]">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Memuat rincian order…
            </div>
          ) : null}
          {galatDetail ? (
            <div className="mb-4">
              <Alert message={galatDetail} ok={false} />
              <button type="button" className="btn btn-outline btn-sm" onClick={muatUlangDetail}>
                <RefreshCw size={14} aria-hidden="true" /> Muat ulang detail
              </button>
            </div>
          ) : null}

          {tab === 'setuju' ? (
            menunggu.length > 0 ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {menunggu.map((order) => {
                  const detail = detailMap.get(order.id)
                  if (!detail) {
                    return (
                      <KartuDetailBelumSiap
                        key={order.id}
                        order={order}
                        memuat={memuatDetail}
                        galat={galatDetail}
                        onRetry={muatUlangDetail}
                      />
                    )
                  }
                  const nama = namaPelanggan(order, detail, petaPelanggan)
                  const wa = waPelanggan(order, detail, petaPelanggan)
                  return (
                    <article key={order.id} className="card flex min-w-0 flex-col p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/admin/transaksi/${order.id}`}
                              className="display text-xl font-semibold hover:text-[var(--color-lime)]"
                            >
                              {nama}
                            </Link>
                            <OrderStatusBadge order={order} />
                          </div>
                          <div className="mt-1 text-xs text-[var(--color-mute)]">
                            Order #{order.id}, masuk {tanggalJam(order.created_at)}
                          </div>
                        </div>
                        <SisaWaktuChip target={order.batas_waktu} sekarang={sekarang} />
                      </div>

                      <dl className="mt-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">WhatsApp</dt>
                          <dd className="text-right">
                            {wa ? (
                              <a
                                href={waLink(wa)}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[var(--color-sky)] hover:underline"
                              >
                                {waTampil(wa)}
                              </a>
                            ) : (
                              '-'
                            )}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Pengambilan</dt>
                          <dd className="text-right">{PENGAMBILAN[order.pengambilan]}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Metode bayar</dt>
                          <dd className="text-right">{METODE[order.metode_bayar]}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Alamat</dt>
                          <dd className="text-right">{order.alamat || '-'}</dd>
                        </div>
                        {order.pengambilan === 'antar' ? (
                          <div className="flex justify-between gap-3">
                            <dt className="text-[var(--color-mute)]">Jarak dari toko</dt>
                            <dd className="text-right">
                              {detail.perjalanan ? (
                                teksPerjalanan(detail.perjalanan)
                              ) : (
                                <span className="text-[var(--color-amber)]">Belum terbaca, cek alamatnya</span>
                              )}
                            </dd>
                          </div>
                        ) : null}
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Batas waktu</dt>
                          <dd className="text-right">
                            {order.batas_waktu ? tanggalJam(order.batas_waktu) : '-'}
                          </dd>
                        </div>
                        {detail.bon ? (
                          <div className="flex justify-between gap-3">
                            <dt className="text-[var(--color-mute)]">Bon pelanggan</dt>
                            <dd className="text-right">
                              Limit {rupiah(detail.bon.limit_bon)}, tunggakan {rupiah(detail.bon.tunggakan)}
                              {detail.bon.lewat_jatuh_tempo > 0
                                ? `, lewat tempo ${rupiah(detail.bon.lewat_jatuh_tempo)}`
                                : ''}
                              {detail.bon.belum_selesai > 0
                                ? `, order bon lain ${rupiah(detail.bon.belum_selesai)}`
                                : ''}
                              {detail.bon.lewat_limit > 0 ? (
                                <div className="font-medium text-[var(--color-coral)]">
                                  Melewati limit {rupiah(detail.bon.lewat_limit)}
                                </div>
                              ) : null}
                            </dd>
                          </div>
                        ) : null}
                      </dl>

                      <div className="mt-4">
                        <ItemRows items={detail.items} compact />
                      </div>

                      <div className="mt-4 border-t border-[var(--color-line)] pt-3">
                        <IsianOngkir
                          order={detail}
                          nilai={isiOngkir[order.id] ?? ongkirAwal(detail)}
                          onChange={(nilai) => setIsiOngkir((lama) => ({ ...lama, [order.id]: nilai }))}
                          disabled={memproses}
                        />
                      </div>

                      <div className="mt-auto flex flex-wrap gap-2 pt-4">
                        <button
                          type="button"
                          className="btn btn-primary flex-1 justify-center"
                          onClick={() => prosesSetujui(detail)}
                          disabled={memproses}
                        >
                          {memproses ? (
                            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Check size={16} aria-hidden="true" />
                          )}
                          Setujui
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => bukaEdit(detail)}
                          disabled={memproses}
                        >
                          <Pencil size={15} aria-hidden="true" /> Ubah
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => bukaTolak(detail)}
                          disabled={memproses}
                        >
                          <X size={16} aria-hidden="true" /> Tolak
                        </button>
                        <Link to={`/admin/transaksi/${order.id}`} className="btn btn-ghost">
                          Detail
                        </Link>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <Empty
                title="Tidak ada pesanan menunggu persetujuan"
                desc="Pesanan WhatsApp yang dikonfirmasi pelanggan akan muncul di sini untuk disetujui, diubah, atau ditolak."
              />
            )
          ) : null}

          {tab === 'bayar' ? (
            pembayaran.length > 0 ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {pembayaran.map((order) => {
                  const detail = detailMap.get(order.id)
                  if (!detail) {
                    return (
                      <KartuDetailBelumSiap
                        key={order.id}
                        order={order}
                        memuat={memuatDetail}
                        galat={galatDetail}
                        onRetry={muatUlangDetail}
                      />
                    )
                  }
                  const nama = namaPelanggan(order, detail, petaPelanggan)
                  const wa = waPelanggan(order, detail, petaPelanggan)
                  const payment = detail.pembayaran
                  const bisaLunas = bisaTandaiLunas(detail)
                  const bisaTolakBukti = order.status === 'cek_bayar' && payment !== null
                  const bisaLink = order.status === 'menunggu_bayar' && payment !== null
                  return (
                    <article key={order.id} className="card flex min-w-0 flex-col p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/admin/transaksi/${order.id}`}
                              className="display text-xl font-semibold hover:text-[var(--color-lime)]"
                            >
                              {nama}
                            </Link>
                            <OrderStatusBadge order={order} />
                            <PaymentBadge payment={payment} />
                          </div>
                          <div className="mt-1 text-xs text-[var(--color-mute)]">
                            Order #{order.id}, dibuat {tanggalJam(order.created_at)}
                          </div>
                        </div>
                        <SisaWaktuChip target={order.batas_waktu} sekarang={sekarang} />
                      </div>

                      {order.perlu_cek_mutasi ? (
                        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
                          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>Batas waktu lewat. Cek dulu di rekening, uangnya sudah masuk atau belum.</span>
                        </div>
                      ) : null}

                      <dl className="mt-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">WhatsApp</dt>
                          <dd className="text-right">
                            {wa ? (
                              <a
                                href={waLink(wa)}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[var(--color-sky)] hover:underline"
                              >
                                {waTampil(wa)}
                              </a>
                            ) : (
                              '-'
                            )}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Metode</dt>
                          <dd className="text-right">{METODE[order.metode_bayar]}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--color-mute)]">Batas waktu</dt>
                          <dd className="text-right">
                            {order.batas_waktu ? tanggalJam(order.batas_waktu) : '-'}
                          </dd>
                        </div>
                      </dl>

                      {payment ? (
                        <>
                          <div className="mt-4 grid gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-3">
                            <div>
                              <div className="text-xs text-[var(--color-mute)]">Nominal tagihan</div>
                              <div className="tnum mt-1 font-semibold">{rupiah(payment.nominal)}</div>
                            </div>
                            <div>
                              <div className="text-xs text-[var(--color-mute)]">Nominal masuk</div>
                              <div className="tnum mt-1 font-semibold">
                                {payment.nominal_masuk !== null ? rupiah(payment.nominal_masuk) : '-'}
                              </div>
                            </div>
                            <div>
                              <div className="text-xs text-[var(--color-mute)]">Total order</div>
                              <div className="tnum mt-1 font-semibold">{rupiah(order.total)}</div>
                            </div>
                          </div>

                          <dl className="mt-3 grid gap-2 text-sm">
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Nomor referensi</dt>
                              <dd className="text-right">{payment.ref_mutasi || '-'}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Link kedaluwarsa</dt>
                              <dd className="text-right">
                                {payment.link_kedaluwarsa ? tanggalJam(payment.link_kedaluwarsa) : 'Tanpa link'}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Percobaan link</dt>
                              <dd className="tnum text-right">{payment.link_percobaan}</dd>
                            </div>
                            {payment.catatan ? (
                              <div className="flex justify-between gap-3">
                                <dt className="text-[var(--color-mute)]">Catatan</dt>
                                <dd className="text-right">{payment.catatan}</dd>
                              </div>
                            ) : null}
                          </dl>

                          <div className="mt-4">
                            {payment.bukti_path ? (
                              <FileImage
                                path={payment.bukti_path}
                                alt={`Bukti pembayaran order #${order.id}`}
                                className="h-44 w-full rounded-xl border border-[var(--color-line)] object-cover"
                              />
                            ) : (
                              <div className="grid h-32 place-items-center rounded-xl border border-dashed border-[var(--color-line2)] px-3 text-center text-xs text-[var(--color-mute)]">
                                Belum ada bukti pembayaran.
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="mt-4">
                          <Alert message="Order ini belum memiliki data tagihan pembayaran." ok={false} />
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap gap-2 pt-4">
                        {bisaLunas ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => bukaLunas(detail)}
                            disabled={memproses}
                          >
                            <ShieldCheck size={16} aria-hidden="true" /> Tandai lunas
                          </button>
                        ) : null}
                        {bisaTolakBukti ? (
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => bukaTolakBayar(detail)}
                            disabled={memproses}
                          >
                            <X size={16} aria-hidden="true" /> Tolak bukti
                          </button>
                        ) : null}
                        {bisaLink ? (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => bukaLink(detail)}
                            disabled={memproses}
                          >
                            <Link2 size={15} aria-hidden="true" /> Kirim link baru
                          </button>
                        ) : null}
                        <Link to={`/admin/transaksi/${order.id}`} className="btn btn-ghost">
                          Detail
                        </Link>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <Empty
                title="Tidak ada pembayaran menunggu verifikasi"
                desc="Bukti transfer atau order yang perlu dicek di rekening akan muncul di sini."
              />
            )
          ) : null}

          {tab === 'bukti' ? (
            cekBukti.length > 0 ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {cekBukti.map((order) => {
                  const detail = detailMap.get(order.id)
                  if (!detail) {
                    return (
                      <KartuDetailBelumSiap
                        key={order.id}
                        order={order}
                        memuat={memuatDetail}
                        galat={galatDetail}
                        onRetry={muatUlangDetail}
                      />
                    )
                  }
                  const nama = namaPelanggan(order, detail, petaPelanggan)
                  const wa = waPelanggan(order, detail, petaPelanggan)
                  const delivery = deliveryTerakhir(detail)
                  const supirNama = delivery ? petaSupir.get(delivery.supir_id) : undefined
                  const eta = delivery ? formatEta(delivery) : null
                  const bisaTerima = delivery?.status === 'bukti_masuk'
                  const bisaPutuskan =
                    delivery !== null && (delivery.status === 'bukti_masuk' || delivery.status === 'gagal')
                  return (
                    <article key={order.id} className="card flex min-w-0 flex-col p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/admin/transaksi/${order.id}`}
                              className="display text-xl font-semibold hover:text-[var(--color-lime)]"
                            >
                              {nama}
                            </Link>
                            <OrderStatusBadge order={order} />
                            {delivery ? <DeliveryBadge delivery={delivery} /> : null}
                          </div>
                          <div className="mt-1 text-xs text-[var(--color-mute)]">
                            Order #{order.id}, {wa ? waTampil(wa) : 'tanpa WhatsApp'}
                          </div>
                        </div>
                        <Badge
                          tone={
                            delivery?.status === 'bukti_masuk'
                              ? 'amber'
                              : delivery?.status === 'gagal'
                                ? 'coral'
                                : 'neutral'
                          }
                        >
                          {delivery
                            ? delivery.status === 'bukti_masuk'
                              ? 'Perlu dicek'
                              : DELIVERY_STATUS[delivery.status].label
                            : 'Tanpa pengiriman'}
                        </Badge>
                      </div>

                      {delivery ? (
                        <>
                          <dl className="mt-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Supir</dt>
                              <dd className="text-right">
                                {supirNama ? `${supirNama}, ID ${delivery.supir_id}` : `Supir ID ${delivery.supir_id}`}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Jadwal</dt>
                              <dd className="text-right">{tanggalJam(delivery.jadwal)}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">ETA</dt>
                              <dd className="text-right">{eta ?? '-'}</dd>
                            </div>
                            {delivery.replacement_id ? (
                              <div className="flex justify-between gap-3">
                                <dt className="text-[var(--color-mute)]">Penggantian</dt>
                                <dd className="tnum text-right">#{delivery.replacement_id}</dd>
                              </div>
                            ) : null}
                          </dl>

                          {delivery.catatan_gagal ? (
                            <div className="mt-3">
                              <Alert
                                message={`Catatan gagal kirim: ${delivery.catatan_gagal}`}
                                ok={false}
                              />
                            </div>
                          ) : null}

                          <div className="mt-4">
                            {delivery.foto_path ? (
                              <FileImage
                                path={delivery.foto_path}
                                alt={`Bukti terima order #${order.id}`}
                                className="h-52 w-full rounded-xl border border-[var(--color-line)] object-cover"
                              />
                            ) : (
                              <div className="grid h-40 place-items-center rounded-xl border border-dashed border-[var(--color-line2)] px-3 text-center text-xs text-[var(--color-mute)]">
                                Tidak ada foto bukti terima.
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="mt-4">
                          <Alert message="Data pengiriman untuk order ini belum tersedia." ok={false} />
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap gap-2 pt-4">
                        {bisaTerima ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => prosesTerimaBukti(detail)}
                            disabled={memproses}
                          >
                            {memproses ? (
                              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check size={16} aria-hidden="true" />
                            )}
                            Terima bukti
                          </button>
                        ) : null}
                        {bisaPutuskan ? (
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => bukaGagal(detail)}
                            disabled={memproses}
                          >
                            <X size={16} aria-hidden="true" /> Putuskan gagal
                          </button>
                        ) : null}
                        <Link to={`/admin/transaksi/${order.id}`} className="btn btn-ghost">
                          Detail
                        </Link>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <Empty
                title="Tidak ada bukti terima menunggu verifikasi"
                desc="Bukti pengantaran dari supir atau laporan gagal kirim akan muncul di sini."
              />
            )
          ) : null}

          {tab === 'refund' ? (
            memuatDetail && refunds.length === 0 ? (
              <div
                role="status"
                className="card flex items-center justify-center gap-2 px-5 py-10 text-sm text-[var(--color-mute)]"
              >
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Memeriksa order yang memenuhi syarat refund…
              </div>
            ) : refunds.length > 0 ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {refunds.map((detail) => {
                  const order = detail
                  const payment = detail.pembayaran
                  const nama = namaPelanggan(order, detail, petaPelanggan)
                  const wa = waPelanggan(order, detail, petaPelanggan)
                  return (
                    <article key={order.id} className="card flex min-w-0 flex-col p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/admin/transaksi/${order.id}`}
                              className="display text-xl font-semibold hover:text-[var(--color-lime)]"
                            >
                              {nama}
                            </Link>
                            <OrderStatusBadge order={order} />
                            <PaymentBadge payment={payment} />
                          </div>
                          <div className="mt-1 text-xs text-[var(--color-mute)]">
                            Order #{order.id}, {wa ? waTampil(wa) : 'tanpa WhatsApp'}
                          </div>
                        </div>
                        {payment ? (
                          <span className="tnum text-lg font-semibold text-[var(--color-coral)]">
                            {rupiah(payment.nominal_masuk ?? payment.nominal)}
                          </span>
                        ) : null}
                      </div>

                      <dl className="mt-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
                        {payment ? (
                          <>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Nominal tagihan</dt>
                              <dd className="tnum text-right">{rupiah(payment.nominal)}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Nominal masuk</dt>
                              <dd className="tnum text-right">
                                {payment.nominal_masuk !== null ? rupiah(payment.nominal_masuk) : '-'}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[var(--color-mute)]">Nomor referensi</dt>
                              <dd className="text-right">{payment.ref_mutasi || '-'}</dd>
                            </div>
                            {payment.catatan ? (
                              <div className="flex justify-between gap-3">
                                <dt className="text-[var(--color-mute)]">Catatan</dt>
                                <dd className="text-right">{payment.catatan}</dd>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                        {order.alasan_batal ? (
                          <div className="flex justify-between gap-3">
                            <dt className="text-[var(--color-mute)]">Alasan batal</dt>
                            <dd className="text-right">{order.alasan_batal}</dd>
                          </div>
                        ) : null}
                      </dl>

                      <p className="mt-3 text-sm leading-relaxed text-[var(--color-mute)]">
                        {payment?.status === 'lunas'
                          ? 'Pembayaran sudah lunas. Refund hanya untuk kesalahan toko dan order berstatus disiapkan atau selesai.'
                          : 'Order dibatalkan. Isi data uang yang telat masuk untuk mencatat refund.'}
                      </p>

                      <div className="mt-auto flex flex-wrap gap-2 pt-4">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => bukaRefund(detail)}
                          disabled={memproses}
                        >
                          <RotateCcw size={16} aria-hidden="true" /> Proses refund
                        </button>
                        <Link to={`/admin/transaksi/${order.id}`} className="btn btn-ghost">
                          Detail
                        </Link>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <Empty
                title="Tidak ada refund yang perlu diproses"
                desc="Order batal dengan pembayaran belum refund atau order lunas yang memenuhi syarat refund kesalahan toko akan muncul di sini."
              />
            )
          ) : null}
        </>
      )}

      <Modal
        open={editTarget !== null}
        onClose={tutupEdit}
        title="Ubah pesanan"
        desc={editTarget ? `Order #${editTarget.id}, ${namaPelanggan(editTarget, editTarget, petaPelanggan)}` : undefined}
        wide
      >
        {editTarget ? (
          <form onSubmit={simpanEdit}>
            {editError ? <Alert message={editError} ok={false} /> : null}
            <div className="space-y-3">
              {editItems.map((item, index) => (
                <div key={item.product_id} className="rounded-xl border border-[var(--color-line)] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">{item.nama}</div>
                      <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                        #{item.product_id}, {item.merek}, {rupiah(item.harga_satuan)} / {item.satuan}
                      </div>
                    </div>
                    <div className="tnum text-sm font-medium">
                      {rupiah((parseDesimal(item.jumlah) ?? 0) * hargaItem(item))}
                    </div>
                  </div>
                  <div className="mt-3 grid max-w-sm grid-cols-2 gap-3">
                    <div>
                      <label className="label" htmlFor={`edit-qty-${item.product_id}`}>
                        Qty ({item.satuan})
                      </label>
                      <input
                        id={`edit-qty-${item.product_id}`}
                        type="number"
                        min="0.001"
                        step="any"
                        className="input tnum"
                        value={item.jumlah}
                        onChange={(e) =>
                          setEditItems((rows) =>
                            rows.map((row, i) => (i === index ? { ...row, jumlah: e.target.value } : row)),
                          )
                        }
                        required
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor={`edit-harga-${item.product_id}`}>
                        Harga / {item.satuan}
                      </label>
                      <input
                        id={`edit-harga-${item.product_id}`}
                        type="number"
                        min="1"
                        step="1"
                        className="input tnum"
                        value={item.harga}
                        onChange={(e) =>
                          setEditItems((rows) =>
                            rows.map((row, i) => (i === index ? { ...row, harga: e.target.value } : row)),
                          )
                        }
                        required
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="edit-metode">
                  Metode bayar
                </label>
                <Pilih
                  id="edit-metode"
                  value={editMetode}
                  onChange={(e) => setEditMetode(e.target.value as MetodeBayar)}
                >
                  <option value="transfer">{METODE.transfer}</option>
                  <option value="bon">{METODE.bon}</option>
                  <option value="toko">{METODE.toko}</option>
                </Pilih>
              </div>
              <div>
                <label className="label" htmlFor="edit-pengambilan">
                  Pengambilan
                </label>
                <Pilih
                  id="edit-pengambilan"
                  value={editPengambilan}
                  onChange={(e) => setEditPengambilan(e.target.value as Pengambilan)}
                >
                  <option value="antar">{PENGAMBILAN.antar}</option>
                  <option value="ambil">{PENGAMBILAN.ambil}</option>
                </Pilih>
              </div>
              <div>
                <label className="label" htmlFor="edit-ongkir">
                  Ongkir
                </label>
                <input
                  id="edit-ongkir"
                  type="number"
                  min={0}
                  step={1}
                  className="input"
                  value={editOngkir}
                  onChange={(e) => setEditOngkir(e.target.value)}
                  disabled={editPengambilan === 'ambil'}
                  required={editPengambilan === 'antar'}
                />
                {editPengambilan === 'ambil' ? (
                  <p className="mt-1 text-xs text-[var(--color-mute)]">
                    Ambil sendiri, tanpa ongkir.
                  </p>
                ) : editTarget.perjalanan ? (
                  <p className="mt-1 text-xs text-[var(--color-mute)]">Jaraknya {teksPerjalanan(editTarget.perjalanan)}.</p>
                ) : null}
              </div>
              <div>
                <label className="label" htmlFor="edit-alamat">
                  Alamat
                </label>
                <input
                  id="edit-alamat"
                  className="input"
                  value={editAlamat}
                  onChange={(e) => setEditAlamat(e.target.value)}
                  placeholder={editPengambilan === 'antar' ? 'Wajib untuk pengantaran' : 'Tidak diperlukan'}
                  disabled={editPengambilan === 'ambil'}
                  required={editPengambilan === 'antar'}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="edit-catatan">
                  Catatan untuk pelanggan
                </label>
                <textarea
                  id="edit-catatan"
                  className="input min-h-20"
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  placeholder="Opsional, dikirim bersama pemberitahuan perubahan"
                />
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[var(--color-line)] pt-4">
              <div>
                <div className="text-sm text-[var(--color-mute)]">Total setelah perubahan</div>
                <div className="text-xs text-[var(--color-mute)]">
                  Barang {rupiah(editSubtotal)}, ongkir {rupiah(editOngkirTampil)}
                </div>
              </div>
              <span className="tnum text-xl font-semibold">{rupiah(editSubtotal + editOngkirTampil)}</span>
            </div>
            <p className="mt-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-xs leading-relaxed text-[var(--color-sky)]">
              Order dikembalikan ke draf setelah diubah. Pelanggan harus mengonfirmasi ulang sebelum pesanan kembali masuk antrean persetujuan.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupEdit} disabled={memproses}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={memproses || editItems.length === 0}>
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                Simpan perubahan
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={tolakTarget !== null}
        onClose={tutupTolak}
        title="Tolak pesanan"
        desc={tolakTarget ? `Order #${tolakTarget.id}, ${namaPelanggan(tolakTarget, tolakTarget, petaPelanggan)}` : undefined}
      >
        <form onSubmit={simpanTolak}>
          {tolakError ? <Alert message={tolakError} ok={false} /> : null}
          <label className="label" htmlFor="tolak-alasan">
            Alasan penolakan
          </label>
          <textarea
            id="tolak-alasan"
            className="input min-h-24"
            value={tolakAlasan}
            onChange={(e) => setTolakAlasan(e.target.value)}
            placeholder="Contoh: stok habis, alamat di luar jangkauan, atau pelanggan meminta batal."
            required
          />
          <p className="mt-2 text-xs text-[var(--color-mute)]">
            Pesanan dibatalkan dan alasan dikirim ke pelanggan melalui WhatsApp.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupTolak} disabled={memproses}>
              Kembali
            </button>
            <button type="submit" className="btn btn-danger" disabled={memproses || !tolakAlasan.trim()}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Tolak pesanan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={lunasTarget !== null}
        onClose={tutupLunas}
        title="Tandai pembayaran lunas"
        desc={
          lunasTarget ? `Order #${lunasTarget.id}, ${namaPelanggan(lunasTarget, lunasTarget, petaPelanggan)}` : undefined
        }
      >
        {lunasTarget?.pembayaran ? (
          <form onSubmit={simpanLunas}>
            {lunasError ? <Alert message={lunasError} ok={false} /> : null}
            <div className="mb-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs text-[var(--color-mute)]">Tagihan</div>
                <div className="tnum mt-1 text-lg font-semibold">{rupiah(lunasTarget.pembayaran.nominal)}</div>
              </div>
              <div>
                <div className="text-xs text-[var(--color-mute)]">Status order</div>
                <div className="mt-1">
                  <OrderStatusBadge order={lunasTarget} />
                </div>
              </div>
            </div>
            <label className="label" htmlFor="lunas-nominal">
              Nominal uang masuk
            </label>
            <input
              id="lunas-nominal"
              type="number"
              min={1}
              step={1}
              className="input"
              value={lunasNominal}
              onChange={(e) => setLunasNominal(e.target.value)}
              required
            />
            <label className="label mt-3" htmlFor="lunas-ref">
              Nomor referensi transfer
            </label>
            <input
              id="lunas-ref"
              className="input"
              value={lunasRef}
              onChange={(e) => setLunasRef(e.target.value)}
              placeholder="Lihat di m-banking atau buku rekening"
              required
            />
            {lunasBeda ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Nominal berbeda {rupiah(Math.abs(lunasNominalAngka - lunasTarget.pembayaran.nominal))} dari tagihan.
                  Selisih akan diterima otomatis; catatan wajib diisi.
                </span>
              </div>
            ) : null}
            <label className="label mt-3" htmlFor="lunas-catatan">
              Catatan {lunasCatatanWajib ? '(wajib)' : '(opsional)'}
            </label>
            <textarea
              id="lunas-catatan"
              className="input min-h-20"
              value={lunasCatatan}
              onChange={(e) => setLunasCatatan(e.target.value)}
              placeholder={
                lunasCatatanWajib
                  ? 'Jelaskan alasan menerima selisih nominal.'
                  : 'Catatan tambahan untuk pencatatan.'
              }
              required={lunasCatatanWajib}
            />
            <p className="mt-2 text-xs text-[var(--color-mute)]">
              Pastikan uangnya sudah masuk rekening sebelum menandai lunas.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupLunas} disabled={memproses}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={memproses || !lunasValid}>
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                <Banknote size={16} aria-hidden="true" /> Tandai lunas
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={tolakBayarTarget !== null}
        onClose={tutupTolakBayar}
        title="Tolak bukti pembayaran"
        desc={
          tolakBayarTarget
            ? `Order #${tolakBayarTarget.id}, ${namaPelanggan(tolakBayarTarget, tolakBayarTarget, petaPelanggan)}`
            : undefined
        }
      >
        <form onSubmit={simpanTolakBayar}>
          {tolakBayarError ? <Alert message={tolakBayarError} ok={false} /> : null}
          <label className="label" htmlFor="tolak-bayar-alasan">
            Alasan penolakan
          </label>
          <textarea
            id="tolak-bayar-alasan"
            className="input min-h-24"
            value={tolakBayarAlasan}
            onChange={(e) => setTolakBayarAlasan(e.target.value)}
            placeholder="Contoh: foto buram, nominal tidak sesuai, atau bukan bukti transfer."
            required
          />
          <p className="mt-2 text-xs text-[var(--color-mute)]">
            Order kembali ke menunggu pembayaran dan pelanggan dapat mengunggah bukti baru.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={tutupTolakBayar} disabled={memproses}>
              Kembali
            </button>
            <button type="submit" className="btn btn-danger" disabled={memproses || !tolakBayarAlasan.trim()}>
              {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              Tolak bukti
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={linkTarget !== null}
        onClose={tutupLink}
        title="Kirim link bukti bayar baru"
        desc={linkTarget ? `Order #${linkTarget.id}, ${namaPelanggan(linkTarget, linkTarget, petaPelanggan)}` : undefined}
      >
        {linkTarget ? (
          <>
            {linkError ? <Alert message={linkError} ok={false} /> : null}
            <div className="flex items-start gap-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-sm text-[var(--color-sky)]">
              <Link2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Link upload bukti yang lama akan langsung tidak berlaku. Status dan batas waktu pembayaran tidak berubah.
                Link hanya bisa dibuat kalau alamat web toko sudah diatur di server.
              </span>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupLink} disabled={memproses}>
                Batal
              </button>
              <button type="button" className="btn btn-primary" onClick={kirimLink} disabled={memproses}>
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                <Link2 size={15} aria-hidden="true" /> Kirim link baru
              </button>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal
        open={gagalTarget !== null}
        onClose={tutupGagal}
        title="Putuskan gagal kirim"
        desc={gagalTarget ? `Order #${gagalTarget.id}, ${namaPelanggan(gagalTarget, gagalTarget, petaPelanggan)}` : undefined}
      >
        {gagalTarget ? (
          <form onSubmit={simpanGagal}>
            {gagalError ? <Alert message={gagalError} ok={false} /> : null}
            {deliveryTerakhir(gagalTarget)?.catatan_gagal ? (
              <div className="mb-4 rounded-xl border border-[rgba(255,123,123,.24)] bg-[rgba(255,123,123,.09)] p-3 text-sm text-[var(--color-coral)]">
                Catatan supir: {deliveryTerakhir(gagalTarget)?.catatan_gagal}
              </div>
            ) : null}
            <fieldset>
              <legend className="label">Keputusan</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
                  <input
                    type="radio"
                    name="aksi-gagal"
                    className="mt-0.5 size-4 accent-[var(--color-lime)]"
                    checked={gagalAksi === 'kirim_ulang'}
                    onChange={() => setGagalAksi('kirim_ulang')}
                  />
                  <span>
                    <span className="block font-medium">Kirim ulang</span>
                    <span className="text-xs text-[var(--color-mute)]">
                      Order kembali ke disiapkan untuk dihitung fisik dan dijadwalkan lagi.
                    </span>
                  </span>
                </label>
                <label
                  className={cn(
                    'flex items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm',
                    gagalLunas ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                  )}
                >
                  <input
                    type="radio"
                    name="aksi-gagal"
                    className="mt-0.5 size-4 accent-[var(--color-lime)]"
                    checked={gagalAksi === 'batal'}
                    onChange={() => setGagalAksi('batal')}
                    disabled={gagalLunas}
                  />
                  <span>
                    <span className="block font-medium">Batalkan order</span>
                    <span className="text-xs text-[var(--color-mute)]">
                      {gagalLunas
                        ? 'Order lunas yang gagal kirim hanya boleh dikirim ulang.'
                        : 'Stok dilepas setelah barang yang kembali dicek.'}
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
            {gagalAksi === 'batal' && !gagalLunas ? (
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-lime)]"
                  checked={gagalDicek}
                  onChange={(e) => setGagalDicek(e.target.checked)}
                />
                <span>Barang yang dikembalikan sudah dicek di toko sebelum stok dilepas.</span>
              </label>
            ) : null}
            <label className="label mt-3" htmlFor="gagal-alasan">
              Alasan
            </label>
            <textarea
              id="gagal-alasan"
              className="input min-h-24"
              value={gagalAlasan}
              onChange={(e) => setGagalAlasan(e.target.value)}
              placeholder="Contoh: alamat tidak ditemukan atau penerima menolak barang."
              required
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupGagal} disabled={memproses}>
                Kembali
              </button>
              <button
                type="submit"
                className={gagalAksi === 'batal' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={
                  memproses ||
                  !gagalAlasan.trim() ||
                  (gagalAksi === 'batal' && (gagalLunas || !gagalDicek))
                }
              >
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                {gagalAksi === 'batal' ? 'Batalkan order' : 'Kirim ulang'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={refundTarget !== null}
        onClose={tutupRefund}
        title="Proses refund"
        desc={refundTarget ? `Order #${refundTarget.id}, ${namaPelanggan(refundTarget, refundTarget, petaPelanggan)}` : undefined}
      >
        {refundTarget?.pembayaran ? (
          <form onSubmit={simpanRefund}>
            {refundError ? <Alert message={refundError} ok={false} /> : null}
            <div className="mb-4 grid gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs text-[var(--color-mute)]">Status pembayaran</div>
                <div className="mt-1">
                  <PaymentBadge payment={refundTarget.pembayaran} />
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--color-mute)]">Nominal</div>
                <div className="tnum mt-1 font-semibold">{rupiah(refundTarget.pembayaran.nominal)}</div>
              </div>
            </div>
            {refundLunas ? (
              <div className="flex items-start gap-3 rounded-xl border border-[rgba(240,179,91,.25)] bg-[rgba(240,179,91,.08)] p-3 text-sm text-[var(--color-amber)]">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Pembayaran sudah lunas. Refund hanya untuk kesalahan toko dan hanya berlaku untuk order berstatus
                  disiapkan atau selesai. Barang pengganti yang masih diproses harus dibatalkan lebih dulu.
                </span>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3 rounded-xl border border-[rgba(112,196,255,.2)] bg-[rgba(112,196,255,.07)] p-3 text-sm text-[var(--color-sky)]">
                  <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Order batal. Isi jumlah dan nomor referensi uang yang telat masuk.</span>
                </div>
                <label className="label mt-3" htmlFor="refund-nominal">
                  Nominal masuk
                </label>
                <input
                  id="refund-nominal"
                  type="number"
                  min={1}
                  step={1}
                  className="input"
                  value={refundNominal}
                  onChange={(e) => setRefundNominal(e.target.value)}
                  required
                />
                <label className="label mt-3" htmlFor="refund-ref">
                  Nomor referensi transfer
                </label>
                <input
                  id="refund-ref"
                  className="input"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  placeholder="Lihat di m-banking atau buku rekening"
                  required
                />
              </>
            )}
            {refundLunas ? (
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--color-line2)] p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-lime)]"
                  checked={refundKesalahan}
                  onChange={(e) => setRefundKesalahan(e.target.checked)}
                />
                <span>Refund ini karena kesalahan toko dan dana dikembalikan manual oleh admin.</span>
              </label>
            ) : null}
            <label className="label mt-3" htmlFor="refund-alasan">
              Alasan refund
            </label>
            <textarea
              id="refund-alasan"
              className="input min-h-24"
              value={refundAlasan}
              onChange={(e) => setRefundAlasan(e.target.value)}
              placeholder="Contoh: barang rusak dari toko atau pelanggan membatalkan sebelum barang dikirim."
              required
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={tutupRefund} disabled={memproses}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={memproses || !refundAlasan.trim() || !refundValid}>
                {memproses ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                <RotateCcw size={16} aria-hidden="true" /> Konfirmasi refund
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  )
}
