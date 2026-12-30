import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Bell,
  Check,
  Clock3,
  FileText,
  HandCoins,
  Loader2,
  MessageCircle,
  Phone,
  Receipt,
  RefreshCw,
  Search,
} from '../../components/ikon'
import { Alert, Badge, Empty, Modal, PageHead, Ringkas, cn } from '../../components/ui'
import { api, getAllPages, pesanError } from '../../lib/api'
import { cetakNotaPdf, dataNotaDariOrder, type InfoTokoNota } from '../../lib/notaPdf'
import {
  angka,
  rupiah,
  statusBon,
  tanggalAngka,
  tanggalJam,
  waLink,
  waTampil,
} from '../../lib/format'
import { useActionLoading, useAsyncData, useKunciTransaksi } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import type { Debt, OrderDetail, Reminder, Tone } from '../../lib/types'

type Tab = 'bon' | 'pengingat'
type FilterBon = 'semua' | 'aktif' | 'lewat' | 'lunas'
type FilterPengingat = 'semua' | Reminder['status']

interface Pesan {
  teks: string
  ok: boolean
}

const TAB: { id: Tab; label: string }[] = [
  { id: 'bon', label: 'Bon' },
  { id: 'pengingat', label: 'Pengingat' },
]

const OPSI_BON: { nilai: FilterBon; label: string }[] = [
  { nilai: 'semua', label: 'Semua' },
  { nilai: 'aktif', label: 'Aktif' },
  { nilai: 'lewat', label: 'Lewat tempo' },
  { nilai: 'lunas', label: 'Lunas' },
]

const OPSI_PENGINGAT: { nilai: FilterPengingat; label: string }[] = [
  { nilai: 'semua', label: 'Semua' },
  { nilai: 'draf', label: 'Draf' },
  { nilai: 'disetujui', label: 'Disetujui' },
  { nilai: 'terkirim', label: 'Terkirim' },
]

const STATUS_PENGINGAT: Record<Reminder['status'], { label: string; tone: Tone }> = {
  draf: { label: 'Draf', tone: 'amber' },
  disetujui: { label: 'Disetujui', tone: 'sky' },
  terkirim: { label: 'Terkirim', tone: 'lime' },
}

const URUTAN_BON: Record<'aktif' | 'lewat' | 'lunas', number> = { lewat: 0, aktif: 1, lunas: 2 }
const URUTAN_PENGINGAT: Record<Reminder['status'], number> = { draf: 0, disetujui: 1, terkirim: 2 }

function kunciStatusBon(bon: Debt): 'aktif' | 'lewat' | 'lunas' {
  const label = statusBon(bon).label
  if (label === 'Lunas') return 'lunas'
  if (label === 'Lewat jatuh tempo') return 'lewat'
  return 'aktif'
}

function namaPelanggan(bon: Debt): string {
  return bon.nama?.trim() || `Pelanggan #${bon.customer_id}`
}

function metaPengingat(status: Reminder['status']): { label: string; tone: Tone } {
  if (status === 'draf') return STATUS_PENGINGAT.draf
  if (status === 'disetujui') return STATUS_PENGINGAT.disetujui
  if (status === 'terkirim') return STATUS_PENGINGAT.terkirim
  return { label: status, tone: 'neutral' }
}

