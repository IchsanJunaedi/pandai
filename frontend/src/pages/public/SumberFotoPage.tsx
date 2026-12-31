import { useEffect } from 'react'
import sumber from '../../lib/sumberFoto.json'

/** Daftar pembuat foto barang bawaan. Lisensi Creative Commons mewajibkan namanya dicantumkan. */
export function SumberFotoPage() {
  useEffect(() => {
    const lama = document.title
    document.title = 'Sumber foto'
    window.scrollTo(0, 0)
    return () => {
      document.title = lama
      window.scrollTo(0, 0)
    }
  }, [])

  return (
    <section className="mx-auto max-w-3xl px-4 pb-10 pt-32 md:px-6">
      <h1 className="display text-3xl sm:text-4xl">Sumber foto</h1>
      <p className="mt-4 max-w-[60ch] leading-relaxed text-[var(--color-mute)]">
        Foto barang di katalog adalah ilustrasi dari Wikimedia Commons. Merek dan bentuk barang di toko bisa berbeda.
        Foto dipotong dan diperkecil, sebagian latarnya disesuaikan.
      </p>
      <ul className="mt-8 divide-y divide-[var(--color-line)]">
        {sumber.map((s) => (
          <li key={s.foto} className="grid gap-x-6 gap-y-0.5 py-3 text-sm sm:grid-cols-[12rem_1fr]">
            <span className="font-semibold text-[var(--color-ink)]">{s.barang}</span>
            <span className="min-w-0 break-words text-[var(--color-mute)]">
              <a className="underline underline-offset-4" href={s.halaman} target="_blank" rel="noopener noreferrer">
                {s.judul}
              </a>
              , {s.pembuat},{' '}
              {s.urlLisensi ? (
                <a className="underline underline-offset-4" href={s.urlLisensi} target="_blank" rel="noopener noreferrer">
                  {s.lisensi}
                </a>
              ) : (
                s.lisensi
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
