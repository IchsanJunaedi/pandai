import { useEffect, useState } from 'react'

export type Theme = 'dark' | 'light'

const KUNCI_TEMA = 'pandai.theme'
const EVENT_TEMA = 'pandai:theme'

export function bacaTema(): Theme {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function terapkanTema(tema: Theme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = tema
  document.documentElement.style.colorScheme = tema
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', tema === 'light' ? '#f5f7fb' : '#090a0c')
  try {
    window.localStorage.setItem(KUNCI_TEMA, tema)
  } catch {
    return
  }
}

export function useTema() {
  const [tema, setTema] = useState<Theme>(() => bacaTema())

  useEffect(() => {
    terapkanTema(tema)
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<Theme>).detail
      if (detail === 'dark' || detail === 'light') setTema(detail)
    }
    window.addEventListener(EVENT_TEMA, handler)
    return () => window.removeEventListener(EVENT_TEMA, handler)
  }, [tema])

  function gantiTema() {
    const berikut: Theme = tema === 'dark' ? 'light' : 'dark'
    terapkanTema(berikut)
    window.dispatchEvent(new CustomEvent<Theme>(EVENT_TEMA, { detail: berikut }))
  }

  return { tema, gelap: tema === 'dark', gantiTema }
}
