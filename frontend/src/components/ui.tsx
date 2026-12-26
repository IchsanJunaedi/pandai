import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Tone } from '../lib/types'

export function cn(...items: (string | false | null | undefined)[]): string {
  return items.filter(Boolean).join(' ')
}

export const TONE_STYLE: Record<Tone, { background: string; color: string; borderColor: string }> = {
  lime: { background: 'rgba(184,242,109,.12)', color: '#c9f78b', borderColor: 'rgba(184,242,109,.24)' },
  amber: { background: 'rgba(247,185,85,.12)', color: '#ffd18a', borderColor: 'rgba(247,185,85,.24)' },
  coral: { background: 'rgba(255,122,107,.12)', color: '#ff9c90', borderColor: 'rgba(255,122,107,.24)' },
  sky: { background: 'rgba(124,200,255,.12)', color: '#a4dbff', borderColor: 'rgba(124,200,255,.24)' },
  violet: { background: 'rgba(183,156,255,.12)', color: '#d0bdff', borderColor: 'rgba(183,156,255,.24)' },
  neutral: { background: 'rgba(255,255,255,.06)', color: '#b2b6bf', borderColor: 'rgba(255,255,255,.1)' },
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="badge" style={TONE_STYLE[tone]}>
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  )
}

export function PageHead({
  eyebrow,
  title,
  desc,
  action,
}: {
  eyebrow?: string
  title: string
  desc?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
        <h1 className="display text-3xl font-semibold text-[var(--color-ink)] md:text-4xl">{title}</h1>
        {desc ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--color-mute)]">{desc}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  desc,
  children,
  wide = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  desc?: string
  children: ReactNode
  wide?: boolean
}) {
  if (!open) return null
  return (
    <div className="overlay flex items-end justify-center p-0 md:items-center md:p-6" onMouseDown={onClose}>
      <div
        className={cn('pop card-solid max-h-[92vh] w-full overflow-y-auto scroll-thin shadow-2xl', wide ? 'max-w-3xl' : 'max-w-lg')}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--color-line)] bg-[var(--color-panel)] px-5 py-4">
          <div>
            <h2 className="display text-xl font-semibold">{title}</h2>
            {desc ? <p className="mt-1 text-sm text-[var(--color-mute)]">{desc}</p> : null}
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Tutup">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Empty({ title, desc, action }: { title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 h-10 w-10 rounded-2xl border border-dashed border-[var(--color-line2)]" />
      <div className="font-medium">{title}</div>
      {desc ? <p className="mt-1 max-w-sm text-sm text-[var(--color-mute)]">{desc}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function Alert({ message, ok = true }: { message: string; ok?: boolean }) {
  if (!message) return null
  return (
    <div
      className="mb-4 rounded-xl border px-4 py-3 text-sm"
      style={{
        background: ok ? 'rgba(184,242,109,.08)' : 'rgba(255,122,107,.09)',
        borderColor: ok ? 'rgba(184,242,109,.22)' : 'rgba(255,122,107,.24)',
        color: ok ? '#d6ff9c' : '#ffb0a5',
      }}
    >
      {message}
    </div>
  )
}

export function Stat({ label, value, sub, tone = 'lime' }: { label: string; value: ReactNode; sub?: string; tone?: Tone }) {
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[.13em] text-[var(--color-dim)]">
        <span className="size-1.5 rounded-full" style={{ background: TONE_STYLE[tone].color }} />
        {label}
      </div>
      <div className="display tnum mt-3 text-2xl font-semibold md:text-3xl">{value}</div>
      {sub ? <div className="mt-1 text-xs text-[var(--color-mute)]">{sub}</div> : null}
    </div>
  )
}

export function ProductVisual({ kategori, size = 'md' }: { kategori: string; size?: 'sm' | 'md' | 'lg' }) {
  const palette = ['#b8f26d', '#7cc8ff', '#f7b955', '#b79cff', '#ff7a6b']
  const index = [...kategori].reduce((t, c) => t + c.charCodeAt(0), 0) % palette.length
  const color = palette[index]
  const height = size === 'sm' ? 'h-16' : size === 'lg' ? 'h-64' : 'h-36'
  return (
    <div
      className={cn('dot-grid relative flex items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-line)]', height)}
      style={{ background: `radial-gradient(circle at 30% 25%, ${color}28, transparent 58%), #15181d` }}
    >
      <div className="absolute inset-x-5 bottom-4 h-px tick-line opacity-60" />
      <div
        className="display select-none text-4xl font-semibold opacity-80"
        style={{ color }}
      >
        {kategori.slice(0, 2).toUpperCase()}
      </div>
    </div>
  )
}
