import { METODE, PENGAMBILAN, qtyFmt, rupiah, tanggalAngka, tanggalJam, waTampil } from './format'
import type { Debt, MetodeBayar, OrderDetail, OrderItem, Pengambilan } from './types'

export interface InfoTokoNota {
  nama_toko: string
  alamat?: string | null
  jam_buka?: string | null
  info_rekening?: string | null
}

export interface DataNotaPdf {
  orderId: number
  createdAt: string
  selesaiPada?: string | null
  batasWaktu?: string | null
  metodeBayar: MetodeBayar
  pengambilan: Pengambilan
  sumber?: 'whatsapp' | 'kasir'
  statusOrder: string
  statusBayar?: string | null
  pelangganNama?: string | null
  pelangganWa?: string | null
  alamat?: string | null
  supirNama?: string | null
  refMutasi?: string | null
  items: OrderItem[]
  ongkir: number
  kodeUnik?: number | null
  total: number
  uangDiterima?: number | null
  kembalian?: number | null
  jatuhTempo?: string | null
  sudahDibayar?: number | null
  sisaBon?: number | null
  adminNama?: string | null
  toko: InfoTokoNota
}

const LOGO_PANDAI =
  '<svg width="32" height="32" viewBox="0 0 24 24" fill="#c9573a" aria-hidden="true">' +
  '<path d="M3 1h10.4v4.7H3zM14.5 1H21v4.7h-6.5zM3 6.8h5.6v4.7H3zM15.4 6.8H21v4.7h-5.6zM3 12.6h7.6v4.7H3zM11.7 12.6H21v4.7h-9.3zM3 18.4h5.6v4.7H3z"/>' +
  '</svg>'

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function nomorDokumen(id: number): string {
  return `#${String(id).padStart(4, '0')}`
}

function jenisDokumen(d: DataNotaPdf): { judul: string; statusTeks: string; statusKelas: string; labelTotal: string } {
  if (d.statusOrder === 'batal' && d.statusBayar !== 'refund') {
    return { judul: 'Pesanan Dibatalkan', statusTeks: 'Batal', statusKelas: '', labelTotal: 'Total Pesanan' }
  }
  if (d.metodeBayar === 'bon') {
    const lunas = d.sisaBon !== undefined && d.sisaBon !== null && d.sisaBon <= 0
    return {
      judul: lunas ? 'Nota Bon (Lunas)' : 'Nota Bon / Tagihan',
      statusTeks: lunas ? 'Lunas' : 'Bon · Belum Lunas',
      statusKelas: lunas ? 'val-lunas' : 'val-bon',
      labelTotal: lunas ? 'Total Dibayar' : 'Sisa Tagihan Bon',
    }
  }
  const lunas = d.statusBayar === 'lunas' || (d.sumber === 'kasir' && d.statusOrder === 'selesai')
  if (lunas) {
    return {
      judul: 'Nota Pembelian',
      statusTeks: 'Lunas',
      statusKelas: 'val-lunas',
      labelTotal: 'Total Dibayar',
    }
  }
  return {
    judul: 'Tagihan Pembayaran',
    statusTeks: d.statusBayar === 'refund' ? 'Refund' : 'Menunggu Pembayaran',
    statusKelas: '',
    labelTotal: 'Total Tagihan',
  }
}

