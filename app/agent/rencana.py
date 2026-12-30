"""Rencana kerja untuk tembok bata. AI menyusun langkah dan alasannya; kode memeriksa urutan, menjalankan, dan
menulis statusnya. AI tidak punya cara mengisi status, jumlah bahan, atau harga."""
import json
import re
from decimal import Decimal

from app.agent import kebutuhan, penjaga
from app.config import aturan_toko
from app.format import angka, bulat, rupiah
from app.galat import Galat
from app.orders import nota
from app.orders import service as order
from app.penyelamat import sisa

URUTAN = ("lengkapi_data", "hitung_bahan", "cek_stok", "cari_pengganti", "sesuaikan_budget", "buat_draf")
RUMUS = {"bata_merah": "dinding_bata_merah", "bata_ringan": "dinding_bata_ringan"}
CARA = ("metode_bayar", "pengambilan", "alamat")
MAKS_VERSI = 6
CATATAN_OTOMATIS = ("Sistem melampirkan catatan bahwa ini baru perkiraan di BAWAH balasanmu, jadi jangan menulis catatan "
                    "itu lagi. Jangan menyebut jumlahnya pasti.")


# --- Data dari customer ---

def baca_angka(teks: str) -> set[Decimal]:
    teks = re.sub(r"(?<=[\dm])\s*[x×*]\s*(?=\d)", " x ", teks, flags=re.I)
    hasil = set()
    for a in re.findall(r"(?<![\w.,])\d+(?:[.,]\d+)*", teks):
        if a.count(".") + a.count(",") <= 1:
            hasil.add(Decimal(a.replace(",", ".")))
        if re.fullmatch(r"\d+|\d{1,3}(?:[.,]\d{3})+", a):
            hasil.add(Decimal(re.sub(r"[.,]", "", a)))
    return hasil


def _tertulis(conn, k) -> tuple[set[Decimal], set[int]]:
    """Angka dan nominal yang benar-benar ditulis customer dalam 24 jam terakhir."""
    teks = "\n".join(r["isi"] for r in conn.execute(
        "SELECT isi FROM chat_messages WHERE customer_id=%s AND arah='masuk' AND jenis='teks' AND created_at <= %s "
        "AND created_at > %s - interval '24 hours'", (k.customer_id, k.waktu_pesan, k.waktu_pesan)))
    biasa = baca_angka(teks)
    return biasa, penjaga._nominal(teks) | {int(x) for x in biasa if x >= 1000 and x == int(x)}


def _wajib_tertulis(nama: str, nilai: Decimal, sumber: set) -> None:
    if nilai not in sumber:
        raise Galat("angka_tidak_dari_customer", f"{nama} {angka(nilai)} tidak ada di chat customer. Tanyakan dan "
                                                 "minta ditulis dengan angka; jangan menebak atau menghitung sendiri.")


def _luas(d: dict, luas_lama, tertulis: set) -> dict:
    """Luas dari panjang x tinggi, atau luas yang ditulis langsung. Kosong kalau tidak disebut."""
    if ("panjang_m" in d) != ("tinggi_m" in d):
        raise Galat("ukuran_kurang", "Isi panjang_m dan tinggi_m bersama, atau luas_m2 saja.")
    if "panjang_m" in d:
        panjang, tinggi = Decimal(str(d["panjang_m"])), Decimal(str(d["tinggi_m"]))
        _wajib_tertulis("Panjang", panjang, tertulis)
        _wajib_tertulis("Tinggi", tinggi, tertulis)
        return {"luas_m2": round(panjang * tinggi, 3)}
    if "luas_m2" in d:
        luas = Decimal(str(d["luas_m2"]))
        if luas != luas_lama:
            _wajib_tertulis("Luas", luas, tertulis)
        return {"luas_m2": luas}
    return {}


def _merek_semen(conn, diminta: str) -> str:
    """Nama merek seperti di database, apa pun huruf besar kecilnya."""
    merek = {p["merek"].lower(): p["merek"] for p in _pilihan(conn, _produk("bata_merah", "semen"))}
    if diminta.strip().lower() not in merek:
        raise Galat("merek_tidak_ada", f"Merek semen yang ada: {', '.join(merek.values())}.")
    return merek[diminta.strip().lower()]


