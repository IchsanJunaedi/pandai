"""Membuat "docs/PANDAI Dokumen Proyek.pdf" dari dokumen.md, data.py, dan diagram/*.mmd. Hanya membaca kode dan database.

Dari folder utama, dengan database menyala:
  pip install markdown pypdf            (di luar requirements.txt, karena aplikasi tidak memakainya)
  npm install mermaid                   (ambil dist/mermaid.min.js)
  .venv/bin/python docs/src/buat.py LOKASI/mermaid.min.js

Butuh Google Chrome; lokasinya bisa diganti lewat variabel CHROME. Daftar isi butuh dua kali cetak.
"""
import html
import importlib.metadata
import os
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

import markdown
from pypdf import PdfReader

SINI = Path(__file__).resolve().parent
AKAR = SINI.parent.parent
sys.path[:0] = [str(AKAR), str(SINI)]
from data import ADA, BAGIAN, BELUM, FR, KAMUS, LUAR, UJI  # noqa: E402

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
HASIL = SINI.parent / "PANDAI Dokumen Proyek.pdf"
STATUS = {"{ada}": ADA, "{uji}": UJI, "{belum}": BELUM}
ASING = """agentic backend chat dashboard database email endpoint framework hash image library link login online password prompt
query refund restock server software stack token tool tools update upload username vector website worker webhook browser
output input file folder order use case tech business requirements specification stakeholder"""
LAIN = ["use case", "tech stack", "stok opname"]


def h(x) -> str:
    return html.escape(str(x))


def st(x: str) -> str:
    return f'<span class="st s{[ADA, UJI, BELUM].index(x)}">{x}</span>'


def tabel(kepala: list[str], baris: list[list[str]], kelas="") -> str:
    return (f'<table class="{kelas}"><thead><tr>' + "".join(f"<th>{x}</th>" for x in kepala) + "</tr></thead><tbody>" +
            "".join("<tr>" + "".join(f"<td>{x}</td>" for x in b) + "</tr>" for b in baris) + "</tbody></table>")


def kode(x: str) -> str:
    return f"<code>{h(x)}</code>"


def tabel_fr() -> str:
    hasil = ""
    for peran in dict.fromkeys(f[1] for f in FR):
        hasil += f'<h3>{peran}</h3>' + tabel(["No.", "Kebutuhan", "Kriteria diterima", "Status"], [
            [f[0], h(f[2]), h(f[3]), st(f[4])] for f in FR if f[1] == peran], "fr")
    return hasil


def keterkaitan() -> str:
    tes = "\n".join(p.read_text() for p in (AKAR / "tests").glob("test_*.py"))
    for f in FR:
        for b in filter(None, f[5].split(", ")):
            assert (AKAR / b).is_file(), f"{f[0]}: berkas {b} tidak ada"
        for t in filter(None, f[6].split(", ")):
            assert re.search(rf"^def {t}\(", tes, re.M), f"{f[0]}: tes {t} tidak ada"
        assert (f[4] == BELUM) == (not f[5] and not f[6]), f[0]
    return tabel(["No.", "Kode", "Tes", "Status"], [[f[0], "<br>".join(map(kode, f[5].split(", "))) if f[5] else "-",
                 "<br>".join(map(kode, f[6].split(", "))) if f[6] else "-", st(f[4])] for f in FR], "kait")


def kamus() -> str:
    from app.db import transaksi
    with transaksi() as conn:
        kolom = conn.execute(
            "SELECT c.relname AS tabel, a.attname AS kolom, format_type(a.atttypid, a.atttypmod) AS tipe, a.attnotnull AS wajib, "
            "(SELECT string_agg(k.confrelid::regclass::text, ', ') FROM pg_constraint k WHERE k.conrelid=c.oid "
            " AND k.contype='f' AND k.conkey=ARRAY[a.attnum]) AS rujuk FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid "
            "WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped "
            "ORDER BY c.relname, a.attnum").fetchall()
    ada = {}
    for k in kolom:
        if k["kolom"] not in ("id", "created_at"):
            ada.setdefault(k["tabel"], []).append(k)
    assert ada.keys() == {t for t, _, _ in KAMUS}, ada.keys() ^ {t for t, _, _ in KAMUS}
    hasil = ""
    for nama, guna, isi in KAMUS:
        assert {k["kolom"] for k in ada[nama]} == isi.keys(), (nama, {k["kolom"] for k in ada[nama]} ^ isi.keys())
        hasil += f'<div class="tk"><h3><code>{nama}</code></h3><p class="rapat">{h(guna)}</p></div>' + tabel(
            ["Kolom", "Tipe", "Wajib", "Keterangan"], [
                [kode(k["kolom"]), kode(k["tipe"].replace("timestamp with time zone", "timestamptz")), "ya" if k["wajib"] else "tidak",
                 h(isi[k["kolom"]]) + (f" Merujuk ke {kode(k['rujuk'])}." if k["rujuk"] else "")] for k in ada[nama]], "kamus")
    return hasil


