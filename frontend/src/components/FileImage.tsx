import { useEffect, useState } from 'react'
import { apiBlob, fileApiPath } from '../lib/api'

export function useFileUrl(path: string | null | undefined): { url: string | null; loading: boolean; error: string } {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let aktif = true
    let objectUrl: string | null = null
    if (!path) {
      setUrl(null)
      setLoading(false)
      setError('')
      return
    }
    if (/^https?:\/\//i.test(path)) {
      setUrl(path)
      setLoading(false)
      setError('')
      return
    }
    setLoading(true)
    setError('')
    apiBlob(fileApiPath(path))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (aktif) setUrl(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
      .catch(() => {
        if (aktif) {
          setUrl(null)
          setError('Gagal memuat berkas.')
        }
      })
      .finally(() => {
        if (aktif) setLoading(false)
      })
    return () => {
      aktif = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  return { url, loading, error }
}

export function FileImage({
  path,
  alt,
  className,
}: {
  path: string | null | undefined
  alt: string
  className?: string
}) {
  const { url, loading, error } = useFileUrl(path)
  if (!path) return null
  if (loading) {
    return (
      <div className={`skeleton grid min-h-36 place-items-center rounded-xl text-xs text-[var(--color-mute)] ${className ?? ''}`}>
        Memuat foto...
      </div>
    )
  }
  if (error || !url) {
    return (
      <div className={`grid min-h-24 place-items-center rounded-xl border border-dashed border-[var(--color-line2)] px-3 text-center text-xs text-[var(--color-mute)] ${className ?? ''}`}>
        {error || 'Foto tidak tersedia.'}
      </div>
    )
  }
  return <img src={url} alt={alt} className={className} />
}
