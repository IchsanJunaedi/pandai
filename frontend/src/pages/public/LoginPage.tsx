import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react'
import { usePandai } from '../../lib/store'
import { Alert } from '../../components/ui'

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
      <div className="grid min-h-dvh place-items-center text-sm text-[var(--color-mute)]">Memeriksa sesi...</div>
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
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute inset-0 dot-grid opacity-35" />
      <div className="pointer-events-none absolute left-1/2 top-0 size-[500px] -translate-x-1/2 rounded-full bg-[var(--color-lime)]/8 blur-3xl" />
      <div className="relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-[var(--color-line)] bg-[var(--color-panel)] shadow-2xl md:grid-cols-[1fr_1.05fr]">
        <div className="hidden flex-col justify-between border-r border-[var(--color-line)] bg-[#0f1114] p-8 md:flex">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-xl bg-[var(--color-lime)] font-bold text-[#0c0d10]">P</span>
            <span className="display text-lg font-semibold">PANDAI</span>
          </div>
          <div>
            <div className="eyebrow mb-3">Portal pengelola</div>
            <h1 className="display text-3xl font-semibold leading-tight tracking-tight">
              Satu dasbor untuk <span className="text-[var(--color-lime)]">toko & pengantaran.</span>
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-[var(--color-mute)]">
              Semua data dibaca dan diubah langsung melalui API PANDAI: persetujuan pesanan, pembayaran, stok, bon,
              penggantian, rencana AI, hingga serah terima.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--color-dim)]">
            <ShieldCheck size={14} /> Token sesi berlaku 12 jam
          </div>
        </div>

        <div className="p-6 md:p-9">
          <div className="mb-7">
            <div className="eyebrow mb-2">Masuk</div>
            <h2 className="display text-2xl font-semibold">Selamat datang kembali</h2>
            <p className="mt-1 text-sm text-[var(--color-mute)]">
              Gunakan akun yang dibuat oleh seed backend sesuai isi <code>.env</code>.
            </p>
          </div>
          <Alert message={pesan} ok={ok} />
          <form onSubmit={(e) => void submit(e)} className="space-y-4">
            <div>
              <label className="label" htmlFor="username">
                Username
              </label>
              <div className="relative">
                <UserRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]" />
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
                <LockKeyhole size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]" />
                <input
                  id="password"
                  className="input px-10"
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
            <button type="submit" className="btn btn-primary w-full" disabled={mengirim}>
              {mengirim ? 'Memproses...' : 'Masuk ke portal'}
            </button>
          </form>

          <div className="mt-7 border-t border-[var(--color-line)] pt-5">
            <div className="eyebrow mb-3">Akun demo dari seed</div>
            <div className="space-y-2">
              {DEMO.map((akun) => (
                <button
                  key={akun.username}
                  type="button"
                  onClick={() => isi(akun)}
                  className="card-hover flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3.5 py-2.5 text-left transition-colors"
                >
                  <span>
                    <span className="block text-sm font-medium">
                      {akun.label} <span className="mono text-xs text-[var(--color-mute)]">· {akun.username}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--color-mute)]">{akun.desc}</span>
                  </span>
                  <span className="mono text-[11px] text-[var(--color-lime)]">Isi</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
