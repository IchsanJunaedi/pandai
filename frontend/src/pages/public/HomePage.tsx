import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Brain,
  ClipboardCheck,
  MessageSquare,
  PackageCheck,
  ShieldCheck,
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
  const sehat = useAsyncData<Sehat>(() => apiRequest<Sehat>('/sehat', { auth: false }), [])

  return (
    <div>
      <section className="relative overflow-hidden border-b border-[var(--color-line)]">
        <div className="pointer-events-none absolute inset-0 dot-grid opacity-40" />
        <div className="pointer-events-none absolute -right-40 -top-40 size-[560px] rounded-full bg-[var(--color-lime)]/8 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 md:px-6 md:py-24 lg:grid-cols-[1.1fr_.9fr]">
          <div className="rise">
            <div className="eyebrow mb-5 flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-[var(--color-lime)] pulse-dot" />
              Agen AI niaga digital · toko material
            </div>
            <h1 className="display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-[var(--color-ink)] md:text-6xl">
              AI menyiapkan.
              <br />
              <span className="text-[var(--color-lime)]">Manusia memutuskan.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-[var(--color-mute)]">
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

          <div className="card-solid relative overflow-hidden p-6 md:p-7">
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <div className="eyebrow mb-1">Alur utama</div>
                <div className="display text-xl font-semibold">Dari chat sampai selesai</div>
              </div>
              <span className="grid size-11 place-items-center rounded-2xl bg-[var(--color-lime)] text-[#0c0d10]">
                <PackageCheck size={21} />
              </span>
            </div>
            <div className="space-y-3">
              {ALUR.map((item, index) => (
                <div key={item.judul} className="flex gap-3 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] p-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--color-line2)] text-[var(--color-lime)]">
                    <item.icon size={17} />
                  </span>
                  <div>
                    <div className="text-sm font-semibold">
                      <span className="mono mr-2 text-xs text-[var(--color-dim)]">0{index + 1}</span>
                      {item.judul}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-mute)]">{item.teks}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-20">
        <div className="mb-8 max-w-2xl">
          <div className="eyebrow mb-2">Yang sudah berjalan di backend</div>
          <h2 className="display text-3xl font-semibold tracking-tight md:text-4xl">Satu sistem, tiga peran.</h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--color-mute)]">
            Pelanggan memakai WhatsApp, admin memakai dashboard ini, dan supir mendapat antrean tugas dari ponsel.
            Semua membaca sumber data yang sama.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FITUR.map((item) => (
            <article key={item.judul} className="card p-5">
              <span className="grid size-10 place-items-center rounded-2xl bg-[rgba(184,242,109,.1)] text-[var(--color-lime)]">
                <item.icon size={19} />
              </span>
              <h3 className="display mt-4 text-lg font-semibold">{item.judul}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-mute)]">{item.teks}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-[var(--color-line)] bg-[var(--color-panel)]/45">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-5 px-4 py-10 md:flex-row md:items-center md:px-6">
          <div>
            <div className="eyebrow mb-2">Untuk pengelola toko</div>
            <h2 className="display text-2xl font-semibold">Masuk untuk melihat antrean nyata.</h2>
            <p className="mt-1.5 text-sm text-[var(--color-mute)]">
              Kredensial mengikuti <code>ADMIN_PASSWORD</code> dan <code>SUPIR_PASSWORD</code> yang dipakai saat seed backend.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/login" className="btn btn-primary">
              Masuk admin / supir <ArrowRight size={16} />
            </Link>
            <Link to="/chat" className="btn btn-outline">
              Simulasi pelanggan
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
