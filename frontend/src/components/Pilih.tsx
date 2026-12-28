import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Plus, Search } from './ikon'
import { cn } from './ui'

interface Opsi {
  value: string
  label: string
  disabled: boolean
  baru?: boolean
}

/** Daftar panjang diberi kotak cari. */
const BATAS_CARI = 12
const JARAK = 6

function teks(node: ReactNode): string {
  return Children.toArray(node)
    .map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : ''))
    .join('')
}

function bacaOpsi(node: ReactNode): Opsi[] {
  return Children.toArray(node).flatMap((x): Opsi[] => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(x)) return []
    if (x.type === Fragment) return bacaOpsi(x.props.children)
    const label = teks(x.props.children)
    return [{ value: String(x.props.value ?? label), label, disabled: Boolean(x.props.disabled) }]
  })
}

/** Pengganti <select>. Isinya tetap ditulis dengan <option>, dan onChange tetap memberi e.target.value. */
export function Pilih({
  id,
  value,
  onChange,
  children,
  className,
  disabled = false,
  required = false,
  tambah,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: string | number
  onChange: (e: { target: { value: string } }) => void
  children: ReactNode
  className?: string
  disabled?: boolean
  required?: boolean
  /** Nama isian, misalnya "kategori". Kalau diisi, pengguna boleh menambah pilihan yang belum ada. */
  tambah?: string
  'aria-label'?: string
}) {
  const idDaftar = useId()
  const tombol = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [buka, setBuka] = useState(false)
  const [cari, setCari] = useState('')
  const [sorot, setSorot] = useState(0)
  const [posisi, setPosisi] = useState<{ left: number; width: number; top?: number; bottom?: number; tinggi: number }>()

  const opsi = useMemo(() => bacaOpsi(children), [children])
  const terpilih = opsi.find((o) => o.value === String(value))
  const pakaiCari = tambah !== undefined || opsi.length > BATAS_CARI
  const kunci = cari.trim().toLowerCase()
  const cocok = kunci ? opsi.filter((o) => o.label.toLowerCase().includes(kunci)) : opsi
  const bisaTambah = tambah !== undefined && kunci !== '' && !opsi.some((o) => o.label.toLowerCase() === kunci)
  const tampil: Opsi[] = bisaTambah
    ? [...cocok, { value: cari.trim(), label: `Tambah "${cari.trim()}"`, disabled: false, baru: true }]
    : cocok

  function bukaDaftar() {
    if (disabled) return
    setCari('')
    setSorot(Math.max(0, opsi.findIndex((o) => o.value === String(value))))
    setBuka(true)
  }

  function tutup(fokus = true) {
    setBuka(false)
    if (fokus) tombol.current?.focus()
  }

  function pilih(o: Opsi | undefined) {
    if (!o || o.disabled) return
    if (o.value !== String(value)) onChange({ target: { value: o.value } })
    tutup()
  }

  useLayoutEffect(() => {
    if (!buka || !tombol.current) return
    const r = tombol.current.getBoundingClientRect()
    const bawah = window.innerHeight - r.bottom - JARAK - 12
    const atas = r.top - JARAK - 12
    const keAtas = bawah < 220 && atas > bawah
    const width = Math.min(Math.max(r.width, 200), window.innerWidth - 24)
    setPosisi({
      left: Math.max(12, Math.min(r.left, window.innerWidth - width - 12)),
      width,
      ...(keAtas ? { bottom: window.innerHeight - r.top + JARAK } : { top: r.bottom + JARAK }),
      tinggi: Math.min(320, Math.max(keAtas ? atas : bawah, 120)),
    })
  }, [buka])

  useEffect(() => {
    if (!buka) return
    const diLuar = (e: Event) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !tombol.current?.contains(t)) setBuka(false)
    }
    const tutupSaja = () => setBuka(false)
    document.addEventListener('mousedown', diLuar, true)
    window.addEventListener('scroll', diLuar, true)
    window.addEventListener('resize', tutupSaja)
    return () => {
      document.removeEventListener('mousedown', diLuar, true)
      window.removeEventListener('scroll', diLuar, true)
      window.removeEventListener('resize', tutupSaja)
    }
  }, [buka])

  useEffect(() => {
    if (buka) panel.current?.querySelector('[data-sorot="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [buka, sorot, posisi, cari])

  function geser(arah: 1 | -1, dari = sorot) {
    for (let i = dari + arah; i >= 0 && i < tampil.length; i += arah) {
      if (!tampil[i].disabled) return setSorot(i)
    }
  }

  function tekan(e: KeyboardEvent) {
    if (!buka) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        bukaDaftar()
      }
      return
    }
    if (e.key === 'Tab') return setBuka(false)
    if (e.key === 'Escape') {
      e.nativeEvent.stopImmediatePropagation() // jangan ikut menutup modal di belakangnya
      e.preventDefault()
      return tutup()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      return geser(e.key === 'ArrowDown' ? 1 : -1)
    }
    if (e.key === 'Enter' || (e.key === ' ' && !pakaiCari)) {
      e.preventDefault()
      return pilih(tampil[sorot])
    }
    if (!pakaiCari && e.key.length === 1) {
      const i = tampil.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(e.key.toLowerCase()))
      if (i >= 0) setSorot(i)
    }
  }

  return (
    <div className={cn('relative w-full', className)}>
      <button
        ref={tombol}
        id={id}
        type="button"
        role="combobox"
        className={cn('input pilih', buka && 'pilih-buka')}
        aria-haspopup="listbox"
        aria-expanded={buka}
        aria-controls={buka ? idDaftar : undefined}
        aria-activedescendant={buka && !pakaiCari ? `${idDaftar}-${sorot}` : undefined}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (buka ? tutup() : bukaDaftar())}
        onKeyDown={tekan}
      >
        <span className="min-w-0 flex-1 truncate text-left">{terpilih?.label ||
            (tambah !== undefined && (value || <span className="text-[var(--color-dim)]">Pilih atau tambah {tambah}</span>))}
        </span>
        <ChevronDown size={16} className="pilih-panah" />
      </button>
      {required ? (
        <input
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0"
          tabIndex={-1}
          aria-hidden="true"
          required
          disabled={disabled}
          value={String(value)}
          onChange={() => undefined}
        />
      ) : null}
      {buka && posisi
        ? createPortal(
            <div
              ref={panel}
              className="pilih-daftar"
              style={{ left: posisi.left, width: posisi.width, top: posisi.top, bottom: posisi.bottom, maxHeight: posisi.tinggi }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={pakaiCari ? tekan : undefined}
            >
              {pakaiCari ? (
                <div className="pilih-cari">
                  <Search size={15} />
                  <input
                    autoFocus
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={idDaftar}
                    aria-activedescendant={`${idDaftar}-${sorot}`}
                    aria-label="Cari pilihan"
                    placeholder={tambah === undefined ? 'Cari' : `Cari atau ketik ${tambah} baru`}
                    maxLength={500}
                    value={cari}
                    onChange={(e) => {
                      setCari(e.target.value)
                      setSorot(0)
                    }}
                  />
                </div>
              ) : null}
              <div id={idDaftar} role="listbox" className="scroll-thin min-h-0 flex-1 overflow-y-auto p-1.5">
                {tampil.map((o, i) => (
                  <div
                    key={o.baru ? 'opsi-baru' : o.value}
                    id={`${idDaftar}-${i}`}
                    role="option"
                    aria-selected={o.value === String(value)}
                    aria-disabled={o.disabled || undefined}
                    data-sorot={i === sorot}
                    className="pilih-opsi"
                    onMouseMove={() => (i === sorot || o.disabled ? undefined : setSorot(i))}
                    onClick={() => pilih(o)}
                  >
                    {o.baru ? <Plus size={15} /> : null}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.value === String(value) ? <Check size={15} /> : null}
                  </div>
                ))}
                {tampil.length === 0 ? (
                  <div className="px-3 py-4 text-center text-sm text-[var(--color-mute)]">Tidak ada yang cocok</div>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