def _gabung(conn, k, r: dict, data: dict) -> dict:
    """Kolom yang berubah. Angka harus berasal dari chat, dan ganti jenis bata harus diputuskan customer."""
    d = {n: v for n, v in data.items() if v is not None}
    biasa, uang = _tertulis(conn, k)
    baru = {n: d[n] for n in CARA if n in d} | _luas(d, r.get("luas_m2"), biasa)
    if "budget" in d:
        baru["budget"] = d["budget"]
        if d["budget"] != r.get("budget"):
            _wajib_tertulis("Budget", Decimal(d["budget"]), uang)
    if "jenis_bata" in d:
        baru["jenis_bata"] = d["jenis_bata"]
    if "merek_semen" in d:
        baru["merek_semen"] = _merek_semen(conn, d["merek_semen"])

    # Keputusan customer harus datang di pesan SETELAH rencana terakhir berubah, bukan di giliran yang sama.
    ganti_bata = r.get("jenis_bata") and baru.get("jenis_bata", r["jenis_bata"]) != r["jenis_bata"]
    if (ganti_bata or d.get("abaikan_budget")) and r["diubah_pada"] > k.waktu_pesan:
        raise Galat("tanya_customer_dulu", "Ganti jenis bata atau melewati budget harus dipilih customer. Sampaikan "
                                           "pilihannya, lalu tunggu balasannya.")
    if d.get("abaikan_budget"):
        baru["budget"] = None

    baru = {n: v for n, v in baru.items() if v != r.get(n)}
    # Hasil langkah lama tidak berlaku lagi kalau datanya berubah.
    if {"luas_m2", "jenis_bata"} & baru.keys():
        baru |= {"bahan": None, "barang": None, "kurang": None}
    elif "merek_semen" in baru:
        baru |= {"barang": None, "kurang": None}
    return baru


# --- Penyimpanan ---

def aktif(conn, customer_id: int, kunci=False) -> dict | None:
    return conn.execute("SELECT * FROM rencana WHERE customer_id=%s AND status='aktif' AND diubah_pada > now() - "
                        f"interval '24 hours' {'FOR UPDATE' if kunci else ''}", (customer_id,)).fetchone()


def _simpan(conn, r: dict, **kolom) -> None:
    r.update(kolom)
    isi = {n: json.dumps(v, default=str) if n in ("bahan", "barang", "kurang") and v is not None else v
           for n, v in kolom.items()}
    atur = "".join(f"{n}=%s, " for n in isi)  # nama kolom selalu dari kode di file ini
    r["diubah_pada"] = conn.execute(f"UPDATE rencana SET {atur}diubah_pada=clock_timestamp() WHERE id=%s "
                                    "RETURNING diubah_pada", (*isi.values(), r["id"])).fetchone()["diubah_pada"]


def _langkah(conn, r: dict) -> list[dict]:
    return conn.execute("SELECT * FROM rencana_langkah WHERE rencana_id=%s AND versi=%s ORDER BY urutan",
                        (r["id"], r["versi"])).fetchall()


def _pasang(conn, r: dict, langkah: list[dict]) -> None:
    for i, x in enumerate(langkah, 1):
        conn.execute("INSERT INTO rencana_langkah (rencana_id, versi, urutan, jenis, alasan) VALUES (%s,%s,%s,%s,%s)",
                     (r["id"], r["versi"], i, x["langkah"], x["alasan"]))


def _tulis_status(conn, k, langkah: dict, status: str, hasil: dict) -> None:
    conn.execute("UPDATE rencana_langkah SET status=%s, hasil=%s, dijalankan_pada=clock_timestamp() WHERE id=%s",
                 (status, json.dumps(hasil, default=str), langkah["id"]))
    k.langkah_id.append(langkah["id"])


