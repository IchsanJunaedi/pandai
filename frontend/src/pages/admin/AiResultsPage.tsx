import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, RefreshCw } from '../../components/ikon'
import { Alert, Empty, PageHead, Ringkas, cn } from '../../components/ui'
import { api } from '../../lib/api'
import { angka, lamaWaktu, rupiah } from '../../lib/format'
import { useAsyncData } from '../../lib/hooks'
import type { KinerjaAI } from '../../lib/types'

const RENTANG = [7, 30]

function Baris({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-[var(--color-mute)]">{label}</dt>
      <dd className="tnum shrink-0 font-medium">{children}</dd>
    </div>
  )
}

function Isi({ data }: { data: KinerjaAI }) {
  const { admin, pesanan } = data
  const [buka, tutup] = data.jam_kerja
  return (
    <>
      <Ringkas
        data={[
          { label: 'Percakapan', nilai: angka(data.percakapan) },
          { label: 'Dijawab AI sendiri', nilai: angka(data.dijawab_sendiri) },
          { label: 'Ditanyakan ke admin', nilai: angka(data.ditanyakan) },
          { label: `Pesan di luar jam ${buka}-${tutup}`, nilai: angka(data.pesan_luar_jam) },
          { label: 'Penjualan lewat AI', nilai: rupiah(pesanan.nilai_selesai) },
        ]}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="display text-xl font-semibold">Waktu menjawab</h2>
          <dl className="mt-3 divide-y divide-[var(--color-line)] text-sm">
            <Baris label="AI">{data.detik_ai === null ? '-' : lamaWaktu(data.detik_ai)}</Baris>
            <Baris label="Admin">{admin.detik === null ? '-' : lamaWaktu(admin.detik)}</Baris>
            <Baris label="Pertanyaan yang belum dijawab admin">
              {admin.pertanyaan > admin.dibalas ? (
                <Link to="/admin/notifikasi" className="text-[var(--color-amber)] underline underline-offset-4">
                  {angka(admin.pertanyaan - admin.dibalas)}
                </Link>
              ) : (
                '0'
              )}
            </Baris>
          </dl>
        </section>
        <section className="card p-5">
          <h2 className="display text-xl font-semibold">Pesanan dari AI</h2>
          <dl className="mt-3 divide-y divide-[var(--color-line)] text-sm">
            <Baris label="Disetujui admin tanpa diubah">{angka(pesanan.langsung)}</Baris>
            <Baris label="Diubah admin">{angka(pesanan.diubah)}</Baris>
            <Baris label="Ditolak admin">{angka(pesanan.ditolak)}</Baris>
            <Baris label="Belum diputuskan atau batal">{angka(pesanan.belum)}</Baris>
            <Baris label="Jumlah pesanan">{angka(pesanan.masuk)}</Baris>
          </dl>
        </section>
      </div>
    </>
  )
}

export default function AiResultsPage() {
  const [hari, setHari] = useState(7)
  const sumber = useAsyncData<KinerjaAI>(() => api.get<KinerjaAI>(`/kinerja-ai?hari=${hari}`), [hari])
  const data = sumber.data

  return (
    <>
      <PageHead
        title="Hasil kerja AI"
        action={
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih rentang hari">
            {RENTANG.map((n) => (
              <button
                key={n}
                type="button"
                className={cn('chip', hari === n && 'chip-on')}
                onClick={() => setHari(n)}
                aria-pressed={hari === n}
              >
                {n} hari terakhir
              </button>
            ))}
          </div>
        }
      />
      {sumber.error ? (
        <div className="card p-5">
          <Alert message={sumber.error} ok={false} />
          <button type="button" className="btn btn-outline" onClick={sumber.reload}>
            <RefreshCw size={15} aria-hidden="true" /> Coba lagi
          </button>
        </div>
      ) : !data ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-sm text-[var(--color-mute)]">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Memuat hasil kerja AI…
        </div>
      ) : data.percakapan === 0 && data.pesanan.masuk === 0 ? (
        <Empty title={`Belum ada chat dalam ${data.hari} hari terakhir`} />
      ) : (
        <Isi data={data} />
      )}
    </>
  )
}
