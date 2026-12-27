import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  ImagePlus,
  MapPin,
  MessageCircle,
  Navigation,
  PackageCheck,
  Phone,
  RefreshCw,
  ShieldCheck,
  Truck,
  Upload,
  UserRound,
  XCircle,
} from 'lucide-react'
import { Alert, Empty, Modal, cn } from '../../components/ui'
import { FileImage } from '../../components/FileImage'
import { DeliveryBadge } from '../admin/shared'
import { api, apiUpload, getAllPages, pesanError } from '../../lib/api'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import type { Delivery, Tugas } from '../../lib/types'
import {
  jam,
  kompresGambar,
  nomorWa,
  qtyFmt,
  rupiah,
  tanggalLengkap,
  waLink,
  waTampil,
} from '../../lib/format'

const LANGKAH: { status: Delivery['status']; label: string }[] = [
  { status: 'dijadwalkan', label: 'Jadwal' },
  { status: 'dikirim', label: 'Diantar' },
  { status: 'bukti_masuk', label: 'Cek' },
  { status: 'diterima', label: 'Selesai' },
]

function indeksStatus(status: Delivery['status']): number {
  if (status === 'dijadwalkan') return 0
  if (status === 'dikirim') return 1
  if (status === 'bukti_masuk') return 2
  if (status === 'diterima') return 3
  return -1
}

