import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  Calculator,
  Clock3,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  Save,
  Store,
  Truck,
} from 'lucide-react'
import { Alert, Badge, PageHead, Stat, cn } from '../../components/ui'
import { api, pesanError } from '../../lib/api'
import { rupiah, tanggalJam } from '../../lib/format'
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
const BATAS_DASAR = 10_000_000
const BATAS_PER_KG = 100_000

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
    bantuan: 'Alamat lengkap toko yang dapat disebutkan ke pelanggan.',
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
  const [suntinganDasar, setSuntinganDasar] = useState<string | null>(null)
  const [suntinganPerKg, setSuntinganPerKg] = useState<string | null>(null)
  const [umpanOngkir, setUmpanOngkir] = useState<Pesan | null>(null)
  const { loading: menyimpanOngkir, jalankan: jalankanOngkir } = useActionLoading()

  const infoSumber = useAsyncData<InfoToko>(() => api.get<InfoToko>('/info-toko'), [])
  const [suntinganInfo, setSuntinganInfo] = useState<Partial<InfoTokoForm>>({})
  const [umpanInfo, setUmpanInfo] = useState<Pesan | null>(null)
  const { loading: menyimpanInfo, jalankan: jalankanInfo } = useActionLoading()

  const ongkir = ongkirSumber.data
  const info = infoSumber.data
  const dasar = suntinganDasar ?? (ongkir ? String(ongkir.dasar) : '')
  const perKg = suntinganPerKg ?? (ongkir ? String(ongkir.per_kg) : '')
  const formInfo: InfoTokoForm = { ...(info ? keFormInfo(info) : FORM_INFO_KOSONG), ...suntinganInfo }

  function ubahDasar(nilai: string) {
    setSuntinganDasar(nilai)
    setUmpanOngkir(null)
  }

  function ubahPerKg(nilai: string) {
    setSuntinganPerKg(nilai)
    setUmpanOngkir(null)
  }

  function ubahFieldInfo(kunci: InfoTokoKey, nilai: string) {
    setSuntinganInfo((sebelumnya) => ({ ...sebelumnya, [kunci]: nilai }))
    setUmpanInfo(null)
  }

  async function simpanOngkir(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const nilaiDasar = parseTarif(dasar, BATAS_DASAR)
    if (nilaiDasar === null) {
      setUmpanOngkir({ teks: 'Tarif dasar harus bilangan bulat 0 sampai 10.000.000.', ok: false })
      return
    }
    const nilaiPerKg = parseTarif(perKg, BATAS_PER_KG)
    if (nilaiPerKg === null) {
      setUmpanOngkir({ teks: 'Tarif per kg harus bilangan bulat 0 sampai 100.000.', ok: false })
      return
    }
    setUmpanOngkir(null)
    try {
      const hasil = await jalankanOngkir(() =>
        api.put<TarifOngkir>('/ongkir', { dasar: nilaiDasar, per_kg: nilaiPerKg }),
      )
      ongkirSumber.setData(hasil)
      setSuntinganDasar(null)
      setSuntinganPerKg(null)
      setUmpanOngkir({
        teks: 'Tarif ongkir berhasil disimpan. Tarif baru berlaku untuk draf pesanan berikutnya.',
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

  const infoTerisi = FIELDS_INFO.filter((field) => formInfo[field.key].trim() !== '').length

  return (
    <>
      <PageHead
        eyebrow="Pengaturan"
        title="Pengaturan toko"
        desc="Atur tarif ongkir dan informasi toko yang dipakai AI saat menjawab pertanyaan pelanggan."
      />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Pengaturan toko">
        {TAB.map((item) => {
          const aktif = tab === item.id
          const Icon = item.id === 'ongkir' ? Truck : Store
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
              <Icon size={15} aria-hidden="true" /> {item.label}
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
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm text-[var(--color-mute)]">
                  <Clock3 size={15} className="text-[var(--color-dim)]" aria-hidden="true" />
                  {ongkir.diubah_pada
                    ? `Terakhir diubah ${tanggalJam(ongkir.diubah_pada)}`
                    : 'Tarif bawaan toko, belum pernah diubah admin.'}
                </div>
                <Badge tone={ongkir.diubah_pada ? 'lime' : 'neutral'}>
                  {ongkir.diubah_pada ? 'Tarif aktif' : 'Belum diatur'}
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Stat
                  label="Tarif dasar"
                  value={rupiah(ongkir.dasar)}
                  tone="lime"
                  sub="Biaya tetap untuk setiap pengiriman"
                />
                <Stat
                  label="Tarif per kg"
                  value={rupiah(ongkir.per_kg)}
                  tone="sky"
                  sub="Ditambahkan untuk setiap kg total berat barang"
                />
              </div>

              <section className="card mt-5 p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(184,242,109,.2)] bg-[rgba(184,242,109,.1)] text-[var(--color-lime)]">
                    <Calculator size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="display text-xl font-semibold">Cara perhitungan ongkir</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-mute)]">
                      Ongkir dihitung dari tarif dasar ditambah tarif per kg dikalikan total berat seluruh barang.
                    </p>
                    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-4 py-3">
                      <div className="mono tnum text-sm whitespace-nowrap text-[var(--color-ink)]">
                        {rupiah(ongkir.dasar)} + {rupiah(ongkir.per_kg)} × total berat (kg)
                      </div>
                    </div>
                    <div className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[var(--color-dim)]">
                      <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        Tarif baru berlaku untuk draf pesanan berikutnya. Ringkasan yang sudah dikirim ke pelanggan tetap
                        memakai ongkir lama.
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="card mt-5 p-5">
                <div className="mb-4 flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel2)] text-[var(--color-sky)]">
                    <Truck size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="display text-xl font-semibold">Ubah tarif ongkir</h2>
                    <p className="mt-1 text-sm text-[var(--color-mute)]">
                      Isi dalam rupiah penuh dengan bilangan bulat minimal 0.
                    </p>
                  </div>
                </div>

                {umpanOngkir ? <Alert message={umpanOngkir.teks} ok={umpanOngkir.ok} /> : null}

                <form onSubmit={simpanOngkir} className="space-y-4" noValidate>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="label" htmlFor="ongkir-dasar">
                        Tarif dasar (Rp)
                      </label>
                      <input
                        id="ongkir-dasar"
                        className="input tnum"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={dasar}
                        onChange={(e) => ubahDasar(e.target.value)}
                        placeholder="0"
                        disabled={menyimpanOngkir}
                        aria-describedby="ongkir-dasar-bantuan"
                      />
                      <p id="ongkir-dasar-bantuan" className="mt-1.5 text-xs text-[var(--color-mute)]">
                        Biaya tetap per kiriman, maksimal 10.000.000.
                      </p>
                    </div>
                    <div className="min-w-0">
                      <label className="label" htmlFor="ongkir-per-kg">
                        Tarif per kg (Rp)
                      </label>
                      <input
                        id="ongkir-per-kg"
                        className="input tnum"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={perKg}
                        onChange={(e) => ubahPerKg(e.target.value)}
                        placeholder="0"
                        disabled={menyimpanOngkir}
                        aria-describedby="ongkir-per-kg-bantuan"
                      />
                      <p id="ongkir-per-kg-bantuan" className="mt-1.5 text-xs text-[var(--color-mute)]">
                        Biaya tambahan per kg berat barang, maksimal 100.000.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] pt-4">
                    <button type="submit" className="btn btn-primary" disabled={menyimpanOngkir}>
                      {menyimpanOngkir ? (
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Save size={16} aria-hidden="true" />
                      )}
                      {menyimpanOngkir ? 'Menyimpan…' : 'Simpan'}
                    </button>
                  </div>
                </form>
              </section>
            </>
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
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat
                label="Status info toko"
                value={info.diubah_pada ? 'Sudah diisi' : 'Belum pernah diisi'}
                tone={info.diubah_pada ? 'lime' : 'amber'}
                sub={
                  info.diubah_pada
                    ? `Terakhir diubah ${tanggalJam(info.diubah_pada)}`
                    : 'Isian masih kosong dan belum dipakai AI'
                }
              />
              <Stat
                label="Isian terisi"
                value={`${infoTerisi} / ${FIELDS_INFO.length}`}
                tone="sky"
                sub="Bagian yang sudah memiliki jawaban"
              />
              <Stat
                label="Batas per isian"
                value={`${BATAS_INFO} karakter`}
                tone="violet"
                sub="Penghitung diperbarui otomatis"
              />
            </div>

            <section className="card mt-5 p-5">
              <div className="flex flex-col gap-4 border-b border-[var(--color-line)] pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[rgba(124,200,255,.2)] bg-[rgba(124,200,255,.1)] text-[var(--color-sky)]">
                    <Store size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="display text-xl font-semibold">Info toko untuk pelanggan</h2>
                    <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--color-mute)]">
                      Isian ini dipakai AI untuk menjawab pertanyaan pelanggan. Kosongkan bagian yang belum diketahui agar
                      AI tidak menebak.
                    </p>
                  </div>
                </div>
                <Badge tone={info.diubah_pada ? 'lime' : 'amber'}>
                  {info.diubah_pada ? 'Sudah diisi' : 'Belum pernah diisi'}
                </Badge>
              </div>

              <div className="mt-5">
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

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)] pt-4">
                    <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--color-mute)]">
                      <MapPin size={14} className="mt-0.5 shrink-0 text-[var(--color-dim)]" aria-hidden="true" />
                      <span>Semua isian dikirim sekaligus. Kolom kosong disimpan sebagai belum diisi.</span>
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={menyimpanInfo}>
                      {menyimpanInfo ? (
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Save size={16} aria-hidden="true" />
                      )}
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