def _yang_kurang(r: dict) -> list[str]:
    """Data yang wajib ada sebelum menghitung. Cara ambil hanya wajib di awal kalau ada budget, karena menentukan ongkir."""
    return [n for n in ("luas_m2", "jenis_bata") if not r[n]] + \
           (["pengambilan"] if r["budget"] and not r["pengambilan"] else [])


def _wajib(r: dict) -> list[str]:
    hasil = ["lengkapi_data"] if _yang_kurang(r) or r["versi"] == 1 else []
    if not r["bahan"]:
        hasil.append("hitung_bahan")
    if not r["barang"]:
        hasil.append("cari_pengganti" if r["bahan"] and r["kurang"] else "cek_stok")
    return hasil + (["sesuaikan_budget"] if r["budget"] else []) + ["buat_draf"]


def _urutan_ubah(r: dict) -> str:
    """Langkah yang akan diterima ubah_rencana kalau datanya tidak berubah, supaya AI tidak menebak."""
    return "Panggil ubah_rencana dengan langkah persis: " + ", ".join(_wajib({**r, "versi": r["versi"] + 1})) + "."


def _periksa(r: dict, langkah: list[dict]) -> None:
    ada, wajib = [x["langkah"] for x in langkah], _wajib(r)
    nomor = [URUTAN.index(x) for x in ada]
    tidak_perlu = {"cari_pengganti", "sesuaikan_budget"} & (set(ada) - set(wajib))
    if nomor != sorted(set(nomor)) or not set(wajib) <= set(ada) or tidak_perlu:
        raise Galat("rencana_tidak_valid", f"Langkah yang dibutuhkan sekarang, berurutan: {', '.join(wajib)}. "
                    "cari_pengganti hanya setelah stok terbukti kurang, sesuaikan_budget hanya kalau ada budget.")


def ringkas(conn, r: dict) -> dict:
    """Keadaan rencana untuk AI, diambil dari database."""
    baris = _langkah(conn, r)
    jalan = [x for x in baris if x["hasil"]]
    return {"rencana_id": r["id"], "versi": r["versi"], "status": r["status"],
            "data": {n: rupiah(r[n]) if n == "budget" else angka(r[n]) if n == "luas_m2" else r[n]
                     for n in ("luas_m2", "jenis_bata", "budget", "merek_semen", *CARA) if r[n]},
            "langkah": [{"langkah": x["jenis"], "status": x["status"]} for x in baris],
            "hasil_terakhir": jalan[-1]["hasil"] if jalan else None}


# --- Barang dan harga ---

def _produk(jenis_bata: str, bahan: str) -> str:
    return next(b["produk"] for b in aturan_toko()["kebutuhan"][RUMUS[jenis_bata]]["bahan"] if b["nama"] == bahan)


def _pilihan(conn, nama_produk: str) -> list[dict]:
    """Produk bernama sama berarti ukurannya sama; bedanya hanya merek. Termurah lebih dulu."""
    return conn.execute("SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p "
                        "JOIN stocks s ON s.product_id=p.id WHERE p.aktif AND p.nama=%s ORDER BY p.harga, p.id",
                        (nama_produk,)).fetchall()


def _hitung(jenis_bata: str, luas) -> list[dict]:
    return [{"bahan": b["nama"], "jumlah": str(b["jumlah"]), "satuan": b["satuan"], "produk": _produk(jenis_bata, b["nama"])}
            for b in kebutuhan.hitung(RUMUS[jenis_bata], {"luas_m2": float(luas)})["bahan"]]


def _pilih(conn, bahan: list[dict], merek: str | None, harus_cukup: bool) -> list[dict] | None:
    """Satu produk per bahan: merek pilihan customer dulu, lalu yang termurah. None kalau ada yang tidak tersedia."""
    hasil = []
    for b in bahan:
        jumlah = Decimal(b["jumlah"])
        calon = [p for p in _pilihan(conn, b["produk"]) if not harus_cukup or p["tersedia"] >= jumlah]
        if not calon:
            return None
        p = next((x for x in calon if merek and x["merek"] == merek), calon[0])
        hasil.append({"bahan": b["bahan"], "product_id": p["id"], "jumlah": b["jumlah"]})
    return hasil


