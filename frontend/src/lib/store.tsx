import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, apiRequest, hapusSesi, muatSesi, pesanError, simpanSesi } from './api'
import type { Hasil, Ringkasan, Session, User } from './types'

export interface LoginResult extends Hasil {
  user?: User
}

export interface PandaiKonteks {
  user: User | null
  session: Session | null
  loading: boolean
  ringkasan: Ringkasan | null
  login: (username: string, password: string) => Promise<LoginResult>
  logout: () => Promise<Hasil>
  refreshRingkasan: () => Promise<void>
}

const KonteksPandai = createContext<PandaiKonteks | null>(null)

export function PandaiProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => muatSesi())
  const [user, setUser] = useState<User | null>(() => muatSesi()?.user ?? null)
  const [loading, setLoading] = useState(true)
  const [ringkasan, setRingkasan] = useState<Ringkasan | null>(null)

  useEffect(() => {
    let batal = false
    const sesi = muatSesi()
    if (!sesi) {
      setLoading(false)
      return
    }
    api
      .get<User>('/auth/me')
      .then((hasil) => {
        if (batal) return
        const baru = { ...sesi, user: hasil }
        simpanSesi(baru)
        setSession(baru)
        setUser(hasil)
      })
      .catch(() => {
        if (batal) return
        hapusSesi()
        setSession(null)
        setUser(null)
      })
      .finally(() => {
        if (!batal) setLoading(false)
      })
    return () => {
      batal = true
    }
  }, [])

  useEffect(() => {
    const ditolak = () => {
      hapusSesi()
      setSession(null)
      setUser(null)
      setRingkasan(null)
    }
    window.addEventListener('pandai:unauthorized', ditolak)
    return () => window.removeEventListener('pandai:unauthorized', ditolak)
  }, [])

  const refreshRingkasan = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setRingkasan(null)
      return
    }
    try {
      const hasil = await api.get<Ringkasan>('/ringkasan')
      setRingkasan(hasil)
    } catch {
      setRingkasan(null)
    }
  }, [user])

  useEffect(() => {
    if (!user) {
      setRingkasan(null)
      return
    }
    void refreshRingkasan()
  }, [user, refreshRingkasan])

  const login = useCallback(async (username: string, password: string): Promise<LoginResult> => {
    try {
      const baru = await apiRequest<Session>('/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
        auth: false,
      })
      simpanSesi(baru)
      setSession(baru)
      setUser(baru.user)
      return { ok: true, pesan: `Selamat datang, ${baru.user.nama}.`, user: baru.user }
    } catch (e) {
      return { ok: false, pesan: pesanError(e) }
    }
  }, [])

  const logout = useCallback(async (): Promise<Hasil> => {
    try {
      await api.post<void>('/auth/logout')
      return { ok: true, pesan: 'Anda sudah keluar.' }
    } catch (e) {
      return { ok: false, pesan: pesanError(e) }
    } finally {
      hapusSesi()
      setSession(null)
      setUser(null)
      setRingkasan(null)
    }
  }, [])

  const nilai = useMemo<PandaiKonteks>(
    () => ({ user, session, loading, ringkasan, login, logout, refreshRingkasan }),
    [user, session, loading, ringkasan, login, logout, refreshRingkasan],
  )

  return <KonteksPandai.Provider value={nilai}>{children}</KonteksPandai.Provider>
}

export function usePandai(): PandaiKonteks {
  const konteks = useContext(KonteksPandai)
  if (!konteks) throw new Error('usePandai harus dipakai di dalam PandaiProvider.')
  return konteks
}
