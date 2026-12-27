import { Moon, Sun } from 'lucide-react'
import { cn } from './ui'
import { useTema } from '../lib/theme'

export function ThemeToggle({
  className,
  variant = 'outline',
}: {
  className?: string
  variant?: 'outline' | 'ghost'
}) {
  const { gelap, gantiTema } = useTema()
  const label = gelap ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'
  return (
    <button
      type="button"
      className={cn('btn btn-icon', variant === 'outline' ? 'btn-outline' : 'btn-ghost', className)}
      onClick={gantiTema}
      aria-label={label}
      title={label}
    >
      {gelap ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
    </button>
  )
}