export default function TaskDetailPage() {
  const { id } = useParams()
  const taskId = Number(id)
  const { loading: memproses, jalankan } = useActionLoading()
  const sumber = useAsyncData<Tugas[]>(() => getAllPages<Tugas>('/supir/tugas'), [])
  const tugas = Number.isInteger(taskId) ? (sumber.data ?? []).find((t) => t.id === taskId) : undefined

  const [notice, setNotice] = useState<{ teks: string; ok: boolean } | null>(null)
  const [mulaiOpen, setMulaiOpen] = useState(false)
  const [gagalOpen, setGagalOpen] = useState(false)
  const [alasanGagal, setAlasanGagal] = useState('')
  const [errorModal, setErrorModal] = useState('')
  const [foto, setFoto] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [fotoError, setFotoError] = useState('')
  const [memprosesFoto, setMemprosesFoto] = useState(false)

  useEffect(() => {
    if (!preview) return
    return () => URL.revokeObjectURL(preview)
  }, [preview])

  async function mulaiAntar() {
    if (!tugas) return
    setNotice(null)
    try {
      await jalankan(() => api.post<Delivery>(`/supir/tugas/${tugas.id}/berangkat`))
      setNotice({ teks: 'Tugas dimulai. Pelanggan sudah menerima kabar keberangkatan.', ok: true })
      setMulaiOpen(false)
      sumber.reload()
    } catch (e) {
      setNotice({ teks: pesanError(e), ok: false })
    }
  }

  async function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/image\/(jpeg|png|webp)/.test(file.type)) {
      setFotoError('Gunakan foto JPG, PNG, atau WEBP.')
      return
    }
    setMemprosesFoto(true)
    setFotoError('')
    try {
      const siap = await kompresGambar(file, 1600)
      if (siap.size > 5 * 1024 * 1024) {
        setFotoError('Ukuran foto setelah kompresi masih lebih dari 5 MB.')
        return
      }
      setFoto(siap)
      setPreview(URL.createObjectURL(siap))
    } catch (err) {
      setFotoError(err instanceof Error ? err.message : 'Gagal memproses gambar.')
    } finally {
      setMemprosesFoto(false)
    }
  }

  async function kirimBukti(e: FormEvent) {
    e.preventDefault()
    if (!tugas) return
    if (!foto) {
      setNotice({ teks: 'Foto bukti pengantaran wajib dipilih.', ok: false })
      return
    }
    setNotice(null)
    try {
      await jalankan(async () => {
        const form = new FormData()
        form.set('foto', foto)
        return apiUpload<Delivery>(`/supir/tugas/${tugas.id}/bukti`, form)
      })
      setNotice({ teks: 'Foto bukti terkirim. Menunggu verifikasi admin.', ok: true })
      setFoto(null)
      setPreview('')
      setFotoError('')
      sumber.reload()
    } catch (err) {
      setNotice({ teks: pesanError(err), ok: false })
    }
  }

  function bukaLaporGagal() {
    setErrorModal('')
    setAlasanGagal('')
    setGagalOpen(true)
  }

  async function kirimLaporanGagal(e: FormEvent) {
    e.preventDefault()
    if (!tugas) return
    if (!alasanGagal.trim()) {
      setErrorModal('Alasan gagal kirim wajib diisi.')
      return
    }
    try {
      await jalankan(() => api.post<Delivery>(`/supir/tugas/${tugas.id}/gagal`, { alasan: alasanGagal.trim() }))
      setGagalOpen(false)
      setErrorModal('')
      setAlasanGagal('')
      setNotice({ teks: 'Laporan gagal kirim tersimpan. Admin akan menindaklanjuti.', ok: true })
      sumber.reload()
    } catch (err) {
      setErrorModal(pesanError(err))
    }
  }

  if (sumber.loading && !sumber.data) {
    return <div className="card p-6 text-center text-sm text-[var(--color-mute)]">Memuat detail tugas...</div>
  }

  if (sumber.error) {
    return (
      <div className="space-y-3">
        <Alert message={sumber.error} ok={false} />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-primary btn-sm justify-center" onClick={sumber.reload}>
            <RefreshCw size={14} /> Coba lagi
          </button>
          <Link to="/sopir" className="btn btn-outline btn-sm justify-center">
            <ArrowLeft size={14} /> Kembali
          </Link>
        </div>
      </div>
    )
  }

  if (!tugas) {
    return (
      <Empty
        title="Tugas tidak ditemukan"
        desc="Tugas ini tidak ada atau bukan milik akun supir yang sedang login."
        action={
          <Link to="/sopir" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Kembali ke tugas
          </Link>
        }
      />
    )
  }

  const langkah = indeksStatus(tugas.status)
  const telepon = tugas.nomor_customer ? `tel:+${nomorWa(tugas.nomor_customer)}` : null
  const selesai = tugas.status === 'diterima'
  const gagal = tugas.status === 'gagal'

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <Link to="/sopir" className="btn btn-ghost btn-sm -ml-2">
          <ArrowLeft size={15} /> Kembali
        </Link>
        <button
          type="button"
          className="btn btn-outline btn-icon size-8"
          onClick={sumber.reload}
          disabled={sumber.loading}
          aria-label="Muat ulang"
        >
          <RefreshCw size={14} className={sumber.loading ? 'spin-slow' : ''} />
        </button>
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mono text-xs text-[var(--color-mute)]">Order #{tugas.order_id}</span>
          <DeliveryBadge delivery={tugas} />
          {tugas.replacement_id ? <span className="chip chip-on text-[10px]">Pengganti</span> : null}
        </div>
        <h1 className="display mt-1.5 text-xl font-semibold leading-snug">
          {tugas.nama_customer ?? `Pelanggan ${tugas.nomor_customer ?? ''}`}
        </h1>
      </div>

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      <div className="card p-3.5">
        <div className="grid grid-cols-4 gap-1.5">
          {LANGKAH.map((step, index) => {
            const aktif = langkah >= index && langkah !== -1
            const sekarang = langkah === index
            const gagalStep = gagal && index === 1
            return (
              <div key={step.label} className="text-center">
                <div
                  className={cn(
                    'mx-auto grid size-7 place-items-center rounded-full border text-[11px] font-semibold',
                    aktif && !gagalStep && 'border-[var(--color-lime)] bg-[var(--color-lime)] text-[var(--color-accent-ink)]',
                    gagalStep && 'border-[var(--color-coral)] bg-[rgba(255,123,123,.12)] text-[var(--color-coral)]',
                    !aktif && !gagalStep && 'border-[var(--color-line2)] text-[var(--color-dim)]',
                    sekarang && !gagalStep && 'ring-4 ring-[rgba(124,140,255,.15)]',
                  )}
                >
                  {gagalStep ? <XCircle size={14} /> : aktif ? <Check size={14} /> : index + 1}
                </div>
                <div
                  className={cn(
                    'mt-1.5 text-[10.5px] font-medium',
                    aktif && !gagalStep ? 'text-[var(--color-ink)]' : 'text-[var(--color-dim)]',
                    gagalStep && 'text-[var(--color-coral)]',
                  )}
                >
                  {step.label}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {gagal ? (
        <div className="card border-[rgba(255,123,123,.28)] p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[var(--color-coral)]" />
            <div>
              <div className="text-sm font-semibold text-[var(--color-coral)]">Pengantaran dilaporkan gagal</div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                {tugas.catatan_gagal ?? 'Alasan tidak tercatat.'}
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--color-amber)]">
                Menunggu keputusan admin untuk kirim ulang atau pembatalan.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {tugas.status === 'dijadwalkan' ? (
        <section className="card-solid p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[rgba(124,140,255,.14)] text-[var(--color-lime)]">
              <PackageCheck size={18} />
            </span>
            <div>
              <h2 className="display text-base font-semibold">Siap berangkat?</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
                Pastikan muatan sudah sesuai daftar. Setelah ditekan, pelanggan otomatis dikabari via WhatsApp.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary mt-4 w-full justify-center py-2.5"
            onClick={() => setMulaiOpen(true)}
          >
            <Navigation size={16} /> Berangkat antar
          </button>
        </section>
      ) : null}

      {tugas.status === 'dikirim' ? (
        <section className="card-solid p-4">
          <div className="mb-3.5 flex items-start gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[rgba(112,196,255,.14)] text-[var(--color-sky)]">
              <Truck size={18} />
            </span>
            <div>
              <h2 className="display text-base font-semibold">Unggah bukti terima</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-mute)]">
                Ambil foto barang di lokasi pelanggan lalu kirim untuk diverifikasi admin.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void kirimBukti(e)} className="space-y-3">
            {preview ? (
              <div className="relative overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)]">
                <img src={preview} alt="Pratinjau bukti terima" className="max-h-64 w-full object-contain" />
                <label htmlFor="bukti-foto" className="btn btn-outline btn-sm absolute right-2.5 top-2.5 cursor-pointer">
                  <Camera size={14} /> Ganti
                </label>
              </div>
            ) : (
              <label
                htmlFor="bukti-foto"
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--color-line2)] bg-[var(--color-panel2)] px-4 py-8 text-center transition-colors hover:border-[var(--color-lime)]',
                  memprosesFoto && 'pointer-events-none opacity-60',
                )}
              >
                {memprosesFoto ? (
                  <>
                    <RefreshCw size={22} className="spin-slow text-[var(--color-lime)]" />
                    <span className="mt-2 text-xs text-[var(--color-mute)]">Memproses foto...</span>
                  </>
                ) : (
                  <>
                    <ImagePlus size={24} className="text-[var(--color-lime)]" />
                    <span className="mt-2 text-sm font-medium">Ambil atau pilih foto</span>
                    <span className="mt-1 text-[11px] text-[var(--color-mute)]">JPG, PNG, WEBP · maks 5 MB</span>
                  </>
                )}
              </label>
            )}
            <input
              id="bukti-foto"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              onChange={(e) => void pilihFoto(e)}
              disabled={memprosesFoto || memproses}
            />
            {fotoError ? <p className="text-xs text-[var(--color-coral)]">{fotoError}</p> : null}

            <button
              type="submit"
              className="btn btn-primary w-full justify-center py-2.5"
              disabled={memproses || memprosesFoto}
            >
              <Upload size={16} /> {memproses ? 'Mengunggah...' : 'Kirim foto bukti'}
            </button>
            <button
              type="button"
              className="btn btn-ghost w-full justify-center text-xs text-[var(--color-coral)]"
              onClick={bukaLaporGagal}
            >
              <AlertTriangle size={14} /> Laporkan gagal kirim
            </button>
          </form>
        </section>
      ) : null}

      {tugas.status === 'bukti_masuk' || selesai ? (
        <section className="card-solid p-4">
          <div className="flex items-start gap-2.5">
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-xl',
                selesai
                  ? 'bg-[rgba(79,209,161,.14)] text-[var(--color-positive)]'
                  : 'bg-[rgba(240,179,91,.14)] text-[var(--color-amber)]',
              )}
            >
              {selesai ? <CheckCircle2 size={18} /> : <Clock3 size={18} />}
            </span>
            <div>
              <h2 className="display text-base font-semibold">
                {selesai ? 'Pengantaran selesai' : 'Menunggu verifikasi admin'}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-mute)]">
                {selesai
                  ? 'Admin sudah menyetujui bukti terima. Terima kasih!'
                  : 'Admin sedang mengecek foto bukti yang Anda kirim.'}
              </p>
            </div>
          </div>
          {tugas.foto_path ? (
            <div className="mt-3.5 overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)]">
              <FileImage
                path={tugas.foto_path}
                alt={`Bukti terima order #${tugas.order_id}`}
                className="max-h-64 w-full object-contain"
              />
            </div>
          ) : null}
          {selesai ? (
            <Link to="/sopir" className="btn btn-primary mt-4 w-full justify-center">
              <ArrowLeft size={15} /> Kembali ke daftar tugas
            </Link>
          ) : null}
        </section>
      ) : null}

      <section className="card p-4">
        <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
          <MapPin size={15} className="text-[var(--color-lime)]" /> Tujuan &amp; kontak
        </div>
        <div className="text-sm font-medium">{tugas.nama_customer ?? 'Pelanggan'}</div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">
          {tugas.alamat ?? 'Alamat tidak tersedia untuk tugas ini.'}
        </p>
        {tugas.nomor_customer ? (
          <div className="mt-3 space-y-2 border-t border-[var(--color-line)] pt-3">
            <div className="mono text-xs text-[var(--color-mute)]">{waTampil(tugas.nomor_customer)}</div>
            <div className="grid grid-cols-2 gap-2">
              <a
                className="btn btn-outline btn-sm justify-center"
                href={waLink(
                  tugas.nomor_customer,
                  `Halo, saya sopir untuk order #${tugas.order_id}. Saya sedang menuju lokasi pengantaran.`,
                )}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle size={14} /> Chat WA
              </a>
              {telepon ? (
                <a className="btn btn-ghost btn-sm justify-center border border-[var(--color-line)]" href={telepon}>
                  <Phone size={14} /> Telepon
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <PackageCheck size={15} className="text-[var(--color-lime)]" /> Barang diantar
          </div>
          <span className="text-xs text-[var(--color-mute)]">{tugas.items.length} jenis</span>
        </div>
        {tugas.items.length === 0 ? (
          <div className="text-xs text-[var(--color-mute)]">Tidak ada data barang.</div>
        ) : (
          <div className="divide-y divide-[var(--color-line)]">
            {tugas.items.map((item) => (
              <div
                key={`${item.product_id}-${item.harga_satuan}`}
                className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium">{item.nama}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--color-mute)]">
                    {item.merek} · {rupiah(item.harga_satuan)}/{item.satuan}
                  </div>
                </div>
                <div className="tnum shrink-0 text-right">
                  <div className="text-sm font-semibold">
                    {qtyFmt(item.jumlah)} {item.satuan}
                  </div>
                  <div className="text-[11px] text-[var(--color-mute)]">
                    {rupiah(item.jumlah * item.harga_satuan)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card p-3.5">
        <div className="flex items-start gap-2.5 text-xs">
          <CalendarClock size={15} className="mt-0.5 shrink-0 text-[var(--color-sky)]" />
          <div>
            <div className="text-[11px] text-[var(--color-dim)]">Jadwal pengantaran</div>
            <div className="mt-0.5 font-medium text-[var(--color-ink)]">
              {tanggalLengkap(tugas.jadwal)} · {jam(tugas.jadwal)}
            </div>
            {tugas.tiba_dari && tugas.tiba_sampai ? (
              <div className="mt-1 text-[var(--color-sky)]">
                Perkiraan tiba {jam(tugas.tiba_dari)}–{jam(tugas.tiba_sampai)}
              </div>
            ) : null}
          </div>
        </div>
        {tugas.replacement_id ? (
          <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[rgba(112,196,255,.25)] bg-[rgba(112,196,255,.06)] p-2.5 text-[11px] leading-relaxed text-[var(--color-sky)]">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            Pengiriman barang pengganti untuk order #{tugas.order_id}.
          </div>
        ) : null}
      </section>

      <Modal
        open={mulaiOpen}
        onClose={() => setMulaiOpen(false)}
        title="Mulai pengantaran?"
        desc={`Order #${tugas.order_id} · ${tugas.nama_customer ?? tugas.nomor_customer ?? ''}`}
      >
        <p className="text-sm leading-relaxed text-[var(--color-mute)]">
          Pastikan barang sudah sesuai daftar. Setelah berangkat, status berubah menjadi dikirim dan pelanggan menerima kabar otomatis.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-ghost justify-center" onClick={() => setMulaiOpen(false)}>
            Batal
          </button>
          <button type="button" className="btn btn-primary justify-center" disabled={memproses} onClick={() => void mulaiAntar()}>
            <Navigation size={15} /> {memproses ? 'Memproses...' : 'Berangkat'}
          </button>
        </div>
      </Modal>

      <Modal
        open={gagalOpen}
        onClose={() => setGagalOpen(false)}
        title="Laporkan gagal kirim"
        desc={`Order #${tugas.order_id} · ${tugas.nama_customer ?? tugas.nomor_customer ?? ''}`}
      >
        <form onSubmit={(e) => void kirimLaporanGagal(e)}>
          {errorModal ? <Alert message={errorModal} ok={false} /> : null}
          <label className="label" htmlFor="alasan-gagal">
            Alasan gagal kirim
          </label>
          <textarea
            id="alasan-gagal"
            className="input min-h-24 resize-y"
            value={alasanGagal}
            onChange={(e) => setAlasanGagal(e.target.value)}
            placeholder="Contoh: alamat tidak ditemukan, penerima tidak di tempat, atau akses jalan ditutup."
          />
          <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--color-mute)]">
            <UserRound size={13} className="mt-0.5 shrink-0" />
            Laporan diteruskan ke admin untuk keputusan kirim ulang.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-ghost justify-center" onClick={() => setGagalOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-danger justify-center" disabled={memproses}>
              <AlertTriangle size={15} /> {memproses ? 'Mengirim...' : 'Kirim'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