def _biaya(conn, barang: list[dict], pengambilan: str | None) -> dict:
    produk = {p["id"]: p for p in conn.execute(
        "SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p JOIN stocks s ON s.product_id=p.id "
        "WHERE p.id = ANY(%s)", ([b["product_id"] for b in barang],))}
    items = sisa.pasang(conn, [{**produk[b["product_id"]], "jumlah": Decimal(b["jumlah"])} for b in barang])
    ongkir = order.hitung_ongkir(conn, items, pengambilan) if pengambilan else 0
    return {"total": order._total(items, ongkir), "ongkir": ongkir, "barang": [
        {"nama": i["nama"], "merek": i["merek"], "jumlah": angka(i["jumlah"]), "satuan": i["satuan"],
         "tersedia": angka(i["tersedia"]), "subtotal": rupiah(bulat(i["jumlah"] * i["harga"]))} for i in items]}


def _tampil_biaya(b: dict, pengambilan: str | None) -> dict:
    return {"barang": b["barang"], "total": rupiah(b["total"]),
            "perkiraan_ongkir": (f"{rupiah(b['ongkir'])}, pastinya dihitung admin" if b["ongkir"] else "tidak ada") if pengambilan else "belum dihitung, cara ambil belum diketahui"}


def _beda_merek(conn, lama: list[dict], baru: list[dict]) -> list[str]:
    ganti = [(a, b) for a, b in zip(lama, baru) if a["product_id"] != b["product_id"]]
    merek = {p["id"]: p["merek"] for p in conn.execute("SELECT id, merek FROM products")}
    return [f"{a['bahan']}: {merek[a['product_id']]} diganti {merek[b['product_id']]}" for a, b in ganti]


def _opsi_bata_lain(conn, r: dict) -> list[dict]:
    hasil = []
    for jenis in RUMUS.keys() - {r["jenis_bata"]}:
        barang = _pilih(conn, _hitung(jenis, r["luas_m2"]), r["merek_semen"], True)
        if not barang:
            hasil.append({"jenis_bata": jenis, "stok_cukup": False})
            continue
        b = _biaya(conn, barang, r["pengambilan"])
        hasil.append({"jenis_bata": jenis, "stok_cukup": True, **_tampil_biaya(b, r["pengambilan"])}
                     | ({"masuk_budget": b["total"] <= r["budget"]} if r["budget"] else {}))
    return hasil


def catatan(dinding: bool = True) -> str:
    teks = "Jumlah bahan ini baru ESTIMASI, kebutuhan di lapangan bisa berbeda."
    return teks + (f" Belum termasuk {aturan_toko()['rencana']['belum_termasuk']}." if dinding else "")


# --- Isi langkah: mengembalikan (status, hasil). "menunggu" berarti masih butuh jawaban customer. ---

def _lengkapi_data(conn, k, r):
    if kurang := _yang_kurang(r):
        nanti = [n for n in ("pengambilan", "metode_bayar") if not r[n] and n not in kurang]
        return "menunggu", {"kurang": kurang, "sekalian_tanyakan": nanti, "pesan": "Tanyakan ke customer dalam satu pesan."}
    return "selesai", {"luas_m2": angka(r["luas_m2"]), "jenis_bata": r["jenis_bata"]}


def _hitung_bahan(conn, k, r):
    bahan = _hitung(r["jenis_bata"], r["luas_m2"])
    _simpan(conn, r, bahan=bahan, barang=None, kurang=None)
    rumus = aturan_toko()["kebutuhan"][RUMUS[r["jenis_bata"]]]
    return "selesai", {"estimasi": True, "rumus": rumus["keterangan"], "cadangan_persen": round(rumus["cadangan"] * 100),
                       "bahan": [{n: b[n] for n in ("bahan", "jumlah", "satuan")} for b in bahan], "catatan": CATATAN_OTOMATIS}


