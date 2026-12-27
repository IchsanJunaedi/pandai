import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Eye, EyeOff, LockKeyhole, ShieldCheck, Store, UserRound } from 'lucide-react'
import { usePandai } from '../../lib/store'
import { Alert } from '../../components/ui'
import { ThemeToggle } from '../../components/ThemeToggle'

const DEMO = [
  {
    label: 'Admin',
    username: 'admin',
    password: import.meta.env.VITE_DEMO_ADMIN_PASSWORD ?? '',
    desc: 'Kelola pesanan, stok, kas, dan laporan',
  },
  {
    label: 'Sopir 1',
    username: 'supir1',
    password: import.meta.env.VITE_DEMO_SUPIR_PASSWORD ?? '',
    desc: 'Akun supir pertama dari seed',
  },
  {
    label: 'Sopir 2',
    username: 'supir2',
    password: import.meta.env.VITE_DEMO_SUPIR_PASSWORD ?? '',
    desc: 'Akun supir kedua dari seed',
  },
]

const AKSES = [
  'Persetujuan, pembayaran, dan penggantian',
  'Stok, bon, kas, dan laporan',
  'Jadwal kirim dan bukti serah terima',
]

export function LoginPage() {
  const { user, loading, login } = usePandai()
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [lihat, setLihat] = useState(false)
  const [pesan, setPesan] = useState('')
  const [ok, setOk] = useState(false)
  const [mengirim, setMengirim] = useState(false)

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="flex flex-col items-center gap-4 text-sm text-[var(--color-mute)]">
          <span className="grid size-12 place-items-center rounded-2xl bg-[var(--color-lime)] text-[var(--color-accent-ink)] shadow-[0_16px_30px_-18px_rgba(124,140,255,.9)]">
            <Store size={22} />
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="size-2 rounded-full bg-[var(--color-lime)] pulse-dot" /> Memeriksa sesi...
          </span>
        </div>
      </div>
    )
  }

  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/sopir'} replace />

  function isi(akun: (typeof DEMO)[number]) {
    setUsername(akun.username)
    setPassword(akun.password)
    setPesan(
      akun.password
        ? ''
        : 'Masukkan password akun demo. Nilainya mengikuti ADMIN_PASSWORD/SUPIR_PASSWORD di .env backend.',
    )
    setOk(akun.password !== '')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!username.trim() || !password) {
      setOk(false)
      setPesan('Username dan password wajib diisi.')
      return
    }
    setMengirim(true)
    const hasil = await login(username, password)
    setMengirim(false)
    setOk(hasil.ok)
    setPesan(hasil.pesan ?? '')
    if (hasil.ok && hasil.user) {
      const role = hasil.user.role
      const from = (location.state as { from?: string } | null)?.from
      const awalan = role === 'admin' ? '/admin' : '/sopir'
      const tujuan = from && from.startsWith(awalan) ? from : awalan
      navigate(tujuan, { replace: true })
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10 md:py-14">
      <div className="absolute right-4 top-4 z-20">
        <ThemeToggle />
      </div>
      <div className="pointer-events-none absolute inset-0 dot-grid opacity-35" />
      <div className="pointer-events-none absolute left-1/2 top-0 size-[560px] -translate-x-1/2 rounded-full bg-[rgba(124,140,255,.14)] blur-3xl" />
      <div className="relative w-full max-w-5xl">
        <div className="rise iso-stage grid md:grid-cols-[1fr_1.05fr]">
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 pixel-floor opacity-45" />
          <div className="pointer-events-none absolute -left-16 -top-16 size-56 rounded-full bg-[rgba(124,140,255,.14)] blur-2xl" />

          <div className="relative hidden flex-col justify-between p-8 md:flex lg:p-9">
            <Link to="/" className="flex w-fit items-center gap-2.5" aria-label="Kembali ke beranda PANDAI">
              <span className="grid size-9 place-items-center rounded-[11px] bg-[var(--color-lime)] text-[var(--color-accent-ink)] shadow-[0_12px_24px_-14px_rgba(124,140,255,.9)]">
                <Store size={18} />
              </span>
              <span className="display text-[19px] font-semibold tracking-[-0.04em]">PANDAI</span>
            </Link>

            <div className="my-8">
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line2)] bg-[var(--surface-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--color-mute)] backdrop-blur">
                Portal pengelola
              </div>
              <h1 className="hero-title text-[40px] text-[var(--color-ink)] lg:text-[46px]">
                Satu dasbor untuk
                <br />
                <span className="text-[var(--color-lime2)]">toko &amp; pengantaran.</span>
              </h1>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-[var(--color-mute)]">
                Semua data dibaca dan diubah langsung melalui API PANDAI, dari persetujuan pesanan sampai serah terima.
              </p>
              <ul className="mt-6 space-y-2">
                {AKSES.map((item) => (
                  <li
                    key={item}
                    className="flex items-center gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--surface-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--color-ink)] backdrop-blur"
                  >
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[rgba(79,209,161,.12)] text-[var(--color-positive)]">
                      <Check size={12} strokeWidth={2.8} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex w-fit items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--surface-soft)] px-3 py-1.5 text-xs text-[var(--color-mute)] backdrop-blur">
              <ShieldCheck size={14} className="text-[var(--color-positive)]" /> Token sesi berlaku 12 jam
            </div>
          </div>

          <div className="relative bg-[var(--color-panel)] p-6 md:p-9 lg:p-10">
            <div className="mb-7 flex items-start justify-between gap-4">
              <div>
                <div className="eyebrow mb-2">Masuk</div>
                <h2 className="display text-[28px] font-semibold tracking-[-0.045em]">Selamat datang kembali</h2>
                <p className="mt-1.5 text-balance text-sm leading-relaxed text-[var(--color-mute)]">
                  Gunakan akun yang dibuat oleh seed backend sesuai isi <code>.env</code>.
                </p>
              </div>
              <Link to="/" className="btn btn-ghost btn-sm shrink-0 px-2.5 text-xs" aria-label="Kembali ke beranda">
                <ArrowLeft size={14} /> Beranda
              </Link>
            </div>

            <Alert message={pesan} ok={ok} />

            <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="username">
                  Username
                </label>
                <div className="relative">
                  <UserRound
                    size={16}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
                  />
                  <input
                    id="username"
                    className="input pl-10"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="admin, supir1, atau supir2"
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <LockKeyhole
                    size={16}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]"
                  />
                  <input
                    id="password"
                    className="input pl-10 pr-10"
                    type={lihat ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                    onClick={() => setLihat(!lihat)}
                    aria-label={lihat ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {lihat ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
              <button type="submit" className="btn btn-primary w-full !py-3" disabled={mengirim}>
                {mengirim ? 'Memproses...' : 'Masuk ke portal'}
              </button>
            </form>

            <div className="mt-7 border-t border-[var(--color-line)] pt-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="eyebrow">Akun demo dari seed</span>
                <span className="mono text-[10.5px] text-[var(--color-dim)]">{DEMO.length} akun</span>
              </div>
              <div className="space-y-2">
                {DEMO.map((akun) => (
                  <button
                    key={akun.username}
                    type="button"
                    onClick={() => isi(akun)}
                    className="card-hover group flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2.5 text-left hover:bg-[var(--color-panel3)]"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                        {akun.label}
                        <span className="mono text-[10.5px] font-normal text-[var(--color-dim)]">
                          {akun.username}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[var(--color-mute)]">{akun.desc}</span>
                    </span>
                    <span className="shrink-0 rounded-full border border-[var(--color-line)] bg-[var(--color-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-lime)] transition-colors group-hover:border-[rgba(124,140,255,.3)]">
                      Isi
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="mt-5 text-center text-xs text-[var(--color-mute)] md:hidden">
          <Link to="/" className="font-medium text-[var(--color-ink)] underline decoration-[var(--color-line2)] underline-offset-4">
            Kembali ke beranda
          </Link>
        </p>
      </div>
    </div>
  )
}