export default function CashPage() {
  const { refreshRingkasan } = usePandai()
  const [tab, setTab] = useState<Tab>('bon')
  const [notice, setNotice] = useState<Pesan | null>(null)

  const bonSumber = useAsyncData<Debt[]>(() => getAllPages<Debt>('/bon', { belum_lunas: false }), [])
  const pengingatSumber = useAsyncData<Reminder[]>(() => getAllPages<Reminder>('/pengingat'), [])

  const debts = useMemo(() => bonSumber.data ?? [], [bonSumber.data])
  const pengingat = useMemo(() => pengingatSumber.data ?? [], [pengingatSumber.data])
  const petaBon = useMemo(() => new Map(debts.map((bon) => [bon.id, bon])), [debts])

  const [cariBon, setCariBon] = useState('')
  const [filterBon, setFilterBon] = useState<FilterBon>('semua')
  const [filterPengingat, setFilterPengingat] = useState<FilterPengingat>('semua')

  const statBon = useMemo(() => {
    let sisa = 0
    let aktif = 0
    let lewat = 0
    for (const bon of debts) {
      sisa += bon.sisa
      const kunci = kunciStatusBon(bon)
      if (kunci === 'lewat') lewat += 1
      else if (kunci === 'aktif') aktif += 1
    }
    return { sisa, aktif, lewat }
  }, [debts])

  const bonTersaring = useMemo(() => {
    const q = cariBon.trim().toLowerCase()
    return debts
      .filter((bon) => {
        if (filterBon !== 'semua' && kunciStatusBon(bon) !== filterBon) return false
        if (!q) return true
        const teks = `${bon.nama ?? ''} ${bon.nomor_wa} ${bon.order_id} ${bon.id}`.toLowerCase()
        return teks.includes(q)
      })
      .sort((a, b) => {
        const status = URUTAN_BON[kunciStatusBon(a)] - URUTAN_BON[kunciStatusBon(b)]
        if (status !== 0) return status
        const tempo = a.jatuh_tempo.localeCompare(b.jatuh_tempo)
        if (tempo !== 0) return tempo
        return b.id - a.id
      })
  }, [debts, cariBon, filterBon])

  const pengingatTersaring = useMemo(
    () =>
      pengingat
        .filter((item) => filterPengingat === 'semua' || item.status === filterPengingat)
        .sort((a, b) => {
          const status = URUTAN_PENGINGAT[a.status] - URUTAN_PENGINGAT[b.status]
          if (status !== 0) return status
          const beda = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          return beda !== 0 ? beda : b.id - a.id
        }),
    [pengingat, filterPengingat],
  )

  const [targetBon, setTargetBon] = useState<Debt | null>(null)
  const [jumlahBayar, setJumlahBayar] = useState('')
  const [umpanBayar, setUmpanBayar] = useState<Pesan | null>(null)
  const { loading: menyimpanBayar, jalankan: jalankanBayar } = useActionLoading()

  const [pengingatProses, setPengingatProses] = useState<number | null>(null)
  const [cetakBonId, setCetakBonId] = useState<number | null>(null)
  const tokoSumber = useAsyncData<InfoTokoNota>(() => api.get<InfoTokoNota>('/publik/beranda'), [])
  const { user } = usePandai()

  async function cetakNotaBon(bon: Debt) {
    if (cetakBonId !== null) return
    setCetakBonId(bon.id)
    try {
      const detail = await api.get<OrderDetail>(`/orders/${bon.order_id}`)
      cetakNotaPdf(
        dataNotaDariOrder(detail, tokoSumber.data ?? { nama_toko: 'Toko Material' }, {
          adminNama: user?.nama ?? null,
          bon,
        }),
      )
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    } finally {
      setCetakBonId(null)
    }
  }
  const [umpanPengingat, setUmpanPengingat] = useState<Pesan | null>(null)
  const { loading: memprosesPengingat, jalankan: jalankanPengingat } = useActionLoading()

  const kunciBayar = useKunciTransaksi()

  const [koreksiBon, setKoreksiBon] = useState<Debt | null>(null)
  const [jumlahKoreksi, setJumlahKoreksi] = useState('')
  const [alasanKoreksi, setAlasanKoreksi] = useState('')
  const [umpanKoreksi, setUmpanKoreksi] = useState<Pesan | null>(null)
  const { loading: menyimpanKoreksi, jalankan: jalankanKoreksi } = useActionLoading()

  function bukaKoreksi(bon: Debt) {
    setKoreksiBon(bon)
    setJumlahKoreksi('')
    setAlasanKoreksi('')
    setUmpanKoreksi(null)
  }

  async function kirimKoreksi(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!koreksiBon) return
    const nilai = /^\d+$/.test(jumlahKoreksi.trim()) ? Number(jumlahKoreksi) : 0
    if (nilai <= 0 || nilai > koreksiBon.sisa) {
      setUmpanKoreksi({ teks: `Isi jumlah antara Rp1 dan ${rupiah(koreksiBon.sisa)}.`, ok: false })
      return
    }
    const target = koreksiBon
    try {
      await jalankanKoreksi(() =>
        api.post<Debt>(`/bon/${target.id}/koreksi`, { jumlah: nilai, alasan: alasanKoreksi.trim(), kesalahan_toko: true }),
      )
      setKoreksiBon(null)
      setNotice({ teks: `Bon order #${target.order_id} dikurangi ${rupiah(nilai)}. Pelanggan sudah dikabari.`, ok: true })
      bonSumber.reload()
      pengingatSumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setUmpanKoreksi({ teks: pesanError(galat), ok: false })
    }
  }

  function bukaBayar(bon: Debt) {
    setTargetBon(bon)
    setJumlahBayar(String(bon.sisa))
    setUmpanBayar(null)
  }

  function tutupBayar() {
    setTargetBon(null)
    setJumlahBayar('')
    setUmpanBayar(null)
  }

  async function kirimBayar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!targetBon) return
    const teks = jumlahBayar.trim()
    if (!/^\d+$/.test(teks)) {
      setUmpanBayar({ teks: 'Jumlah pembayaran harus bilangan bulat lebih dari 0.', ok: false })
      return
    }
    const nilai = Number(teks)
    if (!Number.isSafeInteger(nilai) || nilai <= 0) {
      setUmpanBayar({ teks: 'Jumlah pembayaran harus bilangan bulat lebih dari 0.', ok: false })
      return
    }
    if (nilai > targetBon.sisa) {
      setUmpanBayar({
        teks: `Jumlah pembayaran melebihi sisa bon (${rupiah(targetBon.sisa)}).`,
        ok: false,
      })
      return
    }
    const target = targetBon
    setUmpanBayar(null)
    try {
      const kunci = kunciBayar.ambil([target.id, target.sisa, nilai])
      await jalankanBayar(() => api.post<Debt>(`/bon/${target.id}/bayar`, { jumlah: nilai, kunci }))
      kunciBayar.selesai()
      tutupBayar()
      setNotice({
        teks: `Pembayaran ${rupiah(nilai)} untuk bon order #${target.order_id} berhasil dicatat.`,
        ok: true,
      })
      bonSumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setUmpanBayar({ teks: pesanError(galat), ok: false })
    }
  }

  async function setujuiPengingat(item: Reminder) {
    setPengingatProses(item.id)
    setUmpanPengingat(null)
    try {
      await jalankanPengingat(() => api.post<Reminder>(`/pengingat/${item.id}/setujui`))
      setUmpanPengingat({
        teks: `Pengingat bon #${item.debt_id} disetujui dan siap dikirim ke pelanggan.`,
        ok: true,
      })
      pengingatSumber.reload()
      void refreshRingkasan()
    } catch (galat) {
      setUmpanPengingat({ teks: pesanError(galat), ok: false })
    } finally {
      setPengingatProses(null)
    }
  }

  const bonKosong = debts.length === 0
  const pengingatKosong = pengingat.length === 0

  return (
    <>
      <PageHead
        title="Bon & pengingat"
      />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Bon dan pengingat">
        {TAB.map((item) => {
          const aktif = tab === item.id
          const Icon = item.id === 'bon' ? HandCoins : Bell
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`tab-${item.id}`}
              aria-selected={aktif}
              aria-controls={`panel-${item.id}`}
              className={cn('btn', aktif ? 'btn-primary' : 'btn-outline')}
              onClick={() => setTab(item.id)}
            >
              <Icon size={15} aria-hidden="true" /> {item.label}
            </button>
          )
        })}
      </div>

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      <div key={tab} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="rise">
        {tab === 'bon' ? (
          bonSumber.loading && bonSumber.data === null ? (
            <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Memuat bon pelanggan…
            </div>
          ) : bonSumber.error && bonSumber.data === null ? (
            <div className="card p-5">
              <Alert message={bonSumber.error} ok={false} />
              <button type="button" className="btn btn-outline" onClick={bonSumber.reload}>
                <RefreshCw size={15} aria-hidden="true" /> Coba lagi
              </button>
            </div>
          ) : (
            <>
              {bonSumber.error ? <Alert message={bonSumber.error} ok={false} /> : null}

              <Ringkas
                data={[
                  { label: 'Sisa bon', nilai: rupiah(statBon.sisa) },
                  { label: 'Belum lunas', nilai: angka(statBon.aktif + statBon.lewat) },
                  { label: 'Lewat tempo', nilai: angka(statBon.lewat), awas: statBon.lewat > 0 },
                ]}
              />

              <section className="card p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative w-full lg:max-w-sm">
                    <Search
                      size={15}
                      className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--color-dim)]"
                      aria-hidden="true"
                    />
                    <input
                      id="cari-bon"
                      className="input pl-9"
                      value={cariBon}
                      onChange={(e) => setCariBon(e.target.value)}
                      placeholder="Cari nama, nomor WA, atau order…"
                      aria-label="Cari bon"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status bon">
                      {OPSI_BON.map((opsi) => (
                        <button
                          key={opsi.nilai}
                          type="button"
                          className={cn('chip', filterBon === opsi.nilai && 'chip-on')}
                          onClick={() => setFilterBon(opsi.nilai)}
                          aria-pressed={filterBon === opsi.nilai}
                        >
                          {opsi.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={bonSumber.reload}
                      disabled={bonSumber.loading}
                    >
                      {bonSumber.loading ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw size={14} aria-hidden="true" />
                      )}
                      Muat ulang
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-xs text-[var(--color-mute)]">
                  Menampilkan {angka(bonTersaring.length)} dari {angka(debts.length)} bon.
                </p>
              </section>

              {bonTersaring.length === 0 ? (
                <div className="mt-5">
                  <Empty
                    title={bonKosong ? 'Belum ada bon' : 'Tidak ada bon yang cocok'}
                    desc={
                      bonKosong
                        ? 'Bon pelanggan akan muncul setelah pesanan dengan metode bon disetujui.'
                        : 'Ubah kata kunci atau filter status untuk melihat bon lainnya.'
                    }
                    action={
                      bonKosong ? undefined : (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setCariBon('')
                            setFilterBon('semua')
                          }}
                        >
                          Reset filter
                        </button>
                      )
                    }
                  />
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {bonTersaring.map((bon) => {
                    const status = statusBon(bon)
                    const nama = namaPelanggan(bon)
                    return (
                      <article key={bon.id} className="card card-hover p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold">{nama}</h3>
                              <Badge tone={status.tone}>{status.label}</Badge>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-mute)]">
                              <span className="inline-flex items-center gap-1">
                                <Phone size={13} aria-hidden="true" /> {waTampil(bon.nomor_wa)}
                              </span>
                              <Link
                                to={`/admin/transaksi/${bon.order_id}`}
                                className="inline-flex items-center gap-1 hover:text-[var(--color-lime)]"
                              >
                                <Receipt size={13} aria-hidden="true" /> Order #{bon.order_id}
                              </Link>
                              <span className="inline-flex items-center gap-1">
                                <Clock3 size={13} aria-hidden="true" /> Dibuat {tanggalAngka(bon.created_at)}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => void cetakNotaBon(bon)}
                              disabled={cetakBonId === bon.id}
                            >
                              {cetakBonId === bon.id ? (
                                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <FileText size={14} aria-hidden="true" />
                              )}
                              Nota PDF
                            </button>
                            <a
                              href={waLink(bon.nomor_wa)}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-outline btn-sm"
                            >
                              <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                            </a>
                            {bon.sisa > 0 ? (
                              <button type="button" className="btn btn-outline btn-sm" onClick={() => bukaKoreksi(bon)}>
                                Kurangi
                              </button>
                            ) : null}
                            {bon.sisa > 0 ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => bukaBayar(bon)}
                              >
                                <HandCoins size={14} aria-hidden="true" /> Bayar
                              </button>
                            ) : null}
                          </div>
                        </div>

                        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                          <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
                            <dt className="text-[11px] font-medium text-[var(--color-dim)]">
                              Jumlah bon
                            </dt>
                            <dd className="tnum mt-1 text-sm font-semibold">{rupiah(bon.jumlah)}</dd>
                          </div>
                          <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
                            <dt className="text-[11px] font-medium text-[var(--color-dim)]">
                              Sisa bon
                            </dt>
                            <dd
                              className={cn(
                                'tnum mt-1 text-sm font-semibold',
                                bon.sisa > 0 ? 'text-[var(--color-amber)]' : 'text-[var(--color-positive)]',
                              )}
                            >
                              {rupiah(bon.sisa)}
                            </dd>
                          </div>
                          <div className="col-span-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5 sm:col-span-1">
                            <dt className="text-[11px] font-medium text-[var(--color-dim)]">
                              Jatuh tempo
                            </dt>
                            <dd className="mt-1 text-sm font-semibold">{tanggalAngka(bon.jatuh_tempo)}</dd>
                          </div>
                        </dl>
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          )
        ) : pengingatSumber.loading && pengingatSumber.data === null ? (
          <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat pengingat bon…
          </div>
        ) : pengingatSumber.error && pengingatSumber.data === null ? (
          <div className="card p-5">
            <Alert message={pengingatSumber.error} ok={false} />
            <button type="button" className="btn btn-outline" onClick={pengingatSumber.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : (
          <>
            {pengingatSumber.error ? <Alert message={pengingatSumber.error} ok={false} /> : null}
            {umpanPengingat ? <Alert message={umpanPengingat.teks} ok={umpanPengingat.ok} /> : null}


            <section className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Filter status pengingat"
                >
                  {OPSI_PENGINGAT.map((opsi) => (
                    <button
                      key={opsi.nilai}
                      type="button"
                      className={cn('chip', filterPengingat === opsi.nilai && 'chip-on')}
                      onClick={() => setFilterPengingat(opsi.nilai)}
                      aria-pressed={filterPengingat === opsi.nilai}
                    >
                      {opsi.label}
                      <span className="tnum opacity-70">
                        {opsi.nilai === 'semua' ? pengingat.length : pengingat.filter((p) => p.status === opsi.nilai).length}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={pengingatSumber.reload}
                  disabled={pengingatSumber.loading}
                >
                  {pengingatSumber.loading ? (
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw size={14} aria-hidden="true" />
                  )}
                  Muat ulang
                </button>
              </div>
              <p className="mt-3 text-xs text-[var(--color-mute)]">
                Menampilkan {angka(pengingatTersaring.length)} dari {angka(pengingat.length)} pengingat.
              </p>
            </section>

            {pengingatTersaring.length === 0 ? (
              <div className="mt-5">
                <Empty
                  title={pengingatKosong ? 'Belum ada pengingat' : 'Tidak ada pengingat yang cocok'}
                  desc={
                    pengingatKosong
                      ? 'Draf pengingat bon akan muncul di sini saat sistem menyiapkannya.'
                      : 'Ubah filter status untuk melihat pengingat lainnya.'
                  }
                  action={
                    pengingatKosong ? undefined : (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setFilterPengingat('semua')}
                      >
                        Reset filter
                      </button>
                    )
                  }
                />
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                {pengingatTersaring.map((item) => {
                  const debt = petaBon.get(item.debt_id)
                  const meta = metaPengingat(item.status)
                  const nama = debt ? namaPelanggan(debt) : `Bon #${item.debt_id}`
                  const proses = memprosesPengingat && pengingatProses === item.id
                  return (
                    <article key={item.id} className="card p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold">{nama}</h3>
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-mute)]">
                            <span className="mono">Bon #{item.debt_id}</span>
                            {debt ? (
                              <Link
                                to={`/admin/transaksi/${debt.order_id}`}
                                className="inline-flex items-center gap-1 hover:text-[var(--color-lime)]"
                              >
                                <Receipt size={13} aria-hidden="true" /> Order #{debt.order_id}
                              </Link>
                            ) : null}
                            {debt ? <span>Sisa {rupiah(debt.sisa)}</span> : null}
                            <span className="inline-flex items-center gap-1">
                              <Clock3 size={13} aria-hidden="true" /> {tanggalJam(item.created_at)}
                            </span>
                          </div>
                        </div>
                        {item.status === 'draf' ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => setujuiPengingat(item)}
                            disabled={memprosesPengingat}
                          >
                            {proses ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check size={14} aria-hidden="true" />
                            )}
                            {proses ? 'Menyetujui…' : 'Setujui'}
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">
                        {item.isi_draf}
                      </p>
                    </article>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {koreksiBon ? (
        <Modal
          open
          onClose={() => {
            if (!menyimpanKoreksi) setKoreksiBon(null)
          }}
          title="Kurangi bon"
          desc={`${namaPelanggan(koreksiBon)}, Order #${koreksiBon.order_id}. Sisa ${rupiah(koreksiBon.sisa)}`}
        >
          {umpanKoreksi ? <Alert message={umpanKoreksi.teks} ok={umpanKoreksi.ok} /> : null}
          <form onSubmit={kirimKoreksi} className="space-y-4" noValidate>
            <p className="text-sm text-[var(--color-mute)]">
              Hanya untuk kesalahan toko, misalnya barang salah kirim atau kurang. Tidak dihitung sebagai uang masuk.
            </p>
            <div>
              <label className="label" htmlFor="jumlah-koreksi">
                Dikurangi berapa (Rp)
              </label>
              <input
                id="jumlah-koreksi"
                type="number"
                className="input tnum"
                min={1}
                max={koreksiBon.sisa}
                step={1}
                inputMode="numeric"
                value={jumlahKoreksi}
                onChange={(e) => setJumlahKoreksi(e.target.value)}
                disabled={menyimpanKoreksi}
                autoFocus
              />
            </div>
            <div>
              <label className="label" htmlFor="alasan-koreksi">
                Alasan, ikut dikirim ke pelanggan
              </label>
              <input
                id="alasan-koreksi"
                className="input"
                maxLength={300}
                value={alasanKoreksi}
                onChange={(e) => setAlasanKoreksi(e.target.value)}
                disabled={menyimpanKoreksi}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button type="button" className="btn btn-ghost" onClick={() => setKoreksiBon(null)} disabled={menyimpanKoreksi}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={menyimpanKoreksi || !alasanKoreksi.trim()}>
                {menyimpanKoreksi ? 'Menyimpan…' : 'Kurangi bon'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {targetBon ? (
        <Modal
          open={targetBon !== null}
          onClose={() => {
            if (!menyimpanBayar) tutupBayar()
          }}
          title="Bayar bon"
          desc={`${namaPelanggan(targetBon)}, Order #${targetBon.order_id}`}
        >
          {umpanBayar ? <Alert message={umpanBayar.teks} ok={umpanBayar.ok} /> : null}
          <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--color-dim)]">Sisa bon</div>
              <div className="tnum mt-1 font-semibold">{rupiah(targetBon.sisa)}</div>
            </div>
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--color-dim)]">Jatuh tempo</div>
              <div className="mt-1 font-semibold">{tanggalAngka(targetBon.jatuh_tempo)}</div>
            </div>
          </div>
          <form onSubmit={kirimBayar} className="space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="jumlah-bayar">
                Jumlah pembayaran (Rp)
              </label>
              <input
                id="jumlah-bayar"
                type="number"
                className="input tnum"
                min={1}
                max={targetBon.sisa}
                step={1}
                inputMode="numeric"
                value={jumlahBayar}
                onChange={(e) => {
                  setJumlahBayar(e.target.value)
                  setUmpanBayar(null)
                }}
                disabled={menyimpanBayar}
                autoFocus
              />
              <p className="mt-1.5 text-xs text-[var(--color-mute)]">
                Bilangan bulat lebih dari 0 dan maksimal sisa bon. Default terisi penuh sesuai sisa.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-line)] pt-4">
              <button type="button" className="btn btn-ghost" onClick={tutupBayar} disabled={menyimpanBayar}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={menyimpanBayar}>
                {menyimpanBayar ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <HandCoins size={15} aria-hidden="true" />
                )}
                {menyimpanBayar ? 'Menyimpan…' : 'Catat pembayaran'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  )
}
