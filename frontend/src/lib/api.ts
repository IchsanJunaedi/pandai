import type { Page, Session } from './types'
import { toast } from './toast'

export const API_BASE = (import.meta.env.VITE_API_BASE ?? '/api').replace(/\/+$/, '')
export const API_ROOT = API_BASE.replace(/\/api$/i, '')
const KUNCI_SESI = 'pandai.session.v2'

export class ApiError extends Error {
  status: number
  kode: string
  detail: unknown

  constructor(status: number, message: string, kode = 'kesalahan', detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.kode = kode
    this.detail = detail
  }
}

function bacaSesiAwal(): Session | null {
  if (typeof window === 'undefined') return null
  try {
    const mentah = window.localStorage.getItem(KUNCI_SESI)
    if (!mentah) return null
    const sesi = JSON.parse(mentah) as Partial<Session>
    if (!sesi.token || !sesi.user || !sesi.kedaluwarsa) return null
    if (new Date(sesi.kedaluwarsa).getTime() <= Date.now()) {
      window.localStorage.removeItem(KUNCI_SESI)
      return null
    }
    return sesi as Session
  } catch {
    return null
  }
}

let tokenMemori: string | null = bacaSesiAwal()?.token ?? null

export function muatSesi(): Session | null {
  const sesi = bacaSesiAwal()
  tokenMemori = sesi?.token ?? null
  return sesi
}

export function simpanSesi(sesi: Session): void {
  tokenMemori = sesi.token
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KUNCI_SESI, JSON.stringify(sesi))
    } catch {
      tokenMemori = sesi.token
    }
  }
}

export function hapusSesi(): void {
  tokenMemori = null
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(KUNCI_SESI)
    } catch {
      tokenMemori = null
    }
  }
}

export function tokenSaatIni(): string | null {
  return tokenMemori
}

export function apiUrl(path: string, root = false): string {
  if (/^https?:\/\//i.test(path)) return path
  const bersih = path.startsWith('/') ? path : `/${path}`
  return `${root ? API_ROOT : API_BASE}${bersih}`
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  auth?: boolean
  root?: boolean
}

async function bacaGalat(response: Response): Promise<ApiError> {
  let data: unknown = null
  const teks = await response.text()
  if (teks) {
    try {
      data = JSON.parse(teks)
    } catch {
      data = teks
    }
  }
  if (
    typeof data === 'object' &&
    data !== null &&
    'error' in data &&
    typeof data.error === 'object' &&
    data.error !== null
  ) {
    const e = data.error as { kode?: unknown; pesan?: unknown; detail?: unknown }
    return new ApiError(
      response.status,
      typeof e.pesan === 'string' ? e.pesan : `Permintaan gagal (${response.status}).`,
      typeof e.kode === 'string' ? e.kode : 'kesalahan',
      e.detail,
    )
  }
  if (typeof data === 'string' && data.trim()) {
    return new ApiError(response.status, data, 'kesalahan', data)
  }
  return new ApiError(response.status, `Permintaan gagal (${response.status}).`)
}

function beriHeaderAuth(headers: Headers, auth: boolean): void {
  if (auth && tokenMemori) headers.set('Authorization', `Bearer ${tokenMemori}`)
}

async function siapkanGalat(response: Response, path: string, auth: boolean): Promise<ApiError> {
  if (response.status === 401 && auth && path !== '/auth/login') {
    hapusSesi()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pandai:unauthorized'))
    }
  }
  const galat = await bacaGalat(response)
  if (response.status >= 500) toast.error(galat.message, 'Kesalahan server')
  return galat
}

async function minta(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch {
    const galat = new ApiError(0, 'Tidak dapat terhubung ke server. Periksa internet, lalu coba lagi.')
    toast.error(galat.message, 'Koneksi gagal')
    throw galat
  }
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { body, headers, auth = true, root = false, ...rest } = options
  const finalHeaders = new Headers(headers)
  finalHeaders.set('Accept', 'application/json')
  beriHeaderAuth(finalHeaders, auth)
  let finalBody: BodyInit | undefined
  if (body instanceof FormData) {
    finalBody = body
  } else if (body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json')
    finalBody = JSON.stringify(body)
  }
  const response = await minta(apiUrl(path, root), {
    ...rest,
    headers: finalHeaders,
    body: finalBody,
  })
  if (!response.ok) throw await siapkanGalat(response, path, auth)
  if (response.status === 204) return undefined as T
  const teks = await response.text()
  if (!teks) return undefined as T
  try {
    return JSON.parse(teks) as T
  } catch {
    return teks as T
  }
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
}

export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const headers = new Headers()
  headers.set('Accept', 'application/json')
  beriHeaderAuth(headers, true)
  const response = await minta(apiUrl(path), { method: 'POST', headers, body: form })
  if (!response.ok) throw await siapkanGalat(response, path, true)
  const teks = await response.text()
  if (!teks) return undefined as T
  try {
    return JSON.parse(teks) as T
  } catch {
    return teks as T
  }
}

export async function apiBlob(path: string): Promise<Blob> {
  const headers = new Headers()
  beriHeaderAuth(headers, true)
  const response = await minta(apiUrl(path), { headers })
  if (!response.ok) throw await siapkanGalat(response, path, true)
  return response.blob()
}

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams()
  for (const [kunci, nilai] of Object.entries(params)) {
    if (nilai === undefined || nilai === null || nilai === '') continue
    q.set(kunci, String(nilai))
  }
  const teks = q.toString()
  return teks ? `?${teks}` : ''
}

export async function getAllPages<T>(
  path: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
  perHalaman = 100,
): Promise<T[]> {
  const hasil: T[] = []
  for (let halaman = 1; halaman <= 100; halaman += 1) {
    const qs = buildQuery({ ...params, halaman, per_halaman: perHalaman })
    const pemisah = path.includes('?') ? '&' : '?'
    const url = qs ? `${path}${pemisah}${qs.slice(1)}` : path
    const page = await api.get<Page<T>>(url)
    hasil.push(...page.data)
    if (page.data.length === 0 || hasil.length >= page.total) break
  }
  return hasil
}

export function pesanError(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof Error) return e.message
  return 'Terjadi kesalahan saat menghubungi server.'
}

export function fileApiPath(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const bersih = path.replace(/^\/+/, '').replace(/^api\/files\//, '').replace(/^files\//, '')
  return `/files/${bersih}`
}

export function pathLampiran(path: string | null | undefined): string | null {
  if (!path) return null
  return /^https?:\/\//i.test(path) ? path : fileApiPath(path)
}

export function publikFileUrl(path: string | null | undefined): string | null {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  const bersih = path.replace(/^\/+/, '').replace(/^api\/publik\/files\//, '').replace(/^publik\/files\//, '')
  return `${API_BASE}/publik/files/${bersih}`
}
