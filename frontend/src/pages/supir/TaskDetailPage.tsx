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
  { status: 'dijadwalkan', label: 'Dijadwalkan' },
  { status: 'dikirim', label: 'Diantar' },
  { status: 'bukti_masuk', label: 'Cek bukti' },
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
    return <div className="card p-8 text-center text-sm text-[var(--color-mute)]">Memuat detail tugas...</div>
  }

  if (sumber.error) {
    return (
      <div className="space-y-4">
        <Alert message={sumber.error} ok={false} />
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={sumber.reload}>
            <RefreshCw size={14} /> Coba lagi
          </button>
          <Link to="/sopir" className="btn btn-outline btn-sm">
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
    <>
      <Link to="/sopir" className="btn btn-ghost btn-sm -ml-2 mb-3">
        <ArrowLeft size={15} /> Semua tugas
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="eyebrow mb-2">Detail tugas</div>
          <h1 className="display text-3xl font-semibold">
            {tugas.nama_customer ?? `Pelanggan ${tugas.nomor_customer ?? ''}`}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--color-mute)]">
            <span className="mono">Order #{tugas.order_id}</span>
            <span>·</span>
            <span>{tanggalLengkap(tugas.jadwal)}</span>
            <span>·</span>
            <span>{jam(tugas.jadwal)}</span>
            {tugas.replacement_id ? <span>· Penggantian #{tugas.replacement_id}</span> : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <DeliveryBadge delivery={tugas} />
            {tugas.replacement_id ? <span className="chip chip-on">Barang pengganti</span> : null}
          </div>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={sumber.reload} disabled={sumber.loading}>
          <RefreshCw size={14} className={sumber.loading ? 'spin-slow' : ''} /> Muat ulang
        </button>
      </div>

      {notice ? <Alert message={notice.teks} ok={notice.ok} /> : null}

      <div className="card mb-4 p-4">
        <div className="grid grid-cols-4 gap-2">
          {LANGKAH.map((step, index) => {
            const aktif = langkah >= index && langkah !== -1
            const sekarang = langkah === index
            const gagalStep = gagal && index === 1
            return (
              <div key={step.label} className="text-center">
                <div
                  className={cn(
                    'mx-auto grid size-8 place-items-center rounded-full border text-xs font-semibold',
                    aktif && !gagalStep && 'border-[var(--color-lime)] bg-[var(--color-lime)] text-[var(--color-accent-ink)]',
                    gagalStep && 'border-[var(--color-coral)] bg-[rgba(255,123,123,.12)] text-[var(--color-coral)]',
                    !aktif && !gagalStep && 'border-[var(--color-line2)] text-[var(--color-dim)]',
                    sekarang && !gagalStep && 'ring-4 ring-[rgba(124,140,255,.12)]',
                  )}
                >
                  {gagalStep ? <XCircle size={16} /> : aktif ? <Check size={16} /> : index + 1}
                </div>
                <div
                  className={cn(
                    'mt-2 text-[11px] font-medium md:text-xs',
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
        <div className="card mb-4 border-[rgba(255,123,123,.25)] p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-[var(--color-coral)]" />
            <div>
              <div className="font-semibold text-[var(--color-coral)]">Pengantaran dilaporkan gagal</div>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
                {tugas.catatan_gagal ?? 'Alasan tidak tercatat.'}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[var(--color-amber)]">
                Admin akan memutuskan kirim ulang atau pembatalan. Tugas tidak dapat dilanjutkan sampai jadwal baru
                tersedia.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {tugas.status === 'dijadwalkan' ? (
        <section className="card-solid p-5 md:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[rgba(124,140,255,.12)] text-[var(--color-lime)]">
              <PackageCheck size={20} />
            </span>
            <div>
              <h2 className="display text-xl font-semibold">Siap berangkat?</h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
                Periksa barang sesuai daftar sebelum berangkat. Setelah tombol ditekan, pelanggan mendapat pesan bahwa
                kiriman sedang di jalan beserta perkiraan jam tiba bila lokasinya dikenali.
              </p>
            </div>
          </div>
          <div className="mt-5">
            <button type="button" className="btn btn-primary" onClick={() => setMulaiOpen(true)}>
              <Navigation size={16} /> Berangkat antar
            </button>
          </div>
        </section>
      ) : null}

      {tugas.status === 'dikirim' ? (
        <section className="card-solid p-5 md:p-6">
          <div className="mb-5 flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[rgba(112,196,255,.12)] text-[var(--color-sky)]">
              <Truck size={20} />
            </span>
            <div>
              <h2 className="display text-xl font-semibold">Kirim foto bukti terima</h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
                Unggah satu foto barang yang sudah diterima pelanggan. Backend memeriksa isi dan ukuran berkas, lalu
                admin yang memverifikasi sebelum pesanan selesai.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void kirimBukti(e)} className="space-y-4">
            <div>
              <div className="label">Foto bukti terima</div>
              {preview ? (
                <div className="relative overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)]">
                  <img src={preview} alt="Pratinjau bukti terima" className="max-h-72 w-full object-contain" />
                  <label htmlFor="bukti-foto" className="btn btn-outline btn-sm absolute right-3 top-3 cursor-pointer">
                    <Camera size={14} /> Ganti foto
                  </label>
                </div>
              ) : (
                <label
                  htmlFor="bukti-foto"
                  className={cn(
                    'flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--color-line2)] bg-[var(--color-panel2)] px-4 py-10 text-center transition-colors hover:border-[var(--color-lime)]',
                    memprosesFoto && 'pointer-events-none opacity-60',
                  )}
                >
                  {memprosesFoto ? (
                    <>
                      <RefreshCw size={24} className="spin-slow text-[var(--color-lime)]" />
                      <span className="mt-2 text-sm text-[var(--color-mute)]">Memproses gambar...</span>
                    </>
                  ) : (
                    <>
                      <ImagePlus size={26} className="text-[var(--color-lime)]" />
                      <span className="mt-2 text-sm font-medium">Ambil atau pilih foto</span>
                      <span className="mt-1 text-xs text-[var(--color-mute)]">JPG, PNG, atau WEBP · hasil kompresi maksimal 5 MB</span>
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
              {fotoError ? <p className="mt-2 text-xs text-[var(--color-coral)]">{fotoError}</p> : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button type="button" className="btn btn-ghost text-[var(--color-coral)]" onClick={bukaLaporGagal}>
                <AlertTriangle size={15} /> Laporkan gagal kirim
              </button>
              <button type="submit" className="btn btn-primary" disabled={memproses || memprosesFoto}>
                <Upload size={16} /> {memproses ? 'Mengunggah...' : 'Kirim bukti'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {(tugas.status === 'bukti_masuk' || selesai) ? (
        <section className="card-solid p-5 md:p-6">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-2xl',
                selesai
                  ? 'bg-[rgba(79,209,161,.12)] text-[var(--color-positive)]'
                  : 'bg-[rgba(240,179,91,.12)] text-[var(--color-amber)]',
              )}
            >
              {selesai ? <CheckCircle2 size={20} /> : <Clock3 size={20} />}
            </span>
            <div>
              <h2 className="display text-xl font-semibold">
                {selesai ? 'Pengantaran selesai' : 'Bukti terkirim, menunggu verifikasi'}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
                {selesai
                  ? 'Admin sudah menerima foto bukti. Terima kasih, pengantaran tercatat selesai.'
                  : 'Admin akan memeriksa foto bukti. Bila ditolak, tugas kembali ke status diantar agar Anda dapat mengunggah ulang.'}
              </p>
            </div>
          </div>
          {tugas.foto_path ? (
            <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)]">
              <FileImage path={tugas.foto_path} alt={`Bukti terima order #${tugas.order_id}`} className="max-h-80 w-full object-contain" />
            </div>
          ) : (
            <p className="mt-5 text-sm text-[var(--color-mute)]">Belum ada foto bukti yang tersimpan.</p>
          )}
          {selesai ? (
            <div className="mt-5">
              <Link to="/sopir" className="btn btn-primary">
                <ArrowLeft size={15} /> Kembali ke daftar tugas
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="card mt-4 p-5">
        <div className="mb-4 flex items-center gap-2">
          <MapPin size={17} className="text-[var(--color-lime)]" />
          <h2 className="font-semibold">Tujuan & kontak</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-[1.2fr_.8fr]">
          <div>
            <div className="text-sm font-medium">{tugas.nama_customer ?? 'Nama belum diisi admin'}</div>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">
              {tugas.alamat ?? 'Alamat tidak tersedia untuk tugas ini.'}
            </p>
          </div>
          <div className="space-y-2">
            <div className="text-xs text-[var(--color-dim)]">WhatsApp pelanggan</div>
            <div className="mono text-sm">{tugas.nomor_customer ? waTampil(tugas.nomor_customer) : '-'}</div>
            {tugas.nomor_customer ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  className="btn btn-outline btn-sm"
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
                  <a className="btn btn-ghost btn-sm" href={telepon}>
                    <Phone size={14} /> Telepon
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="card mt-4 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PackageCheck size={17} className="text-[var(--color-lime)]" />
            <h2 className="font-semibold">Barang yang diantar</h2>
          </div>
          <span className="text-xs text-[var(--color-mute)]">{tugas.items.length} jenis barang</span>
        </div>
        {tugas.items.length === 0 ? (
          <div className="text-sm text-[var(--color-mute)]">Tidak ada data barang pada tugas ini.</div>
        ) : (
          <div className="divide-y divide-[var(--color-line)]">
            {tugas.items.map((item) => (
              <div
                key={`${item.product_id}-${item.harga_satuan}`}
                className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="font-medium">{item.nama}</div>
                  <div className="mt-0.5 text-xs text-[var(--color-mute)]">
                    #{item.product_id} · {item.merek} · {rupiah(item.harga_satuan)} / {item.satuan}
                  </div>
                </div>
                <div className="tnum shrink-0 text-right">
                  <div className="font-semibold">
                    {qtyFmt(item.jumlah)} {item.satuan}
                  </div>
                  <div className="text-xs text-[var(--color-mute)]">{rupiah(item.jumlah * item.harga_satuan)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card mt-4 p-5">
        <div className="flex items-start gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3 text-sm">
          <CalendarClock size={17} className="mt-0.5 shrink-0 text-[var(--color-sky)]" />
          <div>
            <div className="text-xs text-[var(--color-dim)]">Jadwal pengantaran</div>
            <div className="mt-0.5 font-medium">{tanggalLengkap(tugas.jadwal)}</div>
            <div className="text-xs text-[var(--color-mute)]">Pukul {jam(tugas.jadwal)}</div>
            {tugas.tiba_dari && tugas.tiba_sampai ? (
              <div className="mt-1 text-xs text-[var(--color-sky)]">
                Perkiraan tiba {jam(tugas.tiba_dari)}–{jam(tugas.tiba_sampai)}
              </div>
            ) : null}
          </div>
        </div>
        {tugas.replacement_id ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[rgba(112,196,255,.25)] bg-[rgba(112,196,255,.06)] p-3 text-xs leading-relaxed text-[var(--color-sky)]">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            Ini pengiriman barang pengganti untuk order #{tugas.order_id}. Status order asal tidak berubah.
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
          Pastikan barang sudah sesuai daftar. Setelah berangkat, status tugas berubah menjadi dikirim dan pelanggan
          menerima kabar otomatis.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setMulaiOpen(false)}>
            Batal
          </button>
          <button type="button" className="btn btn-primary" disabled={memproses} onClick={() => void mulaiAntar()}>
            <Navigation size={16} /> {memproses ? 'Memproses...' : 'Ya, berangkat'}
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
            Laporan diteruskan ke admin. Tugas tidak bisa dilanjutkan sampai admin memutuskan kirim ulang.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setGagalOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-danger" disabled={memproses}>
              <AlertTriangle size={15} /> {memproses ? 'Mengirim...' : 'Kirim laporan'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}
