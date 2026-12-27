import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ChangeEvent, ReactNode } from 'react'
import { MessageSquare, Phone, RefreshCw, Send, ImagePlus, X, ShieldCheck, UserRound } from 'lucide-react'
import { Alert, Empty, PageHead } from '../../components/ui'
import { api, apiRequest, apiUpload, pesanError } from '../../lib/api'
import { kompresGambar, nomorWa } from '../../lib/format'
import type { Sehat, UploadResult } from '../../lib/types'
import { useAsyncData } from '../../lib/hooks'

const KUNCI_NOMOR = 'pandai.simulasi.nomor'
const NOMOR_CONTOH = '6281234567890'

interface PesanTampil {
  key: string
  arah: 'masuk' | 'keluar'
  isi: string
  jenis: string
}

function tautanTeks(teks: string): ReactNode[] {
  const bagian = teks.split(/(https?:\/\/[^\s]+)/g)
  return bagian.flatMap((potong, i) => {
    if (/^https?:\/\//.test(potong)) {
      return [
        <a key={`u-${i}`} href={potong} target="_blank" rel="noreferrer" className="underline decoration-current/50 underline-offset-2">
          {potong}
        </a>,
      ]
    }
    const baris = potong.split('\n')
    return baris.flatMap((b, j) => (j === 0 ? [b] : [<br key={`b-${i}-${j}`} />, b]))
  })
}