def api() -> str:
    from app.main import app
    o = app.openapi()
    asli = {(m.upper(), p) for p, x in o["paths"].items() for m in x}
    tulis = [(m, p) for _, x in BAGIAN for m, p, _ in x]
    assert len(tulis) == len(set(tulis)) and set(tulis) == asli, asli ^ set(tulis)

    def isian(d) -> str:
        n = []
        for v in d.get("requestBody", {}).get("content", {}).values():
            acuan = next(x["$ref"] for x in (v["schema"], *v["schema"].get("anyOf", [])) if "$ref" in x)  # anyOf = isian opsional
            s = o["components"]["schemas"][acuan.split("/")[-1]]
            n += [k + ("*" if k in s.get("required", []) else "") for k in s["properties"]]
        q = [x["name"] + ("*" if x.get("required") else "") for x in d.get("parameters", [])
             if x["in"] == "query" and x["name"] not in ("halaman", "per_halaman")]
        return ("<br>Isian: " + ", ".join(map(kode, n)) if n else "") + ("<br>Saringan: " + ", ".join(map(kode, q)) if q else "")

    def akses(d, p) -> str:
        if not d.get("security"):
            return "Tanpa login"
        return "Supir" if p.startswith("/api/supir/tugas") else \
            "Admin, supir" if p in ("/api/auth/logout", "/api/auth/me", "/api/files/{path}") else "Admin"
    K = ["Metode", "Alamat", "Kegunaan dan data", "Akses"]
    hasil = ""
    for judul, x in BAGIAN:
        hasil += f"<h2>{h(judul.split('. ', 1)[1])}</h2>" + tabel(K, [
            [m, kode(p), h(g) + isian(o["paths"][p][m.lower()]), akses(o["paths"][p][m.lower()], p)] for m, p, g in x], "api")
    return hasil + "<h2>Alamat untuk layanan luar</h2>" + tabel(K, [
        [m, kode(p), h(g), "Rahasia di alamat" if "fonnte" in p else "Token di alamat"] for m, p, g in LUAR], "api")


KEGUNAAN = {"fastapi": "REST API", "uvicorn": "Server", "pydantic": "Pemeriksaan data dan isian alat AI", "pydantic-settings": "Membaca pengaturan",
            "psycopg": "Koneksi PostgreSQL", "pgvector": "Tipe vektor", "apscheduler": "Pekerjaan terjadwal", "openai": "Klien API model bahasa",
            "fastembed": "Menjalankan model E5", "httpx": "Memanggil Fonnte", "argon2-cffi": "Hash password", "python-multipart": "Unggah berkas",
            "pillow": "Memeriksa foto", "tzdata": "Zona waktu", "pytest": "Tes"}


def library() -> str:
    nama = [re.split(r"[\[=]", b)[0].strip() for b in (AKAR / "requirements.txt").read_text().splitlines() if b.strip()]
    assert set(nama) == KEGUNAAN.keys()
    baris = []
    for n in nama:
        m = importlib.metadata.metadata(n)
        baris.append([n, m["Version"], h(m.get("License-Expression") or m.get("License")), KEGUNAAN[n]])
    return tabel(["Library", "Versi", "Lisensi", "Kegunaan"], baris)


