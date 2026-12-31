import { waLink } from '../lib/format'

/** Tombol WhatsApp melayang di kanan bawah. Tidak tampil kalau nomor toko belum diisi admin. */
export function TombolWa({ nomor }: { nomor: string | null | undefined }) {
  const bersih = nomor?.trim()
  if (!bersih) return null
  return (
    <a
      href={waLink(bersih, 'Halo, saya mau tanya barang di toko.')}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat via WhatsApp"
      className="tombol-wa no-print"
    >
      <span className="tombol-wa-denyut animate-ping" aria-hidden="true" />
      <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" className="relative size-8 lg:size-10">
        <path d="M187.58,144.84l-32-16a8,8,0,0,0-8,.5l-14.69,9.8a40.55,40.55,0,0,1-16-16l9.8-14.69a8,8,0,0,0,.5-8l-16-32A8,8,0,0,0,104,64a40,40,0,0,0-40,40,88.1,88.1,0,0,0,88,88,40,40,0,0,0,40-40A8,8,0,0,0,187.58,144.84ZM152,176a72.08,72.08,0,0,1-72-72A24,24,0,0,1,104,80l9.6,19.2L102.15,110.7a64.3,64.3,0,0,0,43.15,43.2l11.5-11.45L176,152A24,24,0,0,1,152,176ZM128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24Zm0,192a87.87,87.87,0,0,1-44.06-11.81,8,8,0,0,0-6.54-.67L40,216,52.47,178.6a8,8,0,0,0-.66-6.54A88,88,0,1,1,128,216Z" />
      </svg>
    </a>
  )
}
