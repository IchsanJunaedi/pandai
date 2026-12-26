import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from './ui'
import { subscribeToast } from '../lib/toast'
import type { ToastPayload, ToastTone } from '../lib/toast'

const META: Record<ToastTone, { Icon: LucideIcon; text: string; border: string; bg: string }> = {
  success: {
    Icon: CheckCircle2,
    text: 'text-[var(--color-positive)]',
    border: 'border-[rgba(79,209,161,.3)]',
    bg: 'bg-[rgba(79,209,161,.1)]',
  },
  error: {
    Icon: AlertCircle,
    text: 'text-[var(--color-coral)]',
    border: 'border-[rgba(255,123,123,.3)]',
    bg: 'bg-[rgba(255,123,123,.1)]',
  },
  info: {
    Icon: Info,
    text: 'text-[var(--color-sky)]',
    border: 'border-[rgba(112,196,255,.3)]',
    bg: 'bg-[rgba(112,196,255,.1)]',
  },
}

export function ToastHost() {
  const [daftar, setDaftar] = useState<ToastPayload[]>([])

  useEffect(() => {
    return subscribeToast((toast) => {
      setDaftar((prev) => [...prev.slice(-3), toast])
      window.setTimeout(() => {
        setDaftar((prev) => prev.filter((item) => item.id !== toast.id))
      }, 4200)
    })
  }, [])

  if (daftar.length === 0) return null

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
      aria-live="polite"
      aria-label="Notifikasi"
    >
      {daftar.map((toast) => {
        const meta = META[toast.tone]
        return (
          <div
            key={toast.id}
            className={cn(
              'toast-item pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-[var(--color-panel)] p-3.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,.9)]',
              meta.border,
            )}
            role="status"
          >
            <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg', meta.bg, meta.text)}>
              <meta.Icon size={15} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              {toast.title ? (
                <div className="text-xs font-semibold text-[var(--color-ink)]">{toast.title}</div>
              ) : null}
              <div className="text-[12.5px] leading-relaxed text-[var(--color-mute)]">{toast.message}</div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon size-7 shrink-0"
              onClick={() => setDaftar((prev) => prev.filter((item) => item.id !== toast.id))}
              aria-label="Tutup notifikasi"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
