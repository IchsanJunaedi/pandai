import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { pesanError } from './api'

export interface AsyncState<T> {
  data: T | null
  loading: boolean
  error: string
  reload: () => void
  setData: Dispatch<SetStateAction<T | null>>
}

export function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let aktif = true
    setLoading(true)
    setError('')
    loaderRef
      .current()
      .then((hasil) => {
        if (aktif) setData(hasil)
      })
      .catch((e: unknown) => {
        if (aktif) setError(pesanError(e))
      })
      .finally(() => {
        if (aktif) setLoading(false)
      })
    return () => {
      aktif = false
    }
  }, [...deps, nonce])

  return {
    data,
    loading,
    error,
    reload: () => setNonce((n) => n + 1),
    setData,
  }
}

export function useActionLoading() {
  const [loading, setLoading] = useState(false)
  async function jalankan<T>(aksi: () => Promise<T>): Promise<T> {
    setLoading(true)
    try {
      return await aksi()
    } finally {
      setLoading(false)
    }
  }
  return { loading, jalankan }
}

export function useBeforeUnload(aktif: boolean): void {
  useEffect(() => {
    if (!aktif) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [aktif])
}

/** Kunci acak per transaksi. Isi yang sama memakai kunci yang sama sampai berhasil, jadi klik dobel atau
 *  kirim ulang saat sinyal putus hanya tercatat sekali di server. */
export function useKunciTransaksi() {
  const simpan = useRef<{ isi: string; kunci: string } | null>(null)
  return {
    ambil(isi: unknown): string {
      const teks = JSON.stringify(isi)
      if (simpan.current?.isi !== teks) {
        // getRandomValues, bukan randomUUID, karena yang kedua tidak ada di alamat http biasa.
        const acak = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
        simpan.current = { isi: teks, kunci: acak }
      }
      return simpan.current.kunci
    },
    selesai() {
      simpan.current = null
    },
  }
}