export function ChatPage() {
  const [nomorTersimpan] = useState(() => {
    try {
      return window.localStorage.getItem(KUNCI_NOMOR) ?? ''
    } catch {
      return ''
    }
  })
  const [nomor, setNomor] = useState(nomorTersimpan)
  const [inputNomor, setInputNomor] = useState(nomorTersimpan)
  const [pesan, setPesan] = useState<PesanTampil[]>([])
  const [teks, setTeks] = useState('')
  const [foto, setFoto] = useState<File | null>(null)
  const [fotoError, setFotoError] = useState('')
  const [mengirim, setMengirim] = useState(false)
  const [galat, setGalat] = useState('')
  const [nonaktif, setNonaktif] = useState('')
  const [memuatAwal, setMemuatAwal] = useState(false)
  const ujung = useRef<HTMLDivElement>(null)
  const nomorValid = /^62\d{8,13}$/.test(nomor)

  const sehat = useAsyncData<Sehat>(() => apiRequest<Sehat>('/sehat', { auth: false, root: true }), [])
  const modeMati = sehat.data?.wa_mode && sehat.data.wa_mode !== 'simulasi'

  const muatPesan = useCallback(async (nomorAktif: string) => {
    setMemuatAwal(true)
    try {
      const daftar = await api.get<UploadResult[]>(
        `/simulasi/pesan?nomor=${encodeURIComponent(nomorAktif)}&setelah_id=0`,
      )
      setPesan(daftar.map((m) => ({ key: `s-${m.id}`, arah: 'keluar', isi: m.isi, jenis: m.jenis })))
    } catch (e) {
      setGalat(pesanError(e))
    } finally {
      setMemuatAwal(false)
    }
  }, [])

  useEffect(() => {
    if (nomorValid && !modeMati) void muatPesan(nomor)
  }, [nomor, nomorValid, modeMati, muatPesan])

  const jumlahPesan = pesan.length
  useEffect(() => {
    ujung.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [jumlahPesan])

  const terakhirId = useMemo(() => {
    const angka = pesan
      .filter((p) => p.key.startsWith('s-'))
      .map((p) => Number(p.key.slice(2)))
      .filter((n) => Number.isFinite(n))
    return angka.length > 0 ? Math.max(...angka) : 0
  }, [pesan])

  function mulai(e: FormEvent) {
    e.preventDefault()
    const rapi = nomorWa(inputNomor.trim())
    if (!/^62\d{8,13}$/.test(rapi)) {
      setGalat('Nomor harus diawali 62 dan 10–15 digit, contoh 6281234567890.')
      return
    }
    setGalat('')
    setNomor(rapi)
    setPesan([])
    setNonaktif('')
    try {
      window.localStorage.setItem(KUNCI_NOMOR, rapi)
    } catch {
      setNomor(rapi)
    }
  }

  function gantiNomor() {
    setNomor('')
    setInputNomor(nomor)
    setPesan([])
    setGalat('')
    try {
      window.localStorage.removeItem(KUNCI_NOMOR)
    } catch {
      setInputNomor(nomor)
    }
  }

  async function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/image\/(jpeg|png|webp)/.test(file.type)) {
      setFotoError('Gunakan foto JPG, PNG, atau WEBP.')
      return
    }
    setFotoError('')
    try {
      const siap = await kompresGambar(file, 1600)
      setFoto(siap)
    } catch {
      setFotoError('Foto tidak bisa dibaca. Coba file lain.')
    }
  }

  async function kirim(e: FormEvent) {
    e.preventDefault()
    const isi = teks.trim()
    if (!isi && !foto) {
      setGalat('Tulis pesan atau pilih foto dulu.')
      return
    }
    setMengirim(true)
    setGalat('')
    let balasan: UploadResult[] = []
    try {
      if (foto) {
        const form = new FormData()
        form.set('nomor', nomor)
        form.set('foto', foto)
        form.set('keterangan', isi)
        balasan = await apiUpload<UploadResult[]>('/simulasi/foto', form)
        setPesan((lama) => [
          ...lama,
          { key: `m-${Date.now()}`, arah: 'masuk', isi: isi || 'Mengirim foto', jenis: 'foto' },
        ])
        setFoto(null)
      } else {
        balasan = await api.post<UploadResult[]>('/simulasi/chat', { nomor, pesan: isi })
        setPesan((lama) => [...lama, { key: `m-${Date.now()}`, arah: 'masuk', isi, jenis: 'teks' }])
      }
      setTeks('')
      setPesan((lama) => [
        ...lama,
        ...balasan.map((m) => ({ key: `s-${m.id}`, arah: 'keluar' as const, isi: m.isi, jenis: m.jenis })),
      ])
    } catch (e) {
      if (e instanceof Error && 'status' in e && (e as { status?: number }).status === 404) {
        setNonaktif(
          'Endpoint simulasi dimatikan server. Pastikan WA_MODE=simulasi dan PUBLIC_BASE_URL tidak berisi alamat https.',
        )
      } else {
        setGalat(pesanError(e))
      }
    } finally {
      setMengirim(false)
    }
  }

  if (!nomorValid) {
    return (
      <div className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 dot-grid opacity-25" />
        <div className="relative mx-auto grid max-w-5xl gap-10 px-4 py-14 md:grid-cols-[1.05fr_.95fr] md:items-center md:px-6 md:py-20">
          <div>
            <div className="eyebrow mb-4 flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-[var(--color-lime)] pulse-dot" /> Simulasi WhatsApp · backend nyata
            </div>
            <h1 className="display text-4xl font-semibold leading-[1.08] tracking-tight md:text-5xl">
              Ceritakan kebutuhan materialmu.
              <br />
              <span className="text-[var(--color-lime)]">Mandor AI membalas dari data toko.</span>
            </h1>
            <p className="mt-5 max-w-lg leading-relaxed text-[var(--color-mute)]">
              Halaman ini memakai endpoint <code>/api/simulasi</code> saat backend berjalan dalam mode simulasi. Semua
              jawaban, draf, tagihan, dan perubahan status berasal dari agen dan database sungguhan, bukan data lokal.
            </p>
            <div className="mt-7 space-y-3 text-sm">
              {[
                [MessageSquare, 'Nomor WhatsApp menjadi identitas pelanggan di backend.'],
                [ShieldCheck, 'AI hanya menyiapkan; admin tetap menyetujui harga dan pembayaran.'],
                [Phone, 'Di mode fonnte, percakapan berjalan langsung lewat WhatsApp asli.'],
              ].map(([Ikon, isi]) => {
                const Icon = Ikon as typeof MessageSquare
                return (
                  <div key={String(isi)} className="flex items-center gap-3 text-[var(--color-mute)]">
                    <Icon size={17} className="shrink-0 text-[var(--color-lime)]" />
                    {String(isi)}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="card-solid p-6 md:p-8">
            <div className="mb-5 flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-2xl bg-[var(--color-lime)] text-[var(--color-accent-ink)]">
                <MessageSquare size={20} />
              </span>
              <div>
                <div className="font-semibold">Mulai percakapan</div>
                <div className="text-xs text-[var(--color-mute)]">Tanpa login · butuh backend mode simulasi</div>
              </div>
            </div>
            <Alert message={galat} ok={false} />
            {sehat.error ? <Alert message={`Server belum bisa dihubungi: ${sehat.error}`} ok={false} /> : null}
            {modeMati ? (
              <Alert
                message={`Server berjalan dalam mode WA ${sehat.data?.wa_mode}. Endpoint simulasi hanya aktif saat WA_MODE=simulasi dan tidak mengarah ke alamat https publik.`}
                ok={false}
              />
            ) : null}
            <form onSubmit={mulai} className="space-y-4">
              <div>
                <label className="label" htmlFor="nomor-wa">
                  Nomor WhatsApp pelanggan
                </label>
                <div className="relative">
                  <UserRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-dim)]" />
                  <input
                    id="nomor-wa"
                    className="input mono pl-10"
                    value={inputNomor}
                    onChange={(e) => setInputNomor(e.target.value)}
                    placeholder="6281234567890"
                    inputMode="numeric"
                    autoComplete="tel"
                  />
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-mute)]">
                  Gunakan nomor contoh <button type="button" className="text-[var(--color-lime)] underline" onClick={() => setInputNomor(NOMOR_CONTOH)}>{NOMOR_CONTOH}</button> atau nomor 62 lainnya. Nama pelanggan bisa diubah admin.
                </p>
              </div>
              <button type="submit" className="btn btn-primary w-full" disabled={modeMati || sehat.loading}>
                {sehat.loading ? 'Menghubungi server...' : 'Mulai chat simulasi'}
              </button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 md:px-6 md:py-10">
      <PageHead
        eyebrow="Simulasi WhatsApp"
        title="Mandor AI"
        desc="Percakapan diproses backend melalui endpoint simulasi. Balasan yang tampil adalah pesan keluar nyata dari database."
        action={
          <button type="button" className="btn btn-outline btn-sm" onClick={gantiNomor}>
            <RefreshCw size={14} /> Ganti nomor
          </button>
        }
      />

      <div className="card-solid flex min-h-[560px] flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-line)] px-4 py-3 md:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[var(--color-lime)] text-sm font-semibold text-[var(--color-accent-ink)]">
              WA
            </span>
            <div className="min-w-0">
              <div className="truncate font-semibold">Pelanggan</div>
              <div className="mono truncate text-xs text-[var(--color-mute)]">{nomor}</div>
            </div>
          </div>
          <span className="chip">Terhubung ke backend</span>
        </div>

        <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-4 py-5 md:px-5">
          {galat ? <Alert message={galat} ok={false} /> : null}
          {nonaktif ? <Alert message={nonaktif} ok={false} /> : null}
          {sehat.error ? <Alert message={`Server belum bisa dihubungi: ${sehat.error}`} ok={false} /> : null}
          {memuatAwal ? (
            <div className="text-center text-sm text-[var(--color-mute)]">Memuat riwayat pesan keluar...</div>
          ) : null}
          {!memuatAwal && pesan.length === 0 ? (
            <Empty
              title="Belum ada pesan"
              desc="Tulis kebutuhan material seperti: “Semen Portland 50 kg ada berapa merek?” atau “Mau bangun tembok bata merah 20 m2 budget 2 juta”."
            />
          ) : null}
          {pesan.map((m) => (
            <div key={m.key} className={m.arah === 'masuk' ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={`${m.arah === 'masuk' ? 'chat-bubble-out' : 'chat-bubble-in'} max-w-[88%] whitespace-pre-wrap break-words px-4 py-2.5 text-sm leading-relaxed`}
              >
                {tautanTeks(m.isi)}
                <div
                  className={`mt-1 text-[10px] ${m.arah === 'masuk' ? 'text-right text-[var(--color-mute)]' : 'text-[var(--color-dim)]'}`}
                >
                  {m.arah === 'masuk' ? 'Anda' : m.jenis.replace(/_/g, ' ')}
                </div>
              </div>
            </div>
          ))}
          <div ref={ujung} />
        </div>

        <div className="border-t border-[var(--color-line)] bg-[var(--color-panel)]/60 p-3 md:p-4">
          {foto ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2 text-xs">
              <span className="truncate">Foto siap dikirim: {foto.name}</span>
              <button type="button" className="btn btn-ghost btn-icon size-7" onClick={() => setFoto(null)} aria-label="Hapus foto">
                <X size={14} />
              </button>
            </div>
          ) : null}
          {fotoError ? <div className="mb-2 text-xs text-[var(--color-coral)]">{fotoError}</div> : null}
          <form onSubmit={(e) => void kirim(e)} className="flex items-end gap-2">
            <label htmlFor="sim-foto" className="btn btn-outline btn-icon shrink-0 cursor-pointer" title="Kirim foto">
              <ImagePlus size={17} />
              <span className="sr-only">Pilih foto</span>
            </label>
            <input
              id="sim-foto"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => void pilihFoto(e)}
              disabled={mengirim || Boolean(modeMati || nonaktif)}
            />
            <div className="min-w-0 flex-1">
              <label htmlFor="sim-teks" className="sr-only">
                Tulis pesan
              </label>
              <textarea
                id="sim-teks"
                className="input max-h-32 min-h-11 resize-none"
                rows={2}
                value={teks}
                onChange={(e) => setTeks(e.target.value)}
                placeholder="Tulis pesan untuk Mandor AI..."
                disabled={mengirim || Boolean(modeMati || nonaktif)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    if (teks.trim() || foto) e.currentTarget.form?.requestSubmit()
                  }
                }}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary size-11 shrink-0 p-0"
              disabled={mengirim || Boolean(modeMati || nonaktif)}
              aria-label="Kirim pesan"
            >
              <Send size={17} />
            </button>
          </form>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {['Semen Portland 50 kg ada apa saja?', 'Berapa harga pasir pasang?', 'Mau buat tembok bata merah 20 m2'].map((contoh) => (
              <button
                key={contoh}
                type="button"
                className="chip text-[11px]"
                onClick={() => setTeks(contoh)}
                disabled={mengirim || Boolean(modeMati || nonaktif)}
              >
                {contoh}
              </button>
            ))}
          </div>
          <div className="mt-2 text-[11px] text-[var(--color-dim)]">
            Pesan terakhir dari server: ID {terakhirId || '-'} · tidak ada data lokal yang dipakai sebagai jawaban AI.
          </div>
        </div>
      </div>
    </div>
  )
}