TES = {1: "Fondasi: migrasi, data awal, dan batasan database", 2: "Aturan bisnis: stok, status, pembayaran, dan pengiriman", 3: "REST API dan hak akses",
       4: "Pencarian pengetahuan", 5: "Agen AI dan penjaganya", 6: "WhatsApp dan Fonnte", 7: "Pekerjaan terjadwal dan rekap",
       8: "Pembatalan dan penggantian barang", 9: "Tautan bukti bayar", 10: "Rencana kerja AI", 11: "Ringkasan, riwayat chat, dan tarif ongkir",
       12: "Keamanan dan kasus tepi hasil audit", 13: "Log aktivitas admin", 14: "Perkiraan jam tiba",
       15: "Perbaikan logika bisnis", 16: "Ongkir per pesanan", 17: "Hasil kerja AI dan saran restok", 18: "Mutu jawaban AI",
       19: "Barang dicari, barang sisa, dan laporannya", 20: "Kasir: tunai, transfer, DP, dan diantar", 21: "Pesanan yang tidak jadi dan alasannya",
       22: "Chat owner: mencatat barang masuk dan bertanya soal toko",
       23: "Halaman depan: foto barang, foto toko, dan katalog"}


def hitung_tes() -> dict[int, int]:
    r = subprocess.run([sys.executable, "-m", "pytest", "--collect-only", "-q", "-p", "no:cacheprovider"], cwd=AKAR, capture_output=True, text=True)
    n = Counter(int(m[1]) for m in re.finditer(r"^tests/test_(\d+)_\w+\.py::", r.stdout, re.M))
    assert n.keys() == TES.keys(), r.stdout[-500:] + r.stderr[-500:]
    return n


def isi_dokumen() -> str:
    tes = hitung_tes()
    n = Counter(f[4] for f in FR)
    ganti = {"jumlah-fr": len(FR), "jumlah-status": ", ".join(f"{n[s]} {st(s)}" for s in (ADA, UJI, BELUM)),
             "tabel-fr": tabel_fr(), "jumlah-tabel": len(KAMUS), "kamus": kamus(), "api": api(), "library": library(),
             "jumlah-api": sum(len(x) for _, x in BAGIAN), "jumlah-tes": sum(tes.values()), "keterkaitan": keterkaitan(),
             "tabel-tes": tabel(["Berkas", "Yang diuji", "Lolos"], [[kode(next((AKAR / "tests").glob(f"test_{i}_*.py")).name), TES[i],
                                f"{tes[i]}\u00a0dari\u00a0{tes[i]}"] for i in sorted(TES)])}
    teks = (SINI / "dokumen.md").read_text()
    for a, b in STATUS.items():
        teks = teks.replace(a, st(b))
    teks = re.sub(r"\| (\d+) dari (\d+)", "| \\1\u00a0dari\u00a0\\2", teks)
    dipakai = set()

    def isi(m):
        nama, _, judul = m[1].partition("|")
        if not judul:
            return str(ganti[nama])
        dipakai.add(nama)
        return (f'\n<figure><pre class="mermaid" id="d-{nama}">{h((SINI / "diagram" / f"{nama}.mmd").read_text())}</pre>'
                f"<figcaption>{judul}</figcaption></figure>\n")
    teks = re.sub(r"\[\[([^\]]+)\]\]", isi, teks)
    assert dipakai == {p.stem for p in (SINI / "diagram").glob("*.mmd")}
    return markdown.markdown(teks, extensions=["tables", "sane_lists"])


def beri_nomor(isi: str) -> tuple[str, list]:
    """Nomor bab, subbab, dan gambar, sekaligus daftar isinya."""
    bab = sub = gambar = 0
    daftar = []

    def satu(m):
        nonlocal bab, sub, gambar
        if m[0].startswith("<figcaption>"):
            gambar += 1
            return f"<figcaption>Gambar {bab}.{gambar} {m[3]}</figcaption>"
        if m[1] == "1" and m[2] == "Pendahuluan":
            daftar.append(("1", "b0", "", m[2]))
            return '<h1 id="b0">Pendahuluan</h1>'
        if m[1] == "1":
            bab, sub, gambar = bab + 1, 0, 0
            nomor, id_ = f"Bab {bab}", f"b{bab}"
        else:
            sub += 1
            nomor, id_ = f"{bab}.{sub}", f"b{bab}-{sub}"
        daftar.append((m[1], id_, nomor, m[2]))
        return f'<h{m[1]} id="{id_}">{nomor}{"." if m[1] == "1" else ""} {m[2]}</h{m[1]}>'
    return re.sub(r"<h([12])>(.*?)</h\1>|<figcaption>(.*?)</figcaption>", satu, isi), daftar


