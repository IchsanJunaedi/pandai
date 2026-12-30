import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import {
  ArrowUpRight,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  Store,
  Trash2,
} from '../../components/ikon'
import { Alert, PageHead, cn } from '../../components/ui'
import { api, apiRequest, apiUpload, pesanError, publikFileUrl } from '../../lib/api'
import { kompresGambar } from '../../lib/format'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import type { Etalase, EtalaseForm, InfoToko, InfoTokoForm, InfoTokoKey, Sehat, TarifOngkir } from '../../lib/types'

type Tab = 'ongkir' | 'info' | 'etalase'

interface Pesan {
  teks: string
  ok: boolean
}

interface FieldInfo {
  key: InfoTokoKey
  label: string
  bantuan: string
  placeholder: string
  panjang: boolean
  penuh?: boolean
}

const TAB: { id: Tab; label: string }[] = [
  { id: 'ongkir', label: 'Ongkir' },
  { id: 'info', label: 'Info toko' },
  { id: 'etalase', label: 'Etalase & peta' },
]

const BATAS_INFO = 300
const BATAS_PENAWARAN = 200
const BATAS_TARIF = 10_000_000

const FORM_INFO_KOSONG: InfoTokoForm = {
  alamat: '',
  jam_buka: '',
  jadwal_antar: '',
  wilayah_antar: '',
  beli_eceran: '',
  retur: '',
  uang_muka: '',
  harga_grosir: '',
  pesan_barang: '',
  isi_angkutan: '',
}

const FIELDS_INFO: FieldInfo[] = [
  {
    key: 'alamat',
    label: 'Alamat toko',
    bantuan: 'Tampil di halaman depan dan disebutkan ke pelanggan. Contoh: Jl. Raya No. 10, Desa Sibanteng, Kecamatan Leuwisadeng.',
    placeholder: 'Tulis alamat lengkap toko',
    panjang: true,
    penuh: true,
  },
  {
    key: 'jam_buka',
    label: 'Hari dan jam buka',
    bantuan: 'Contoh: Senin-Sabtu 07.00-16.00, Minggu tutup.',
    placeholder: 'Contoh: Senin-Sabtu 07.00-16.00',
    panjang: false,
  },
  {
    key: 'jadwal_antar',
    label: 'Jadwal pengantaran',
    bantuan: 'Kapan pesanan dikirim, misalnya batas jam pesan agar diantar hari itu.',
    placeholder: 'Contoh: pesan sebelum jam 10 diantar hari itu',
    panjang: false,
  },
  {
    key: 'wilayah_antar',
    label: 'Wilayah pengantaran',
    bantuan: 'Daftar daerah yang bisa diantar oleh toko.',
    placeholder: 'Tulis wilayah yang dilayani',
    panjang: true,
  },
  {
    key: 'beli_eceran',
    label: 'Pembelian eceran',
    bantuan: 'Apakah pelanggan boleh membeli jumlah kecil, misalnya paku seperempat kilo.',
    placeholder: 'Contoh: paku boleh seperempat kilo',
    panjang: false,
  },
  {
    key: 'retur',
    label: 'Pengembalian sisa barang',
    bantuan: 'Aturan mengembalikan sisa barang yang tidak terpakai.',
    placeholder: 'Tulis aturan retur barang',
    panjang: true,
  },
  {
    key: 'uang_muka',
    label: 'Uang muka (DP)',
    bantuan: 'Boleh DP atau tidak, beserta syaratnya.',
    placeholder: 'Tulis ketentuan uang muka',
    panjang: true,
  },
  {
    key: 'harga_grosir',
    label: 'Harga grosir',
    bantuan: 'Ketentuan harga khusus untuk pembelian jumlah besar.',
    placeholder: 'Tulis ketentuan harga grosir',
    panjang: true,
  },
  {
    key: 'pesan_barang',
    label: 'Pemesanan barang di luar toko',
    bantuan: 'Apakah toko bisa memesankan barang yang tidak tersedia, dan berapa lama.',
    placeholder: 'Tulis ketentuan pemesanan barang',
    panjang: true,
  },
  {
    key: 'isi_angkutan',
    label: 'Isi angkutan',
    bantuan: 'Contoh: satu pikap pasir sekitar 1 m3. Sebutkan isi satu pikap atau truk.',
    placeholder: 'Contoh: satu pikap pasir sekitar 1 m3',
    panjang: true,
  },
]

