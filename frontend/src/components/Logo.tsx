import { cn } from './ui'

/** Lambang PANDAI: huruf P dari empat lapis bata. */
export function Lambang({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn('shrink-0 text-[var(--color-bata)]', className)}
    >
      <path d="M3 1h10.4v4.7H3zM14.5 1H21v4.7h-6.5zM3 6.8h5.6v4.7H3zM15.4 6.8H21v4.7h-5.6zM3 12.6h7.6v4.7H3zM11.7 12.6H21v4.7h-9.3zM3 18.4h5.6v4.7H3z" />
    </svg>
  )
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Lambang size={26} />
      {compact ? null : (
        <span className="display text-[19px] font-bold text-[var(--color-ink)]">PANDAI</span>
      )}
    </span>
  )
}
