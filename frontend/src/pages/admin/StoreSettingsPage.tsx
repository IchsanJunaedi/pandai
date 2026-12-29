import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  Loader2,
  RefreshCw,
} from '../../components/ikon'
import { Alert, PageHead, cn } from '../../components/ui'
import { api, pesanError } from '../../lib/api'
import { useActionLoading, useAsyncData } from '../../lib/hooks'
import type { InfoToko, InfoTokoForm, InfoTokoKey, TarifOngkir } from '../../lib/types'

type Tab = 'ongkir' | 'info'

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
]

const BATAS_INFO = 300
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
    bantuan: 'Contoh: Jl. Raya No. 10, Desa Sibanteng, Kecamatan Leuwisadeng.',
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

  const ongkir = ongkirSumber.data
  const info = infoSumber.data
  const tarif = suntinganTarif ?? (ongkir ? String(ongkir.dasar) : '')
  const formInfo: InfoTokoForm = { ...(info ? keFormInfo(info) : FORM_INFO_KOSONG), ...suntinganInfo }

  function ubahTarif(nilai: string) {
    setSuntinganTarif(nilai)
    setUmpanOngkir(null)
  }

  function ubahFieldInfo(kunci: InfoTokoKey, nilai: string) {
    setSuntinganInfo((sebelumnya) => ({ ...sebelumnya, [kunci]: nilai }))
    setUmpanInfo(null)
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


  return (
    <>
      <PageHead
        title="Pengaturan toko"
      />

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
        ) : infoSumber.loading && !info ? (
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
          <>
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
          </>
        ) : null}
      </div>
    </>
  )
}