function keFormInfo(data: InfoToko): InfoTokoForm {
  return {
    alamat: data.alamat ?? '',
    jam_buka: data.jam_buka ?? '',
    jadwal_antar: data.jadwal_antar ?? '',
    wilayah_antar: data.wilayah_antar ?? '',
    beli_eceran: data.beli_eceran ?? '',
    retur: data.retur ?? '',
    uang_muka: data.uang_muka ?? '',
    harga_grosir: data.harga_grosir ?? '',
    pesan_barang: data.pesan_barang ?? '',
    isi_angkutan: data.isi_angkutan ?? '',
  }
}

function parseTarif(teks: string, maks: number): number | null {
  const bersih = teks.trim()
  if (!/^\d+$/.test(bersih)) return null
  const nilai = Number(bersih)
  if (!Number.isSafeInteger(nilai) || nilai > maks) return null
  return nilai
}

function parseKoordinat(teks: string, min: number, max: number): number | null {
  const bersih = teks.trim().replace(',', '.')
  if (!bersih) return null
  const nilai = Number(bersih)
  if (!Number.isFinite(nilai) || nilai < min || nilai > max) return Number.NaN
  return nilai
}

export default function StoreSettingsPage() {
  const [tab, setTab] = useState<Tab>('ongkir')

  const ongkirSumber = useAsyncData<TarifOngkir>(() => api.get<TarifOngkir>('/ongkir'), [])
  const [suntinganTarif, setSuntinganTarif] = useState<string | null>(null)
  const [umpanOngkir, setUmpanOngkir] = useState<Pesan | null>(null)
  const { loading: menyimpanOngkir, jalankan: jalankanOngkir } = useActionLoading()

  const infoSumber = useAsyncData<InfoToko>(() => api.get<InfoToko>('/info-toko'), [])
  const [suntinganInfo, setSuntinganInfo] = useState<Partial<InfoTokoForm>>({})
  const [umpanInfo, setUmpanInfo] = useState<Pesan | null>(null)
  const { loading: menyimpanInfo, jalankan: jalankanInfo } = useActionLoading()

  const etalaseSumber = useAsyncData<Etalase>(() => api.get<Etalase>('/etalase'), [])
  const sehatSumber = useAsyncData<Sehat>(() => apiRequest<Sehat>('/sehat', { auth: false, root: true }), [])
  const [suntinganEtalase, setSuntinganEtalase] = useState<Partial<EtalaseForm>>({})
  const [umpanFotoToko, setUmpanFotoToko] = useState<Pesan | null>(null)
  const [umpanEtalase, setUmpanEtalase] = useState<Pesan | null>(null)
  const [gagalFotoToko, setGagalFotoToko] = useState<string | null>(null)
  const { loading: menyimpanEtalase, jalankan: jalankanEtalase } = useActionLoading()
  const { loading: prosesFotoToko, jalankan: jalankanFotoToko } = useActionLoading()

  const ongkir = ongkirSumber.data
  const info = infoSumber.data
  const etalase = etalaseSumber.data
  const tarif = suntinganTarif ?? (ongkir ? String(ongkir.dasar) : '')
  const formInfo: InfoTokoForm = { ...(info ? keFormInfo(info) : FORM_INFO_KOSONG), ...suntinganInfo }
  const formEtalase: EtalaseForm = {
    penawaran: suntinganEtalase.penawaran ?? etalase?.penawaran ?? '',
    nomor_wa_toko: suntinganEtalase.nomor_wa_toko ?? etalase?.nomor_wa_toko ?? '',
    lintang:
      suntinganEtalase.lintang ??
      (etalase?.lintang !== null && etalase?.lintang !== undefined ? String(etalase.lintang) : ''),
    bujur:
      suntinganEtalase.bujur ??
      (etalase?.bujur !== null && etalase?.bujur !== undefined ? String(etalase.bujur) : ''),
  }

  function ubahTarif(nilai: string) {
    setSuntinganTarif(nilai)
    setUmpanOngkir(null)
  }

  function ubahFieldInfo(kunci: InfoTokoKey, nilai: string) {
    setSuntinganInfo((sebelumnya) => ({ ...sebelumnya, [kunci]: nilai }))
    setUmpanInfo(null)
  }

  function ubahFieldEtalase(kunci: keyof EtalaseForm, nilai: string) {
    setSuntinganEtalase((sebelumnya) => ({ ...sebelumnya, [kunci]: nilai }))
    setUmpanEtalase(null)
  }

  async function simpanOngkir(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const nilai = parseTarif(tarif, BATAS_TARIF)
    if (nilai === null) {
      setUmpanOngkir({ teks: 'Isi tarif dengan angka 0 sampai 10.000.000.', ok: false })
      return
    }
    setUmpanOngkir(null)
    try {
      const hasil = await jalankanOngkir(() =>
        // Tarif rata: biaya per kg selalu 0.
        api.put<TarifOngkir>('/ongkir', { dasar: nilai, per_kg: 0 }),
      )
      ongkirSumber.setData(hasil)
      setSuntinganTarif(null)
      setUmpanOngkir({
        teks: 'Tersimpan. Angka ini muncul sebagai isian awal saat menyetujui pesanan.',
        ok: true,
      })
    } catch (galat) {
      setUmpanOngkir({ teks: pesanError(galat), ok: false })
    }
  }

  async function simpanInfo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const terlaluPanjang = FIELDS_INFO.find((field) => formInfo[field.key].length > BATAS_INFO)
    if (terlaluPanjang) {
      setUmpanInfo({ teks: `${terlaluPanjang.label} maksimal ${BATAS_INFO} karakter.`, ok: false })
      return
    }
    setUmpanInfo(null)
    try {
      const hasil = await jalankanInfo(() => api.put<InfoToko>('/info-toko', formInfo))
      infoSumber.setData(hasil)
      setSuntinganInfo({})
      setUmpanInfo({
        teks: 'Info toko berhasil disimpan. Balasan AI berikutnya langsung memakai isian terbaru.',
        ok: true,
      })
    } catch (galat) {
      setUmpanInfo({ teks: pesanError(galat), ok: false })
    }
  }

  async function unggahFotoToko(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/image\/(jpeg|png|webp)/.test(file.type)) {
      setUmpanFotoToko({ teks: 'Gunakan foto JPG, PNG, atau WEBP.', ok: false })
      return
    }
    setUmpanFotoToko(null)
    try {
      const siap = await kompresGambar(file, 1600)
      if (siap.size > 5 * 1024 * 1024) {
        setUmpanFotoToko({ teks: 'Ukuran foto setelah kompresi masih lebih dari 5 MB.', ok: false })
        return
      }
      const fd = new FormData()
      fd.set('foto', siap)
      const hasil = await jalankanFotoToko(() => apiUpload<Etalase>('/etalase/foto', fd))
      etalaseSumber.setData(hasil)
      setGagalFotoToko(null)
      setUmpanFotoToko({ teks: 'Foto toko berhasil diunggah dan langsung tampil di beranda.', ok: true })
    } catch (galat) {
      setUmpanFotoToko({ teks: pesanError(galat), ok: false })
    }
  }

  async function hapusFotoToko() {
    if (!etalase?.foto_toko || prosesFotoToko) return
    setUmpanFotoToko(null)
    try {
      const hasil = await jalankanFotoToko(() => api.delete<Etalase>('/etalase/foto'))
      etalaseSumber.setData(hasil)
      setGagalFotoToko(null)
      setUmpanFotoToko({ teks: 'Foto toko dihapus.', ok: true })
    } catch (galat) {
      setUmpanFotoToko({ teks: pesanError(galat), ok: false })
    }
  }

  async function simpanEtalase(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const penawaran = formEtalase.penawaran.trim()
    if (penawaran.length > BATAS_PENAWARAN) {
      setUmpanEtalase({ teks: `Kalimat penawaran maksimal ${BATAS_PENAWARAN} karakter.`, ok: false })
      return
    }

    let nomorWa: string | null = formEtalase.nomor_wa_toko.trim()
    if (nomorWa) {
      nomorWa = nomorWa.replace(/[+\s\-()]/g, '')
      if (nomorWa.startsWith('0')) nomorWa = `62${nomorWa.slice(1)}`
      if (!/^\d{8,15}$/.test(nomorWa)) {
        setUmpanEtalase({ teks: 'Nomor WhatsApp harus berisi 8–15 digit angka, contoh 6281234567890.', ok: false })
        return
      }
    } else {
      nomorWa = null
    }

    const lat = parseKoordinat(formEtalase.lintang, -90, 90)
    const lng = parseKoordinat(formEtalase.bujur, -180, 180)
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      setUmpanEtalase({ teks: 'Lintang harus antara -90 s.d. 90 dan bujur antara -180 s.d. 180.', ok: false })
      return
    }
    if ((lat === null) !== (lng === null)) {
      setUmpanEtalase({ teks: 'Lintang dan bujur harus diisi keduanya atau dikosongkan keduanya.', ok: false })
      return
    }

    setUmpanEtalase(null)
    try {
      const hasil = await jalankanEtalase(() =>
        api.put<Etalase>('/etalase', {
          penawaran: penawaran || null,
          nomor_wa_toko: nomorWa,
          lintang: lat,
          bujur: lng,
        }),
      )
      etalaseSumber.setData(hasil)
      setSuntinganEtalase({})
      setUmpanEtalase({ teks: 'Pengaturan etalase & peta berhasil disimpan.', ok: true })
    } catch (galat) {
      setUmpanEtalase({ teks: pesanError(galat), ok: false })
    }
  }

  function isiKoordinatBawaan() {
    if (!etalase?.koordinat_bawaan) return
    setSuntinganEtalase((prev) => ({
      ...prev,
      lintang: String(etalase.koordinat_bawaan?.lintang ?? ''),
      bujur: String(etalase.koordinat_bawaan?.bujur ?? ''),
    }))
    setUmpanEtalase(null)
  }

  const fotoTokoUrl = publikFileUrl(etalase?.foto_toko)
  const tampilFotoToko = Boolean(fotoTokoUrl && etalase?.foto_toko && gagalFotoToko !== etalase.foto_toko)
  const latPreview = parseKoordinat(formEtalase.lintang, -90, 90)
  const lngPreview = parseKoordinat(formEtalase.bujur, -180, 180)
  const koordinatValid =
    latPreview !== null && lngPreview !== null && !Number.isNaN(latPreview) && !Number.isNaN(lngPreview)
  const mapsPreviewUrl = koordinatValid
    ? `https://www.google.com/maps/search/?api=1&query=${latPreview},${lngPreview}`
    : etalase?.koordinat_bawaan
      ? `https://www.google.com/maps/search/?api=1&query=${etalase.koordinat_bawaan.lintang},${etalase.koordinat_bawaan.bujur}`
      : ''

  return (
    <>
      <PageHead title="Pengaturan toko" />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Pengaturan toko">
        {TAB.map((item) => {
          const aktif = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`tab-${item.id}`}
              aria-selected={aktif}
              aria-controls={`panel-${item.id}`}
              className={cn('btn', aktif ? 'btn-primary' : 'btn-outline')}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          )
        })}
      </div>

      <div key={tab} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="rise">
        {tab === 'ongkir' ? (
          ongkirSumber.loading && !ongkir ? (
            <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Memuat tarif ongkir…
            </div>
          ) : ongkirSumber.error && !ongkir ? (
            <div className="card p-5">
              <Alert message={ongkirSumber.error} ok={false} />
              <button type="button" className="btn btn-outline" onClick={ongkirSumber.reload}>
                <RefreshCw size={15} aria-hidden="true" /> Coba lagi
              </button>
            </div>
          ) : ongkir ? (
            <section className="card max-w-md p-5">
              {umpanOngkir ? <Alert message={umpanOngkir.teks} ok={umpanOngkir.ok} /> : null}
              <form onSubmit={simpanOngkir} noValidate>
                <label className="label" htmlFor="ongkir-tarif">
                  Ongkir awal untuk daerah baru (Rp)
                </label>
                <div className="flex gap-2">
                  <input
                    id="ongkir-tarif"
                    className="input tnum"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={tarif}
                    onChange={(e) => ubahTarif(e.target.value)}
                    disabled={menyimpanOngkir}
                  />
                  <button type="submit" className="btn btn-primary" disabled={menyimpanOngkir}>
                    {menyimpanOngkir ? 'Menyimpan…' : 'Simpan'}
                  </button>
                </div>
              </form>
            </section>
          ) : null
        ) : tab === 'info' ? (
          infoSumber.loading && !info ? (
            <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Memuat info toko…
            </div>
          ) : infoSumber.error && !info ? (
            <div className="card p-5">
              <Alert message={infoSumber.error} ok={false} />
              <button type="button" className="btn btn-outline" onClick={infoSumber.reload}>
                <RefreshCw size={15} aria-hidden="true" /> Coba lagi
              </button>
            </div>
          ) : info ? (
            <section className="card p-5">
              <p className="mb-5 text-sm text-[var(--color-mute)]">
                AI menjawab pelanggan memakai isian ini. Kosongkan yang belum pasti supaya AI tidak menebak.
              </p>

              <div>
                {umpanInfo ? <Alert message={umpanInfo.teks} ok={umpanInfo.ok} /> : null}

                <form onSubmit={simpanInfo} className="space-y-5" noValidate>
                  <div className="grid gap-4 lg:grid-cols-2">
                    {FIELDS_INFO.map((field) => {
                      const nilai = formInfo[field.key]
                      const id = `info-toko-${field.key}`
                      const bantuanId = `${id}-bantuan`
                      const hitungId = `${id}-hitung`
                      const melebihi = nilai.length > BATAS_INFO
                      return (
                        <div key={field.key} className={cn('min-w-0', field.penuh && 'lg:col-span-2')}>
                          <label className="label" htmlFor={id}>
                            {field.label}
                          </label>
                          {field.panjang ? (
                            <textarea
                              id={id}
                              className="input min-h-24 resize-y leading-relaxed"
                              value={nilai}
                              onChange={(e) => ubahFieldInfo(field.key, e.target.value)}
                              placeholder={field.placeholder}
                              maxLength={BATAS_INFO}
                              disabled={menyimpanInfo}
                              aria-describedby={`${bantuanId} ${hitungId}`}
                            />
                          ) : (
                            <input
                              id={id}
                              className="input"
                              value={nilai}
                              onChange={(e) => ubahFieldInfo(field.key, e.target.value)}
                              placeholder={field.placeholder}
                              maxLength={BATAS_INFO}
                              disabled={menyimpanInfo}
                              aria-describedby={`${bantuanId} ${hitungId}`}
                            />
                          )}
                          {field.key === 'alamat' && suntinganInfo.alamat === undefined ? (
                            info.lokasi_terbaca ? (
                              <p className="mt-1.5 text-xs text-[var(--color-positive)]">
                                Jarak kirim dihitung dari {info.lokasi_terbaca}.
                              </p>
                            ) : (
                              <p className="mt-1.5 text-xs text-[var(--color-amber)]">
                                {info.alamat
                                  ? 'Desa atau kecamatannya belum terbaca. Tulis lengkap seperti contoh, supaya jarak kirimnya tepat.'
                                  : 'Belum diisi. Untuk sementara jarak kirim dihitung dari pusat Kecamatan Leuwisadeng.'}
                              </p>
                            )
                          ) : null}
                          <div className="mt-1.5 flex items-start justify-between gap-3">
                            <p id={bantuanId} className="text-xs leading-relaxed text-[var(--color-mute)]">
                              {field.bantuan}
                            </p>
                            <span
                              id={hitungId}
                              className={cn(
                                'tnum shrink-0 text-[11px]',
                                melebihi ? 'text-[var(--color-coral)]' : 'text-[var(--color-dim)]',
                              )}
                            >
                              {nilai.length}/{BATAS_INFO}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="flex justify-end border-t border-[var(--color-line)] pt-4">
                    <button type="submit" className="btn btn-primary" disabled={menyimpanInfo}>
                      {menyimpanInfo ? 'Menyimpan…' : 'Simpan'}
                    </button>
                  </div>
                </form>
              </div>
            </section>
          ) : null
        ) : etalaseSumber.loading && !etalase ? (
          <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Memuat pengaturan etalase…
          </div>
        ) : etalaseSumber.error && !etalase ? (
          <div className="card p-5">
            <Alert message={etalaseSumber.error} ok={false} />
            <button type="button" className="btn btn-outline" onClick={etalaseSumber.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : etalase ? (
          <div className="space-y-5">
            {sehatSumber.data && sehatSumber.data.wa_mode !== 'fonnte' ? (
              <Alert
                ok={false}
                message={`Mode WhatsApp server saat ini masih "${sehatSumber.data.wa_mode}" (simulasi). Chat yang masuk dari tombol WhatsApp ke nomor toko tidak akan dibalas otomatis oleh bot sebelum server memakai WA_MODE=fonnte.`}
              />
            ) : null}

            <section className="card p-5">
              <div className="mb-4">
                <h2 className="display text-lg">Foto toko</h2>
                <p className="mt-1 text-xs text-[var(--color-mute)]">
                  Ditampilkan di bagian utama (Hero) halaman depan. Format JPG, PNG, atau WEBP maksimal 5 MB.
                </p>
              </div>

              {umpanFotoToko ? <Alert message={umpanFotoToko.teks} ok={umpanFotoToko.ok} /> : null}

              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div className="w-full max-w-xs shrink-0 overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)]">
                  {tampilFotoToko && fotoTokoUrl ? (
                    <img
                      src={fotoTokoUrl}
                      alt="Foto toko"
                      className="aspect-[4/3] w-full object-cover"
                      onError={() => setGagalFotoToko(etalase.foto_toko)}
                    />
                  ) : (
                    <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-xs text-[var(--color-mute)]">
                      <Store size={28} className="text-[var(--color-dim)]" aria-hidden="true" />
                      Belum ada foto toko
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="etalase-foto-input"
                    className={cn(
                      'btn btn-outline btn-sm cursor-pointer',
                      prosesFotoToko && 'pointer-events-none opacity-50',
                    )}
                  >
                    {prosesFotoToko ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus size={14} aria-hidden="true" />
                    )}
                    {prosesFotoToko ? 'Mengunggah…' : etalase.foto_toko ? 'Ganti foto toko' : 'Unggah foto toko'}
                  </label>
                  <input
                    id="etalase-foto-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => void unggahFotoToko(e)}
                    disabled={prosesFotoToko}
                  />
                  {etalase.foto_toko ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void hapusFotoToko()}
                      disabled={prosesFotoToko}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      Hapus foto
                    </button>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="card p-5">
              {umpanEtalase ? <Alert message={umpanEtalase.teks} ok={umpanEtalase.ok} /> : null}
              <form onSubmit={simpanEtalase} className="space-y-5" noValidate>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="min-w-0 lg:col-span-2">
                    <label className="label" htmlFor="etalase-penawaran">
                      Satu kalimat penawaran (Hero)
                    </label>
                    <input
                      id="etalase-penawaran"
                      className="input"
                      value={formEtalase.penawaran}
                      onChange={(e) => ubahFieldEtalase('penawaran', e.target.value)}
                      placeholder="Contoh: Material bangunan lengkap dan siap antar cepat ke lokasi Anda."
                      maxLength={BATAS_PENAWARAN}
                      disabled={menyimpanEtalase}
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-[var(--color-mute)]">
                      <span>Muncul tepat di bawah nama toko pada bagian atas halaman depan.</span>
                      <span
                        className={cn(
                          'tnum shrink-0 text-[11px]',
                          formEtalase.penawaran.length > BATAS_PENAWARAN
                            ? 'text-[var(--color-coral)]'
                            : 'text-[var(--color-dim)]',
                        )}
                      >
                        {formEtalase.penawaran.length}/{BATAS_PENAWARAN}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="label" htmlFor="etalase-wa">
                      Nomor WhatsApp bot toko
                    </label>
                    <input
                      id="etalase-wa"
                      className="input mono"
                      value={formEtalase.nomor_wa_toko}
                      onChange={(e) => ubahFieldEtalase('nomor_wa_toko', e.target.value)}
                      placeholder="6281234567890"
                      inputMode="tel"
                      disabled={menyimpanEtalase}
                    />
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-mute)]">
                      Gunakan nomor perangkat WhatsApp bot (Fonnte), bukan nomor pribadi `ADMIN_WA`. Awalan 0 otomatis
                      diubah menjadi 62.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="label" htmlFor="etalase-lintang">
                        Lintang peta (Latitude)
                      </label>
                      <input
                        id="etalase-lintang"
                        className="input tnum"
                        value={formEtalase.lintang}
                        onChange={(e) => ubahFieldEtalase('lintang', e.target.value)}
                        placeholder={etalase.koordinat_bawaan ? String(etalase.koordinat_bawaan.lintang) : '-6.5546'}
                        inputMode="decimal"
                        disabled={menyimpanEtalase}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="label" htmlFor="etalase-bujur">
                        Bujur peta (Longitude)
                      </label>
                      <input
                        id="etalase-bujur"
                        className="input tnum"
                        value={formEtalase.bujur}
                        onChange={(e) => ubahFieldEtalase('bujur', e.target.value)}
                        placeholder={etalase.koordinat_bawaan ? String(etalase.koordinat_bawaan.bujur) : '106.6016'}
                        inputMode="decimal"
                        disabled={menyimpanEtalase}
                      />
                    </div>
                    <div className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-mute)]">
                      {etalase.koordinat_bawaan ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={isiKoordinatBawaan}
                          disabled={menyimpanEtalase}
                        >
                          <MapPin size={13} aria-hidden="true" />
                          Isi koordinat bawaan ({etalase.koordinat_bawaan.lintang}, {etalase.koordinat_bawaan.bujur})
                        </button>
                      ) : null}
                      {mapsPreviewUrl ? (
                        <a
                          href={mapsPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-ghost btn-sm"
                        >
                          Pratinjau di Google Maps
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-[var(--color-line)] pt-4">
                  <button type="submit" className="btn btn-primary" disabled={menyimpanEtalase}>
                    {menyimpanEtalase ? 'Menyimpan…' : 'Simpan'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        ) : null}
      </div>
    </>
  )
}