def _cek_stok(conn, k, r):
    barang = _pilih(conn, r["bahan"], r["merek_semen"], False)
    if not barang:
        raise Galat("produk_tidak_ada", "Ada bahan yang tidak dijual toko. Teruskan ke admin.")
    b = _biaya(conn, barang, r["pengambilan"])
    kurang = [{"bahan": x["bahan"], "product_id": x["product_id"], "merek": t["merek"], "butuh": t["jumlah"],
               "tersedia": t["tersedia"], "satuan": t["satuan"]} for x, t, a in zip(barang, b["barang"], r["bahan"])
              if Decimal(t["tersedia"].replace(",", ".")) < Decimal(a["jumlah"])]
    if kurang:
        _simpan(conn, r, barang=None, kurang=barang)
        return "gagal", {"stok_kurang": kurang, "pesan": _urutan_ubah(r)}
    _simpan(conn, r, barang=barang, kurang=None)
    return "selesai", _tampil_biaya(b, r["pengambilan"])


def _cari_pengganti(conn, k, r):
    barang = _pilih(conn, r["bahan"], r["merek_semen"], True)
    if not barang:
        _simpan(conn, r, kurang=None)
        return "gagal", {"pesan": "Tidak ada merek lain berukuran sama yang stoknya cukup. Sampaikan opsi ini atau "
                                  "tawarkan meneruskan ke admin.", "opsi_ganti_jenis_bata": _opsi_bata_lain(conn, r)}
    diganti = _beda_merek(conn, r["kurang"], barang)
    _simpan(conn, r, barang=barang, kurang=None)
    return "selesai", {"diganti": diganti, "pesan": "Beri tahu customer merek yang diganti.",
                       **_tampil_biaya(_biaya(conn, barang, r["pengambilan"]), r["pengambilan"])}


def _sesuaikan_budget(conn, k, r):
    b, diganti = _biaya(conn, r["barang"], r["pengambilan"]), []
    if b["total"] > r["budget"]:
        murah = _pilih(conn, r["bahan"], None, True)
        if murah and _biaya(conn, murah, r["pengambilan"])["total"] <= r["budget"]:
            diganti = _beda_merek(conn, r["barang"], murah)
            _simpan(conn, r, barang=murah)
            b = _biaya(conn, murah, r["pengambilan"])
    hasil = {"budget_termasuk_ongkir": rupiah(r["budget"]), **_tampil_biaya(b, r["pengambilan"])}
    if b["total"] > r["budget"]:
        return "gagal", hasil | {"lebih": rupiah(b["total"] - r["budget"]), "opsi_ganti_jenis_bata": _opsi_bata_lain(conn, r),
                                 "pesan": "Jangan mengurangi jumlah bahan demi budget: jumlahnya estimasi kebutuhan "
                                          "termasuk cadangan, bukan batas minimum. Sampaikan opsinya, atau tanyakan apakah "
                                          "budgetnya boleh lewat, lalu tunggu jawaban customer."}
    return "selesai", hasil | {"sisa": rupiah(r["budget"] - b["total"])} | \
        ({"diganti": diganti, "pesan": "Beri tahu customer merek yang diganti."} if diganti else {})


def _buat_draf(conn, k, r):
    kurang = [n for n in ("metode_bayar", "pengambilan") if not r[n]] + \
             (["alamat"] if r["pengambilan"] == "antar" and not r["alamat"] else [])
    if kurang:
        return "menunggu", {"kurang": kurang, "pesan": "Tanyakan ke customer dalam satu pesan."}
    total = _biaya(conn, r["barang"], r["pengambilan"])["total"]
    if r["budget"] and total > r["budget"]:  # harga atau tarif ongkir bisa berubah sejak budget dicek
        return "gagal", {"lebih": rupiah(total - r["budget"]), "total": rupiah(total),
                         "pesan": "Harga atau ongkir berubah. Ubah rencana."}
    try:
        with conn.transaction():
            items = [{"product_id": b["product_id"], "jumlah": b["jumlah"]} for b in r["barang"]]
            o = order.buat_draf(conn, k.customer_id, items, r["metode_bayar"], r["pengambilan"], r["alamat"])
    except Galat as e:
        if e.kode != "stok_kurang":
            raise
        _simpan(conn, r, barang=None, kurang=None)
        return "gagal", {"stok_kurang": e.pesan, "pesan": _urutan_ubah(r)}
    _simpan(conn, r, status="selesai", order_id=o["id"])
    k.draf_baru = o["id"]
    return "selesai", {"order_id": o["id"], "total": rupiah(o["total"]), "ongkir": nota.teks_ongkir(o),
                       "catatan": "Ringkasan resmi dilampirkan otomatis di bawah balasanmu. Minta customer memeriksa lalu "
                                  "membalas SETUJU."}