GAYA = """
@page { size: A4; margin: 3cm 3cm 3cm 4cm; @bottom-center { content: counter(page); font: 12pt 'Times New Roman'; } }
@page :first { @bottom-center { content: none; } }
body { font: 12pt/1.5 'Times New Roman'; color: #000; margin: 0; }
h1, h2, h3 { line-height: 1.5; break-after: avoid; margin: 0; } h1 { font-size: 14pt; text-align: center; break-before: page; margin-bottom: 12pt; }
h2 { font-size: 14pt; margin: 14pt 0 4pt; } h3 { font-size: 12pt; margin: 10pt 0 4pt; }
p { margin: 0 0 8pt; text-align: left; orphans: 2; widows: 2; } ul, ol { margin: 0 0 8pt; padding-left: 20pt; } .rapat { margin-bottom: 4pt; }
svg p { margin: 0 !important; text-align: center !important; } svg foreignObject div { line-height: 1.25 !important; }
p:has(> strong:only-child) { break-after: avoid; }
.tk { break-inside: avoid; break-after: avoid; }
table { border-collapse: collapse; width: 100%; font-size: 10pt; line-height: 1.25; margin: 2pt 0 12pt; }
th, td { border: .6pt solid #777; padding: 3pt 4.5pt; text-align: left; vertical-align: top; overflow-wrap: break-word; }
th { background: #e8edf0; overflow-wrap: normal; } thead { display: table-header-group; } tr { break-inside: avoid; }
code { font: .88em 'Courier New'; } .st { font-weight: bold; } .s1 { color: #8a5300; } .s2 { color: #a01818; } .s0 { color: #1b6135; }
.fr, .kait, .api, .kamus { table-layout: fixed; }
.fr :is(th,td):nth-child(1) { width: 11%; } .fr :is(th,td):nth-child(2) { width: 30%; } .fr :is(th,td):nth-child(4) { width: 16%; }
.kait :is(th,td):nth-child(1) { width: 11%; } .kait :is(th,td):nth-child(2) { width: 33%; } .kait :is(th,td):nth-child(4) { width: 13%; }
.api :is(th,td):nth-child(1) { width: 12%; } .api :is(th,td):nth-child(2) { width: 32%; } .api :is(th,td):nth-child(4) { width: 14%; }
.kamus :is(th,td):nth-child(1) { width: 27%; } .kamus :is(th,td):nth-child(2) { width: 19%; } .kamus :is(th,td):nth-child(3) { width: 10%; }
figure { margin: 6pt 0 12pt; text-align: center; break-inside: avoid; } figcaption { font-size: 11pt; line-height: 1.3; margin-top: 4pt; }
pre.mermaid { margin: 0; line-height: normal; white-space: normal; } pre.mermaid svg { display: inline-block; }
.sampul { height: 23.4cm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.sampul b { font-size: 14pt; } .sampul p { text-align: center; } .isi { break-before: page; }
.isi h1 { break-before: auto; } .isi a { display: flex; color: #000; text-decoration: none; line-height: 1.35; }
.isi a.t2 { padding-left: 18pt; } .isi a.t1 { font-weight: bold; margin-top: 5pt; } .isi i.titik { flex: 1; border-bottom: 1pt dotted #888; margin: 0 5pt 4pt; }
"""
SKRIP = """
const LEBAR = 529, TINGGI = 780;   // ruang cetak dalam piksel: 14 cm, dan 23,7 cm dikurangi judul dan keterangan
mermaid.initialize({startOnLoad: false, theme: 'neutral', fontFamily: 'Times New Roman', themeVariables: {fontSize: '15px', fontFamily: 'Times New Roman'},
  flowchart: {nodeSpacing: 22, rankSpacing: 14, padding: 7, wrappingWidth: 230, useMaxWidth: false},
  sequence: {useMaxWidth: false, actorMargin: 28, width: 118, messageMargin: 18, mirrorActors: false, wrap: true, messageFontSize: 14, actorFontSize: 14},
  er: {useMaxWidth: false, nodeSpacing: 30, rankSpacing: 40}});
(async () => {
  await document.fonts.ready;
  const laporan = [];
  for (const el of document.querySelectorAll('pre.mermaid')) {
    try {
      const {svg} = await mermaid.render('g' + el.id, el.textContent);
      el.innerHTML = svg;
      const s = el.querySelector('svg'), v = s.viewBox.baseVal, k = Math.min(1, LEBAR / v.width, TINGGI / v.height);
      s.setAttribute('width', v.width * k); s.setAttribute('height', v.height * k); s.style.maxWidth = 'none';
      laporan.push(el.id + ' ' + Math.round(v.width) + 'x' + Math.round(v.height) + ' huruf=' + (15 * k * .75).toFixed(1) + 'pt');
    } catch (e) { laporan.push('GAGAL ' + el.id + ' ' + e.message); }
  }
  const pola = new RegExp('(?<![\\\\w/.-])(' + ASING.join('|') + ')(?![\\\\w/]|\\\\.\\\\w)', 'gi');
  const jalan = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {acceptNode: n =>
    n.parentElement.closest('code, em, script, style, svg, .tetap') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
  const simpul = []; while (jalan.nextNode()) simpul.push(jalan.currentNode);
  for (const n of simpul) {
    if (!n.data.match(pola)) continue;
    const s = document.createElement('span');
    s.innerHTML = n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(pola, '<em>$1</em>');
    n.replaceWith(...s.childNodes);
  }
  for (const c of document.querySelectorAll('td code')) c.innerHTML = c.innerHTML.replace(/([/_.])(?=\\w|\\{)/g, '$1<wbr>');
  for (const t of document.querySelectorAll('table')) if (t.rows.length <= 9 && t.offsetHeight < 420) t.style.breakInside = 'avoid';
  document.body.dataset.laporan = laporan.join('\\n');
  document.body.dataset.siap = '1';
})();
"""


