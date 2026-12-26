import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Brain,
  Check,
  ClipboardCheck,
  MessageSquare,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Truck,
  Wallet,
} from 'lucide-react'
import { apiRequest } from '../../lib/api'
import type { Sehat } from '../../lib/types'
import { useAsyncData } from '../../lib/hooks'
import { Badge } from '../../components/ui'

const ALUR = [
  {
    icon: MessageSquare,
    judul: 'Pelanggan bertanya lewat WhatsApp',
    teks: 'Agen mencari produk dan pengetahuan toko, menghitung kebutuhan, lalu menyusun draf pesanan.',
  },
  {
    icon: ClipboardCheck,
    judul: 'Manusia tetap memutuskan',
    teks: 'Admin memeriksa stok, menyetujui harga, mencocokkan mutasi pembayaran, dan memutuskan penggantian.',
  },
  {
    icon: Truck,
    judul: 'Pengantaran bisa diaudit',
    teks: 'Supir hanya melihat tugasnya sendiri, mengunggah foto bukti, dan status pesanan berubah setelah admin memeriksa.',
  },
]

const FITUR = [
  { icon: Brain, judul: 'Rencana kerja AI', teks: 'Rencana tembok bata disusun bertahap, disimpan per versi, dan setiap langkah punya bukti pemanggilan tool.' },
  { icon: Wallet, judul: 'Pembayaran & bon', teks: 'Transfer dengan kode unik, bayar di toko untuk ambil sendiri, bon dengan limit dan pengingat jatuh tempo.' },
  { icon: PackageCheck, judul: 'Stok terkunci rapi', teks: 'Stok ditahan sejak pelanggan mengonfirmasi, fisik dipotong setelah serah terima, opname selalu tercatat.' },
  { icon: ShieldCheck, judul: 'Audit lengkap', teks: 'Login, keputusan admin, perubahan status, pemanggilan tool AI, dan pengiriman pesan tersimpan di database.' },
]