ISI = {"lengkapi_data": _lengkapi_data, "hitung_bahan": _hitung_bahan, "cek_stok": _cek_stok,
       "cari_pengganti": _cari_pengganti, "sesuaikan_budget": _sesuaikan_budget, "buat_draf": _buat_draf}


# --- Dipanggil tool ---

def buat(conn, k, tujuan: str, data: dict, langkah: list[dict]) -> dict:
    lama = conn.execute("SELECT * FROM rencana WHERE customer_id=%s AND status='aktif' FOR UPDATE", (k.customer_id,)).fetchone()
    if lama and lama["diubah_pada"] > k.waktu_pesan:  # jangan jadikan rencana baru sebagai jalan pintas
        raise Galat("rencana_sudah_ada", "Rencana sudah berjalan. Lanjutkan dengan jalankan_langkah atau ubah_rencana.")
    if lama:
        conn.execute("UPDATE rencana_langkah SET status='diubah', alasan_ubah='Diganti rencana baru' "
                     "WHERE rencana_id=%s AND versi=%s AND status='menunggu'", (lama["id"], lama["versi"]))
        _simpan(conn, lama, status="dihentikan")
    kolom = _gabung(conn, k, {}, data)
    r = conn.execute("INSERT INTO rencana (customer_id, tujuan) VALUES (%s,%s) RETURNING *", (k.customer_id, tujuan)).fetchone()
    _simpan(conn, r, **kolom)
    _periksa(r, langkah)
    _pasang(conn, r, langkah)
    k.rencana = True
    return ringkas(conn, r)


def _wajib_aktif(conn, k) -> dict:
    if not (r := aktif(conn, k.customer_id, kunci=True)):
        raise Galat("tidak_ada_rencana", "Belum ada rencana aktif. Pakai buat_rencana dulu.")
    k.rencana = True
    return r


def _satu_langkah(conn, k, r: dict, langkah: dict) -> dict:
    status, hasil = ISI[langkah["jenis"]](conn, k, r)
    if status == "menunggu":  # belum terjadi apa-apa, jadi statusnya tidak disentuh
        k.langkah_id.append(langkah["id"])
    else:
        _tulis_status(conn, k, langkah, status, hasil)
    return {"langkah": langkah["jenis"], "status": status, **hasil}


def _antrean_langkah(baris: list[dict], jenis: str) -> list[dict]:
    """Langkah yang belum jalan, dimulai dari yang diminta. Urutannya tidak boleh dilompati."""
    if any(x["status"] == "gagal" for x in baris):
        raise Galat("rencana_perlu_diubah", "Ada langkah yang gagal. Pakai ubah_rencana, atau tanyakan pilihan customer dulu.")
    antre = [x for x in baris if x["status"] == "menunggu"]
    if not antre or antre[0]["jenis"] != jenis:
        raise Galat("urutan_salah", f"Langkah berikutnya: {antre[0]['jenis'] if antre else 'tidak ada'}.")
    return antre


