import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from '../../components/ikon'
import { Lambang, Logo } from '../../components/Logo'
import { api } from '../../lib/api'
import { useAsyncData } from '../../lib/hooks'
import { usePandai } from '../../lib/store'
import { Alert } from '../../components/ui'

/** Tombol isi cepat hanya muncul kalau password demo diatur saat build. */
const DEMO = [
  { label: 'Admin', username: 'admin', password: import.meta.env.VITE_DEMO_ADMIN_PASSWORD ?? '' },
  { label: 'Sopir 1', username: 'supir1', password: import.meta.env.VITE_DEMO_SUPIR_PASSWORD ?? '' },
  { label: 'Sopir 2', username: 'supir2', password: import.meta.env.VITE_DEMO_SUPIR_PASSWORD ?? '' },
].filter((akun) => akun.password)

/** Dinding bata di kaki halaman; lapis teratasnya belum penuh, seperti sedang dibangun. */
function DindingBata() {
  return (
    <svg className="absolute inset-x-0 bottom-0 h-[150px] w-full text-[var(--bata-masuk)]" aria-hidden="true">
      <defs>
        <pattern id="bata" width="75" height="50" patternUnits="userSpaceOnUse">
          <path d="M0 0h72v22H0zM0 25h34.5v22H0zM37.5 25H75v22H37.5z" fill="currentColor" />
        </pattern>
        <pattern id="bata-atas" width="525" height="25" patternUnits="userSpaceOnUse">
          <path d="M37.5 0h72v22h-72zM112.5 0h72v22h-72zM337.5 0h72v22h-72z" fill="currentColor" />
        </pattern>
      </defs>
      <rect y="25" width="100%" height="25" fill="url(#bata-atas)" />
      <rect y="50" width="100%" height="100" fill="url(#bata)" />
    </svg>
  )
}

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
  const toko = useAsyncData<{ nama_toko: string }>(() => api.get('/publik/beranda'), [])

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="flex flex-col items-center gap-4 text-sm text-[var(--color-mute)]">
          <Lambang size={40} />
          Memeriksa sesi...
        </div>
      </div>
    )
  }

  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/sopir'} replace />

  function isi(akun: (typeof DEMO)[number]) {
    setUsername(akun.username)
    setPassword(akun.password)
    setPesan('')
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
    <div className="halaman-masuk relative flex min-h-dvh items-center justify-center overflow-hidden px-4 pb-44 pt-20">
      <DindingBata />
      <main className="relative w-full max-w-[380px]">
        <h1 className="sr-only">Masuk</h1>
        <Logo />
        <p className="mb-7 mt-3 min-h-6 text-[var(--color-mute)]">{toko.data?.nama_toko}</p>

        <Alert message={pesan} ok={ok} />

        <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor="username">
              Username
            </label>
            <div className="relative">
              <input
                id="username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="password">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                className="input pr-10"
                type={lihat ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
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
            {mengirim ? 'Memproses...' : 'Masuk'}
          </button>
        </form>

        {DEMO.length > 0 ? (
          <div className="mt-7 flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] pt-5">
            <span className="mr-1 text-xs text-[var(--color-mute)]">Akun demo</span>
            {DEMO.map((akun) => (
              <button key={akun.username} type="button" onClick={() => isi(akun)} className="btn btn-outline btn-sm">
                {akun.label}
              </button>
            ))}
          </div>
        ) : null}

        <Link to="/" className="mt-6 inline-block text-sm text-[var(--color-mute)] hover:text-[var(--color-ink)]">
          Kembali ke beranda
        </Link>
      </main>
    </div>
  )
}