export function HomePage() {
  const sehat = useAsyncData<Sehat>(() => apiRequest<Sehat>('/sehat', { auth: false, root: true }), [])

  return (
    <div>
      <section className="relative overflow-hidden border-b border-[var(--color-line)]">
        <div className="pointer-events-none absolute inset-0 dot-grid opacity-35" />
        <div className="pointer-events-none absolute -left-32 top-16 size-[420px] rounded-full bg-[rgba(124,140,255,.13)] blur-3xl" />
        <div className="pointer-events-none absolute -right-28 top-0 size-[520px] rounded-full bg-[rgba(124,140,255,.13)] blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 md:px-6 md:py-20 lg:grid-cols-[1.04fr_.96fr] lg:gap-10">
          <div className="rise">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--surface-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-mute)] shadow-[0_8px_24px_-18px_rgba(0,0,0,.6)] backdrop-blur">
              <span className="size-1.5 rounded-full bg-[var(--color-lime)] pulse-dot" />
              Agen AI niaga digital · toko material
            </div>
            <h1 className="hero-title text-[42px] text-[var(--color-ink)] sm:text-6xl lg:text-[74px]">
              AI menyiapkan.
              <br />
              <span className="text-[var(--color-lime)]">Manusia memutuskan.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-[var(--color-mute)] md:text-[17px]">
              PANDAI melayani pelanggan toko material lewat WhatsApp: menjawab dari data toko, menyusun draf pesanan,
              menghitung bahan, lalu meneruskan keputusan penting ke admin.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/chat" className="btn btn-primary btn-lg">
                <MessageSquare size={18} /> Coba simulasi chat
              </Link>
              <Link to="/login" className="btn btn-outline btn-lg">
                Masuk pengelola <ArrowRight size={16} />
              </Link>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-2 text-xs text-[var(--color-mute)]">
              {sehat.loading ? (
                <span className="chip">Memeriksa server...</span>
              ) : sehat.data?.ok ? (
                <Badge tone="lime">Server terhubung · mode WA {sehat.data.wa_mode}</Badge>
              ) : (
                <Badge tone="amber">Backend belum terhubung</Badge>
              )}
              <span>Data operasional hanya bisa diakses setelah login.</span>
            </div>
          </div>

          <div className="iso-stage rise p-3 md:p-4">
            <div className="pointer-events-none absolute -inset-x-8 bottom-0 h-36 pixel-floor opacity-45" />
            <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-[rgba(124,140,255,.16)] blur-2xl" />
            <div className="relative">
              <div className="mb-3 flex items-center justify-between gap-3 px-1.5">
                <span className="inline-flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--surface-hover)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--color-ink)] backdrop-blur">
                  <Sparkles size={13} className="text-[var(--color-lime)]" /> Alur kerja PANDAI
                </span>
                <span className="mono rounded-full bg-[var(--surface-strong)] px-2.5 py-1 text-[10.5px] text-[var(--color-ink)]">
                  3 tahap
                </span>
              </div>
              <div className="rounded-[22px] border border-[var(--color-line2)] bg-[var(--color-panel)] p-5 shadow-[0_26px_60px_-34px_rgba(0,0,0,.65)] md:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="eyebrow mb-1">Alur utama</div>
                    <div className="display text-[22px] font-semibold tracking-[-0.04em]">Dari chat sampai selesai</div>
                  </div>
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--color-lime)] text-[var(--color-accent-ink)]">
                    <PackageCheck size={21} />
                  </span>
                </div>
                <div className="mt-5 space-y-2.5">
                  {ALUR.map((item, index) => (
                    <div
                      key={item.judul}
                      className="flex gap-3 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-3.5 transition-colors hover:bg-[var(--color-panel3)]"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[rgba(124,140,255,.1)] text-[var(--color-lime)]">
                        <item.icon size={17} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 text-sm font-semibold">
                          <span className="mono text-[10.5px] text-[var(--color-dim)]">0{index + 1}</span>
                          {item.judul}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">{item.teks}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center gap-2 rounded-xl bg-[rgba(79,209,161,.08)] px-3 py-2.5 text-xs font-medium text-[var(--color-positive)]">
                  <Check size={14} />
                  Keputusan penting tetap di tangan admin.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-20">
        <div className="mb-9 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <div className="eyebrow mb-2">Yang sudah berjalan di backend</div>
            <h2 className="hero-title text-4xl md:text-5xl">Satu sistem, tiga peran.</h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[var(--color-mute)]">
            Pelanggan memakai WhatsApp, admin memakai dashboard ini, dan supir mendapat antrean tugas dari ponsel.
            Semua membaca sumber data yang sama.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FITUR.map((item, index) => (
            <article key={item.judul} className="card card-hover p-5 md:p-6">
              <div className="flex items-start justify-between gap-3">
                <span className="grid size-10 place-items-center rounded-2xl bg-[rgba(124,140,255,.1)] text-[var(--color-lime)]">
                  <item.icon size={19} />
                </span>
                <span className="mono text-[11px] text-[var(--color-dim)]">0{index + 1}</span>
              </div>
              <h3 className="display mt-5 text-xl font-semibold tracking-[-0.04em]">{item.judul}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{item.teks}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-4 md:px-6">
        <div className="relative overflow-hidden rounded-[20px] border border-[var(--color-line)] bg-[var(--color-panel2)] px-6 py-8 text-[var(--color-ink)] shadow-[0_34px_70px_-42px_rgba(0,0,0,.9)] md:px-10 md:py-10">
          <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-[rgba(124,140,255,.38)] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-[rgba(79,209,161,.25)] blur-3xl" />
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-xl">
              <div className="eyebrow mb-2 text-[var(--color-dim)]">Untuk pengelola toko</div>
              <h2 className="hero-title text-3xl md:text-[38px]">Masuk untuk melihat antrean nyata.</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-mute)]">
                Kredensial mengikuti <code>ADMIN_PASSWORD</code> dan <code>SUPIR_PASSWORD</code> yang dipakai saat seed backend.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/login" className="btn btn-primary">
                Masuk admin / supir <ArrowRight size={16} />
              </Link>
              <Link to="/chat" className="btn border border-[var(--color-line2)] text-[var(--color-ink)] hover:bg-[var(--surface-hover)]">
                Simulasi pelanggan
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