function bangunHtmlA4(d: DataNotaPdf): string {
  const doc = jenisDokumen(d)
  const subtotalBarang = d.items.reduce((acc, i) => acc + Math.round(i.jumlah * i.harga_satuan), 0)
  const kodeUnik = d.kodeUnik ?? 0
  const grandTotal = d.metodeBayar === 'bon' && doc.statusTeks !== 'Batal' && d.sisaBon !== undefined && d.sisaBon !== null
    ? d.sisaBon
    : d.total + kodeUnik

  const metaToko = [d.toko.alamat, d.toko.jam_buka].filter(Boolean).join(' · ')
  const namaPelanggan =
    d.pelangganNama?.trim() ||
    (d.pelangganWa ? waTampil(d.pelangganWa) : d.sumber === 'kasir' ? 'Pembeli Kasir (Toko)' : 'Pelanggan')

  const barisDetail: [string, string, string?][] = [
    [doc.statusTeks === 'Lunas' ? 'Tanggal' : 'Tanggal Terbit', `${tanggalJam(d.selesaiPada || d.createdAt)} WIB`],
  ]
  if (d.jatuhTempo) {
    barisDetail.push(['Jatuh Tempo', tanggalAngka(d.jatuhTempo), 'val-bon'])
  } else if (d.batasWaktu && doc.statusTeks !== 'Lunas') {
    barisDetail.push(['Batas Pembayaran', `${tanggalJam(d.batasWaktu)} WIB`])
  }
  barisDetail.push(['Metode Bayar', d.metodeBayar === 'toko' ? 'Tunai (Bayar di toko)' : METODE[d.metodeBayar]])
  barisDetail.push([
    'Pengambilan',
    d.pengambilan === 'antar' && d.supirNama
      ? `Diantar (${d.supirNama})`
      : PENGAMBILAN[d.pengambilan],
  ])
  if (d.refMutasi) barisDetail.push(['Ref. Mutasi', d.refMutasi])
  barisDetail.push(['Status', doc.statusTeks, doc.statusKelas])

  const barisBarang = d.items
    .map(
      (item, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td>
          <div class="item-name">${esc(item.nama)}</div>
          <div class="item-brand">${esc(item.merek)}</div>
        </td>
        <td class="num">${esc(qtyFmt(item.jumlah))} ${esc(item.satuan)}</td>
        <td class="num">${esc(rupiah(item.harga_satuan))}</td>
        <td class="num"><strong>${esc(rupiah(Math.round(item.jumlah * item.harga_satuan)))}</strong></td>
      </tr>`,
    )
    .join('')

  const barisTotal: string[] = [
    `<div class="tot-row"><span>Subtotal barang</span><span>${esc(rupiah(subtotalBarang))}</span></div>`,
  ]
  if (d.pengambilan === 'antar' || d.ongkir > 0) {
    barisTotal.push(`<div class="tot-row"><span>Ongkos kirim</span><span>${esc(rupiah(d.ongkir))}</span></div>`)
  }
  if (kodeUnik > 0) {
    barisTotal.push(`<div class="tot-row"><span>Kode unik transfer</span><span>${esc(rupiah(kodeUnik))}</span></div>`)
  }
  if (d.metodeBayar === 'bon' && d.sudahDibayar !== undefined && d.sudahDibayar !== null) {
    barisTotal.push(`<div class="tot-row"><span>Sudah dibayar</span><span>${esc(rupiah(d.sudahDibayar))}</span></div>`)
  }

  const catatanKiri =
    doc.statusTeks === 'Batal'
      ? '<div class="note-section">Pesanan ini sudah dibatalkan dan tidak perlu dibayar.</div>'
      : d.metodeBayar === 'bon'
      ? `
        <div class="note-section">
          <div class="note-title">Informasi Pelunasan Bon</div>
          ${d.jatuhTempo ? `Pelunasan sebelum <b>${esc(tanggalAngka(d.jatuhTempo))}</b>.` : 'Lakukan pelunasan sesuai kesepakatan dengan toko.'}
          ${d.toko.info_rekening ? `<br/>Rekening: <b>${esc(d.toko.info_rekening)}</b>` : ''}
        </div>
        <div class="note-section">
          <div class="note-title">Catatan</div>
          Pembayaran dapat dilakukan bertahap (cicilan) maupun langsung lunas melalui admin toko.
        </div>`
      : doc.statusTeks === 'Lunas'
        ? `
          <div class="note-section">
            <div class="note-title">Catatan Toko</div>
            Mohon periksa kelengkapan dan kondisi barang saat diterima. Simpan nota ini sebagai bukti pembayaran resmi untuk keperluan retur atau penggantian barang apabila terjadi kesalahan pengiriman dari toko.
          </div>`
        : `
          <div class="note-section">
            <div class="note-title">Instruksi Pembayaran</div>
            Transfer sesuai nominal tepat hingga 3 digit terakhir.${d.toko.info_rekening ? `<br/><b>${esc(d.toko.info_rekening)}</b>` : ''}
          </div>
          <div class="note-section">
            <div class="note-title">Catatan</div>
            Dokumen ini adalah tagihan pembayaran. Nota lunas resmi diterbitkan setelah pembayaran diverifikasi oleh admin toko.
          </div>`

  const rincianTunai =
    d.uangDiterima !== undefined && d.uangDiterima !== null && d.metodeBayar === 'toko'
      ? `
        <div class="tot-row" style="margin-top:6px;"><span>Uang diterima</span><span>${esc(rupiah(d.uangDiterima))}</span></div>
        <div class="tot-row"><span>Kembalian</span><span>${esc(rupiah(d.kembalian ?? Math.max(0, d.uangDiterima - d.total)))}</span></div>`
      : ''

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${esc(doc.judul)} ${esc(nomorDokumen(d.orderId))} — ${esc(d.toko.nama_toko)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12.5px;
      line-height: 1.5;
      color: #111827;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 20px;
      padding-bottom: 14px; border-bottom: 2px solid #111827;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .store-name { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; margin: 0; color: #111827; }
    .store-meta { margin-top: 2px; font-size: 11.5px; color: #4b5563; line-height: 1.45; }
    .doc-box { text-align: right; flex-shrink: 0; }
    .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #6b7280; }
    .doc-no {
      font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace;
      font-size: 20px; font-weight: 700; letter-spacing: -0.03em; color: #111827; margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .info-grid {
      display: grid; grid-template-columns: 1.15fr 1fr; gap: 28px;
      padding: 16px 0; border-bottom: 1px solid #d1d5db;
    }
    .info-heading { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #6b7280; margin-bottom: 6px; }
    .info-primary { font-size: 13.5px; font-weight: 700; color: #111827; margin-bottom: 2px; }
    .info-line { font-size: 12px; color: #374151; margin: 2px 0; }
    .kv-row { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; margin: 3px 0; }
    .kv-label { color: #6b7280; }
    .kv-val { font-weight: 600; color: #111827; text-align: right; font-variant-numeric: tabular-nums; }
    .val-lunas { color: #166534; }
    .val-bon { color: #92400e; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    thead th {
      color: #374151; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
      padding: 9px 8px; text-align: left; border-top: 1.5px solid #111827; border-bottom: 1.5px solid #111827;
    }
    tbody td { padding: 10px 8px; font-size: 12.5px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
    tbody tr:last-child td { border-bottom: 1.5px solid #111827; }
    .num {
      font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace;
      font-size: 12px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap;
    }
    .center { text-align: center; }
    .item-name { font-weight: 600; color: #111827; }
    .item-brand { font-size: 11px; color: #6b7280; margin-top: 1px; }
    .bottom-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 28px; margin-top: 18px; align-items: start; }
    .note-section { font-size: 11.5px; color: #4b5563; line-height: 1.55; }
    .note-section + .note-section { margin-top: 12px; }
    .note-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #111827; margin-bottom: 3px; }
    .tot-row { display: flex; justify-content: space-between; font-size: 12.5px; padding: 4px 0; color: #374151; }
    .tot-row span:last-child { font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace; font-size: 12px; font-variant-numeric: tabular-nums; }
    .tot-divider { border-top: 1.5px solid #111827; margin: 8px 0; }
    .tot-grand { display: flex; justify-content: space-between; align-items: baseline; font-size: 15.5px; font-weight: 800; color: #111827; }
    .tot-grand span:last-child { font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .footer-block {
      margin-top: 28px; padding-top: 12px; border-top: 1px solid #d1d5db;
      display: flex; justify-content: space-between; align-items: baseline; gap: 16px;
      font-size: 11px; color: #6b7280;
    }
    .footer-right { text-align: right; color: #374151; font-weight: 600; white-space: nowrap; }
  </style>
</head>
<body>
  <header class="header">
    <div class="brand">
      ${LOGO_PANDAI}
      <div>
        <h1 class="store-name">${esc(d.toko.nama_toko)}</h1>
        ${metaToko ? `<div class="store-meta">${esc(metaToko)}</div>` : ''}
      </div>
    </div>
    <div class="doc-box">
      <div class="doc-title">${esc(doc.judul)}</div>
      <div class="doc-no">${esc(nomorDokumen(d.orderId))}</div>
    </div>
  </header>

  <div class="info-grid">
    <div>
      <div class="info-heading">Kepada Pelanggan</div>
      <div class="info-primary">${esc(namaPelanggan)}</div>
      ${d.pelangganWa ? `<div class="info-line">WhatsApp: ${esc(waTampil(d.pelangganWa))}</div>` : ''}
      ${d.alamat ? `<div class="info-line">Alamat: ${esc(d.alamat)}</div>` : ''}
    </div>
    <div>
      <div class="info-heading">Detail Transaksi</div>
      ${barisDetail
        .map(
          ([k, v, cls]) =>
            `<div class="kv-row"><span class="kv-label">${esc(k)}</span><span class="kv-val ${cls ?? ''}">${esc(v)}</span></div>`,
        )
        .join('')}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width: 34px;">No</th>
        <th>Nama Barang</th>
        <th class="num" style="width: 95px;">Qty</th>
        <th class="num" style="width: 110px;">Harga</th>
        <th class="num" style="width: 120px;">Subtotal</th>
      </tr>
    </thead>
    <tbody>
      ${barisBarang}
    </tbody>
  </table>

  <div class="bottom-grid">
    <div>${catatanKiri}</div>
    <div class="totals">
      ${barisTotal.join('')}
      <div class="tot-divider"></div>
      <div class="tot-grand">
        <span>${esc(doc.labelTotal)}</span>
        <span>${esc(rupiah(grandTotal))}</span>
      </div>
      ${rincianTunai}
    </div>
  </div>

  <div class="footer-block">
    <div>Nota digital resmi diterbitkan otomatis oleh PANDAI. Sah tanpa tanda tangan basah.</div>
    <div class="footer-right">${esc(d.adminNama ? `Admin: ${d.adminNama}` : d.toko.nama_toko)}</div>
  </div>
</body>
</html>`
}

function bangunHtmlThermal80(d: DataNotaPdf): string {
  const doc = jenisDokumen(d)
  const subtotalBarang = d.items.reduce((acc, i) => acc + Math.round(i.jumlah * i.harga_satuan), 0)
  const baris = d.items
    .map(
      (i) => `
      <div class="it">
        <div class="it-name">${esc(i.nama)} (${esc(i.merek)})</div>
        <div class="it-row">
          <span>${esc(qtyFmt(i.jumlah))} ${esc(i.satuan)} x ${esc(rupiah(i.harga_satuan))}</span>
          <span>${esc(rupiah(Math.round(i.jumlah * i.harga_satuan)))}</span>
        </div>
      </div>`,
    )
    .join('')

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Struk ${esc(nomorDokumen(d.orderId))}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; width: 72mm;
      font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace;
      font-size: 11px; line-height: 1.45; color: #000; background: #fff;
    }
    .c { text-align: center; }
    .b { font-weight: 700; }
    .hr { border-top: 1px dashed #000; margin: 7px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .it { margin: 5px 0; }
    .it-name { font-weight: 600; }
    .it-row { display: flex; justify-content: space-between; font-size: 10.5px; }
    .grand { font-size: 13px; font-weight: 800; }
  </style>
</head>
<body>
  <div class="c b" style="font-size:13px;">${esc(d.toko.nama_toko)}</div>
  ${d.toko.alamat ? `<div class="c" style="font-size:10px;">${esc(d.toko.alamat)}</div>` : ''}
  <div class="hr"></div>
  <div class="row"><span>No: ${esc(nomorDokumen(d.orderId))}</span><span>${esc(tanggalJam(d.selesaiPada || d.createdAt))}</span></div>
  <div class="row"><span>Bayar: ${esc(d.metodeBayar === 'toko' ? 'Tunai' : METODE[d.metodeBayar])}</span><span>${esc(doc.statusTeks)}</span></div>
  ${d.pelangganNama ? `<div>Pelanggan: ${esc(d.pelangganNama)}</div>` : ''}
  <div class="hr"></div>
  ${baris}
  <div class="hr"></div>
  <div class="row"><span>Subtotal</span><span>${esc(rupiah(subtotalBarang))}</span></div>
  ${d.ongkir > 0 ? `<div class="row"><span>Ongkir</span><span>${esc(rupiah(d.ongkir))}</span></div>` : ''}
  <div class="row grand" style="margin-top:4px;"><span>TOTAL</span><span>${esc(rupiah(d.total))}</span></div>
  ${d.uangDiterima ? `<div class="row"><span>Bayar</span><span>${esc(rupiah(d.uangDiterima))}</span></div>` : ''}
  ${d.kembalian !== undefined && d.kembalian !== null && d.metodeBayar === 'toko' ? `<div class="row"><span>Kembali</span><span>${esc(rupiah(d.kembalian))}</span></div>` : ''}
  <div class="hr"></div>
  <div class="c" style="font-size:10px;">Terima kasih telah berbelanja.<br/>PANDAI · Nota sah</div>
</body>
</html>`
}

function bukaCetak(html: string): boolean {
  const win = window.open('', '_blank', 'width=860,height=960')
  if (!win) return false
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
  window.setTimeout(() => {
    win.print()
  }, 250)
  return true
}

export function cetakNotaPdf(data: DataNotaPdf): boolean {
  return bukaCetak(bangunHtmlA4(data))
}

export function cetakStrukThermal(data: DataNotaPdf): boolean {
  return bukaCetak(bangunHtmlThermal80(data))
}

export function dataNotaDariOrder(
  detail: OrderDetail,
  toko: InfoTokoNota,
  opts?: { supirNama?: string | null; adminNama?: string | null; bon?: Debt | null },
): DataNotaPdf {
  const pay = detail.pembayaran
  const bonRow = opts?.bon ?? detail.utang
  return {
    orderId: detail.id,
    createdAt: detail.created_at,
    selesaiPada: detail.selesai_pada,
    batasWaktu: detail.batas_waktu,
    metodeBayar: detail.metode_bayar,
    pengambilan: detail.pengambilan,
    sumber: detail.sumber,
    statusOrder: detail.status,
    statusBayar: pay?.status ?? null,
    pelangganNama: detail.customer?.nama ?? null,
    pelangganWa: detail.customer?.nomor_wa ?? null,
    alamat: detail.alamat,
    supirNama: opts?.supirNama ?? null,
    refMutasi: pay?.ref_mutasi ?? null,
    items: detail.items,
    ongkir: detail.ongkir,
    kodeUnik: detail.kode_unik,
    total: detail.total,
    jatuhTempo: bonRow?.jatuh_tempo ?? null,
    sudahDibayar: bonRow ? bonRow.jumlah - bonRow.sisa : null,
    sisaBon: bonRow ? bonRow.sisa : null,
    adminNama: opts?.adminNama ?? null,
    toko,
  }
}