def halaman(isi: str, daftar: list, nomor: dict[str, int], mermaid: str) -> str:
    kata = sorted(set(ASING.split()) | set(LAIN), key=len, reverse=True)
    toc = "".join(f'<a class="t{t}" href="#{i}"><span>{n}{"." if t == "1" and n else ""} {j}</span><i class="titik"></i><span>{nomor.get(i, 0)}</span></a>'
                  for t, i, n, j in daftar)
    return f"""<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>PANDAI Dokumen Proyek</title><style>{GAYA}</style></head><body>
<div class="sampul"><p><b>DOKUMEN PROYEK</b></p><p><b>PANDAI<br>Pengelola Agen Niaga Digital berbasis AI</b></p>
<p>Agen AI di WhatsApp untuk toko material bangunan</p><p style="margin-top:3cm">Muhammad Ichsan Junaedi</p><p>26 Desember 2026</p></div>
<div class="isi"><h1>Daftar Isi</h1>{toc}</div>{isi}
<script>{mermaid}</script><script>const ASING = {kata!r};{SKRIP}</script></body></html>"""


def chrome(*arg: str) -> str:
    with tempfile.TemporaryDirectory() as profil:
        r = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={profil}", "--virtual-time-budget=30000",
                            *arg], capture_output=True, text=True, timeout=180)
    return r.stdout


def main() -> None:
    mermaid = Path(sys.argv[1]).read_text().replace("</script", "<\\/script")
    isi, daftar = beri_nomor(isi_dokumen())
    nomor: dict[str, int] = {}
    with tempfile.TemporaryDirectory() as d:
        f, pdf = Path(d) / "dokumen.html", Path(d) / "hasil.pdf"
        for putaran in range(3):
            f.write_text(halaman(isi, daftar, nomor, mermaid))
            if putaran == 0:
                laporan = re.search(r'data-laporan="([^"]*)"', chrome("--dump-dom", f.as_uri()))
                assert laporan and "GAGAL" not in laporan[1], laporan and laporan[1]
                print(html.unescape(laporan[1]))
            chrome("--no-pdf-header-footer", "--generate-pdf-document-outline", f"--print-to-pdf={pdf}", f.as_uri())
            r = PdfReader(pdf)
            baru = {i: r.get_destination_page_number(r.named_destinations["/" + i if "/" + i in r.named_destinations else i]) + 1
                    for _, i, _, _ in daftar}
            if baru == nomor:
                break
            nomor = baru
        else:
            raise SystemExit("Nomor halaman daftar isi tidak stabil")
        HASIL.write_bytes(pdf.read_bytes())
    print(HASIL, len(r.pages), "halaman")


if __name__ == "__main__":
    main()