def _terima_data(conn, k, r: dict, jenis: str, data: dict, ada_langkah_budget: bool) -> None:
    """Data tambahan hanya diterima kalau tidak mengubah hasil langkah yang sudah lewat."""
    kolom = _gabung(conn, k, r, data)
    if jenis == "lengkapi_data":
        terlarang = False
    elif jenis == "buat_draf":
        terlarang = bool(kolom.keys() - set(CARA)) or bool(r["budget"] and "pengambilan" in kolom)  # ongkir ikut berubah
    else:
        terlarang = bool(kolom)
    if terlarang or (kolom.get("budget") and not ada_langkah_budget):
        raise Galat("rencana_perlu_diubah", "Data ini mengubah langkah lain. Pakai ubah_rencana.")
    _simpan(conn, r, **kolom)


def jalankan(conn, k, jenis: str, data: dict) -> dict:
    """Jalankan satu langkah, lalu teruskan ke langkah berikutnya selama hasilnya selesai."""
    if jenis in k.sudah_jalan:
        return {"pesan": f"{jenis} sudah dijalankan otomatis di pesan ini. Pakai hasil sebelumnya; data di panggilan ini "
                         "tidak dipakai."}
    r = _wajib_aktif(conn, k)
    baris = _langkah(conn, r)
    antre = _antrean_langkah(baris, jenis)
    if data := {n: v for n, v in data.items() if v is not None and v is not False}:
        _terima_data(conn, k, r, jenis, data, any(x["jenis"] == "sesuaikan_budget" for x in baris))

    hasil = [_satu_langkah(conn, k, r, antre[0])]
    for x in antre[1:]:
        if hasil[-1]["status"] != "selesai":
            break
        try:
            with conn.transaction():  # galat di sini tidak boleh membatalkan langkah yang sudah selesai
                hasil.append(_satu_langkah(conn, k, r, x))
        except Galat as e:
            hasil.append({"langkah": x["jenis"], "status": "menunggu", "error": e.kode, "pesan": e.pesan})
    _simpan(conn, r)

    jalan = {x["langkah"] for x in hasil if x["status"] != "menunggu"}
    k.sudah_jalan |= jalan
    if jalan & {"hitung_bahan", "buat_draf"}:
        k.catatan_estimasi = catatan()
    akhir = hasil[-1]
    berikutnya = {"selesai": None, "gagal": "ubah_rencana", "menunggu": akhir["langkah"]}
    return {"langkah_dijalankan": hasil, "langkah_berikutnya": berikutnya[akhir["status"]]}


def ubah(conn, k, alasan: str, data: dict, langkah: list[dict]) -> dict:
    r = _wajib_aktif(conn, k)
    if r["versi"] >= MAKS_VERSI:
        raise Galat("terlalu_sering_diubah", "Rencana sudah terlalu sering diubah. Teruskan ke admin.")
    kolom, lama = _gabung(conn, k, r, data), r["versi"]
    _simpan(conn, r, versi=lama + 1, **kolom)
    _periksa(r, langkah)
    conn.execute("UPDATE rencana_langkah SET status='diubah', alasan_ubah=%s WHERE rencana_id=%s AND versi=%s "
                 "AND (status='menunggu' OR (status='selesai' AND jenis = ANY(%s)))",
                 (alasan, r["id"], lama, [x["langkah"] for x in langkah]))
    _pasang(conn, r, langkah)
    k.sudah_jalan = set()
    return ringkas(conn, r)


def buka_lagi(conn, k, order_id: int, pesan: str) -> dict | None:
    """Stok keburu habis sebelum customer SETUJU: draf dari rencana ini tidak berlaku lagi, jadi rencananya dibuka."""
    r = conn.execute("SELECT * FROM rencana WHERE order_id=%s AND status='selesai' FOR UPDATE", (order_id,)).fetchone()
    if not r or conn.execute("SELECT 1 FROM rencana WHERE customer_id=%s AND status='aktif'", (r["customer_id"],)).fetchone():
        return None
    draf = next(x for x in _langkah(conn, r) if x["jenis"] == "buat_draf")
    _tulis_status(conn, k, draf, "gagal", {"order_id": order_id, "stok_kurang": pesan,
                                           "pesan": "Ubah rencana mulai dari cek_stok."})
    _simpan(conn, r, status="aktif", barang=None, kurang=None)
    k.rencana = True
    return ringkas(conn, r)
