import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  BrickWall,
  Droplets,
  Grid2x2,
  Hammer,
  HomeRoof,
  Layers,
  LockKeyhole,
  Package,
  PackageOpen,
  PaintRoller,
  Plank,
  Wrench,
  X,
  Zap,
} from './ikon'
import type { PropIkon } from './ikon'
import { publikFileUrl } from '../lib/api'
import type { Tone } from '../lib/types'

export function cn(...items: (string | false | null | undefined)[]): string {
  return items.filter(Boolean).join(' ')
}

export const TONE_STYLE: Record<Tone, { background: string; color: string; borderColor: string }> = {
  lime: { background: 'var(--tone-lime-bg)', color: 'var(--tone-lime-fg)', borderColor: 'var(--tone-lime-border)' },
  amber: { background: 'var(--tone-amber-bg)', color: 'var(--tone-amber-fg)', borderColor: 'var(--tone-amber-border)' },
  coral: { background: 'var(--tone-coral-bg)', color: 'var(--tone-coral-fg)', borderColor: 'var(--tone-coral-border)' },
  sky: { background: 'var(--tone-sky-bg)', color: 'var(--tone-sky-fg)', borderColor: 'var(--tone-sky-border)' },
  violet: { background: 'var(--tone-violet-bg)', color: 'var(--tone-violet-fg)', borderColor: 'var(--tone-violet-border)' },
  neutral: { background: 'var(--tone-neutral-bg)', color: 'var(--tone-neutral-fg)', borderColor: 'var(--tone-neutral-border)' },
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="badge" style={TONE_STYLE[tone]}>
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
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const focusAwal = window.setTimeout(() => dialogRef.current?.focus(), 30)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    const overflowLama = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusAwal)
      document.body.style.overflow = overflowLama
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!open) return null
  return (
    <div className="overlay flex items-end justify-center p-0 md:items-center md:p-6" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={cn('pop card-solid max-h-[92vh] w-full overflow-y-auto scroll-thin shadow-2xl outline-none', wide ? 'max-w-3xl' : 'max-w-lg')}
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
      <PackageOpen size={30} strokeWidth={1.4} className="mb-3 text-[var(--color-dim)]" />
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
        background: ok ? 'var(--tone-positive-bg)' : 'var(--tone-coral-bg)',
        borderColor: ok ? 'var(--tone-positive-border)' : 'var(--tone-coral-border)',
        color: ok ? 'var(--tone-positive-fg)' : 'var(--tone-coral-fg)',
      }}
    >
      {message}
    </div>
  )
}

export function Stat({ label, value, sub, tone = 'lime' }: { label: string; value: ReactNode; sub?: string; tone?: Tone }) {
  return (
    <div className="card card-nada p-5" style={{ '--nada': TONE_STYLE[tone].color } as CSSProperties}>
      <div className="text-[13px] font-medium text-[var(--color-mute)]">{label}</div>
      <div className="display tnum mt-3 text-2xl font-semibold md:text-3xl">{value}</div>
      {sub ? <div className="mt-1 text-xs text-[var(--color-mute)]">{sub}</div> : null}
    </div>
  )
}

/** Angka ringkas satu halaman dalam satu kartu. Warna hanya untuk yang perlu ditindak. */
export function Ringkas({ data, className }: { data: { label: string; nilai: ReactNode; awas?: boolean }[]; className?: string }) {
  return (
    <dl
      className={cn('card card-nada mb-5 grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:flex sm:flex-wrap sm:gap-x-10', className)}
      style={{ '--nada': 'var(--color-lime)' } as CSSProperties}
    >
      {data.map((d) => (
        <div key={d.label} className="min-w-0">
          <dt className="text-xs text-[var(--color-mute)]">{d.label}</dt>
          <dd className={cn('tnum mt-1 text-lg font-semibold', d.awas && 'text-[var(--color-amber)]')}>{d.nilai}</dd>
        </div>
      ))}
    </dl>
  )
}

function IkonKategori({ kategori, ...sisa }: PropIkon & { kategori: string }) {
  const k = kategori.toLowerCase()
  if (/bata|roster|paving/.test(k)) return <BrickWall {...sisa} />
  if (/cat|kuas|rol|pengencer|anti bocor|dempul/.test(k)) return <PaintRoller {...sisa} />
  if (/kabel|listrik|saklar|lampu|fitting|isolasi/.test(k)) return <Zap {...sisa} />
  if (/pipa|elbow|tee\b|soket|seal tape|keran|stop kran|selang|tandon|sanitasi|wastafel|bak cuci|saringan/.test(k)) {
    return <Droplets {...sisa} />
  }
  if (/genteng|atap|seng|baja ringan|reng baja/.test(k)) return <HomeRoof {...sisa} />
  if (/keramik/.test(k)) return <Grid2x2 {...sisa} />
  if (/kayu|triplek|papan|plafon|pintu/.test(k)) return <Plank {...sisa} />
  if (/kunci|engsel|gembok/.test(k)) return <LockKeyhole {...sisa} />
  if (/besi|wiremesh/.test(k)) return <Wrench {...sisa} />
  if (/paku|sekrup|fisher|cangkul|sekop|alat|ember|gerobak|terpal/.test(k)) return <Hammer {...sisa} />
  if (/semen|kompon|perekat|nat|lem|agregat|pasir|batu/.test(k)) return <Layers {...sisa} />
  return <Package {...sisa} />
}

export function ProductVisual({
  kategori,
  fotoPath,
  alt,
  size = 'md',
  className,
}: {
  kategori: string
  fotoPath?: string | null
  alt?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
}) {
  const [gagalPath, setGagalPath] = useState<string | null>(null)
  const url = publikFileUrl(fotoPath)
  const tampilFoto = Boolean(url && fotoPath && gagalPath !== fotoPath)
  const palette = ['var(--color-lime)', 'var(--color-sky)', 'var(--color-amber)', 'var(--color-violet)', 'var(--color-coral)']
  const index = [...kategori].reduce((t, c) => t + c.charCodeAt(0), 0) % palette.length
  const color = palette[index]
  const height = size === 'xs' ? 'size-10 rounded-xl' : size === 'sm' ? 'h-16 rounded-xl' : size === 'lg' ? 'h-64 rounded-2xl' : 'h-40 rounded-2xl'
  const iconSize = size === 'xs' ? 18 : size === 'sm' ? 24 : size === 'lg' ? 54 : 38

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden border border-[var(--color-line)]',
        height,
        tampilFoto && (size === 'xs' ? 'bg-white p-0.5' : 'bg-white p-1.5'),
        className,
      )}
      style={
        tampilFoto
          ? undefined
          : { background: `linear-gradient(150deg, color-mix(in srgb, ${color} 14%, var(--color-panel2)), var(--color-panel))` }
      }
    >
      {tampilFoto && url ? (
        <img
          src={url}
          alt={alt ?? kategori}
          className="h-full w-full object-contain"
          onError={() => setGagalPath(fotoPath ?? null)}
        />
      ) : (
        <IkonKategori kategori={kategori} size={iconSize} style={{ color }} aria-hidden="true" />
      )}
    </div>
  )
}
