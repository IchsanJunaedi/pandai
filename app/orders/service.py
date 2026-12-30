"""Alur order: draf, konfirmasi customer, keputusan admin, serah terima di toko, kasir."""
from collections import Counter
from datetime import datetime
from decimal import Decimal

from app.audit import catat
from app.config import ZONA, aturan_toko
from app.debts import service as bon
from app.delivery import estimasi
from app.format import bulat, rupiah
from app.galat import Galat, tidak_ada
from app.inventory.service import SATUAN_BOLEH_PECAHAN, galat_stok_kurang
from app.orders import nota
from app.orders.status import ambil, pindah, wajib_status
from app.payments import service as bayar
from app.penyelamat import sisa
from app.whatsapp import notifikasi


def _siapkan_item(conn, items: list[dict]) -> list[dict]:
    """Gabungkan produk kembar, pasang harga dari database, cek satuan dan ketersediaan."""
    gabung: dict[int, Decimal] = {}
    for i in items:
        gabung[i["product_id"]] = gabung.get(i["product_id"], Decimal(0)) + Decimal(str(i["jumlah"]))
    if not gabung:
        raise Galat("item_kosong", "Order harus punya minimal satu barang.", 422)
    hasil = []
    for pid, jumlah in gabung.items():
        p = conn.execute("SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p "
                         "JOIN stocks s ON s.product_id=p.id WHERE p.id=%s AND p.aktif", (pid,)).fetchone()
        if not p:
            raise tidak_ada(f"Produk {pid}")
        if jumlah <= 0 or jumlah != round(jumlah, 3):
            raise Galat("jumlah_tidak_valid", "Jumlah harus lebih dari 0, maksimal 3 angka desimal.", 422)
        if p["satuan"] not in SATUAN_BOLEH_PECAHAN and jumlah != jumlah.to_integral_value():
            raise Galat("jumlah_tidak_valid", f"{p['nama']} dijual per {p['satuan']} utuh.", 422)
        if bulat(jumlah * p["harga"]) < 1:
            raise Galat("jumlah_tidak_valid", f"Jumlah {p['nama']} terlalu kecil, harganya kurang dari Rp1.", 422)
        hasil.append({**p, "jumlah": jumlah})
    return hasil


def tarif_ongkir(conn) -> dict:
    """Tarif terakhir dari admin. Kalau belum pernah diatur, dipakai yang di config_toko.toml."""
    return conn.execute("SELECT dasar, per_kg, created_at AS diubah_pada FROM tarif_ongkir ORDER BY id DESC LIMIT 1"
                        ).fetchone() or {**aturan_toko()["ongkir"], "diubah_pada": None}


def ubah_tarif_ongkir(conn, admin_id: int, dasar: int, per_kg: int) -> dict:
    lama = tarif_ongkir(conn)
    tid = conn.execute("INSERT INTO tarif_ongkir (dasar, per_kg, user_id) VALUES (%s,%s,%s) RETURNING id",
                       (dasar, per_kg, admin_id)).fetchone()["id"]
    catat(conn, f"user:{admin_id}", "ubah_tarif_ongkir", "tarif_ongkir", tid,
          {k: lama[k] for k in ("dasar", "per_kg")}, {"dasar": dasar, "per_kg": per_kg})
    return tarif_ongkir(conn)


def hitung_ongkir(conn, items: list[dict], pengambilan: str) -> int:
    if pengambilan == "ambil":
        return 0
    a = tarif_ongkir(conn)
    return bulat(a["dasar"] + a["per_kg"] * sum(i["jumlah"] * (i["berat_kg"] or 0) for i in items))


def saran_ongkir(conn, o: dict) -> dict:
    """Angka awal untuk admin, bukan keputusan. Urutannya: ongkir terakhir customer ini ke daerah yang sama, yang paling sering
    dipakai di daerah itu, lalu tarif di pengaturan. Harga khusus satu langganan jadi tidak terbawa ke semua orang."""
    tujuan = _tujuan(o["alamat"])
    lama = conn.execute("SELECT customer_id, ongkir FROM orders WHERE tujuan=%s AND id<>%s AND disetujui_pada IS NOT NULL "
                        "ORDER BY disetujui_pada DESC LIMIT 20", (tujuan, o["id"])).fetchall() if tujuan else []
    if sendiri := [r["ongkir"] for r in lama if r["customer_id"] == o["customer_id"]]:
        return {"nominal": sendiri[0], "sumber": "pelanggan"}
    if lama:
        return {"nominal": Counter(r["ongkir"] for r in lama).most_common(1)[0][0], "sumber": "daerah"}
    items = conn.execute("SELECT i.jumlah, p.berat_kg FROM order_items i JOIN products p ON p.id=i.product_id "
                         "WHERE i.order_id=%s", (o["id"],)).fetchall()
    return {"nominal": hitung_ongkir(conn, items, o["pengambilan"]), "sumber": "tarif"}


def _tujuan(alamat: str | None) -> str | None:
    tempat = estimasi.cari_tempat(alamat or "")
    return tempat and tempat[1]


def _cek_cara(metode: str, pengambilan: str, alamat: str | None) -> None:
    if metode == "toko" and pengambilan != "ambil":
        raise Galat("tidak_ada_cod", "Bayar di toko hanya untuk ambil sendiri. Tidak ada COD.", 422)
    if pengambilan == "antar" and not (alamat or "").strip():
        raise Galat("alamat_kosong", "Alamat wajib diisi untuk pesanan yang diantar.", 422)


def _total(items: list[dict], ongkir: int) -> int:
    return sum(bulat(i["jumlah"] * i["harga"]) for i in items) + ongkir


def _simpan_item(conn, order_id: int, items: list[dict]) -> None:
    conn.execute("DELETE FROM order_items WHERE order_id=%s", (order_id,))
    for i in items:
        conn.execute("INSERT INTO order_items (order_id, product_id, jumlah, harga_satuan, harga_khusus, sisa_id) "
                     "VALUES (%s,%s,%s,%s,%s,%s)",
                     (order_id, i["id"], i["jumlah"], i["harga"], i.get("harga_khusus", False), i.get("sisa_id")))


def _tandai_ringkasan(conn, order_id: int) -> None:
    conn.execute("UPDATE orders SET ringkasan_dikirim_pada=now() WHERE id=%s", (order_id,))


def _cek_harga_masih_sama(conn, order_id: int) -> None:
    beda = conn.execute("SELECT 1 FROM order_items i JOIN products p ON p.id=i.product_id "
                        "WHERE i.order_id=%s AND ((p.harga <> i.harga_satuan AND NOT i.harga_khusus) OR NOT p.aktif) LIMIT 1",
                        (order_id,)).fetchone()
    if beda:
        raise Galat("harga_berubah", "Harga atau status produk berubah sejak ringkasan dikirim. "
                                     "Buat atau ubah order supaya customer menyetujui angka yang baru.")


def _cek_harga_sisa(conn, o: dict) -> None:
    """Harga sisa yang sudah dihentikan admin tidak bisa dipakai lewat draf lama."""
    if not o["dikonfirmasi_pada"] and conn.execute(
            "SELECT 1 FROM order_items i JOIN barang_sisa b ON b.id=i.sisa_id WHERE i.order_id=%s AND b.berhenti_pada IS NOT NULL",
            (o["id"],)).fetchone():
        raise Galat("harga_berubah", "Harga barang sisa di pesanan ini sudah tidak berlaku. Buat ulang drafnya.")


# --- Customer (dipanggil agen) ---

def buat_draf(conn, customer_id: int, items: list[dict], metode: str, pengambilan: str, alamat: str | None) -> dict:
    _cek_cara(metode, pengambilan, alamat)
    items = sisa.pasang(conn, _siapkan_item(conn, items))
    for i in items:  # belum menahan stok, hanya supaya customer tahu lebih awal
        if i["jumlah"] > i["tersedia"]:
            raise galat_stok_kurang(i, i["tersedia"])
    # Draf lama yang belum pernah dikonfirmasi digantikan draf baru.
    for lama in conn.execute("SELECT id FROM orders WHERE customer_id=%s AND status='draf' "
                             "AND dikonfirmasi_pada IS NULL", (customer_id,)).fetchall():
        o = ambil(conn, lama["id"])
        if o["status"] == "draf":
            pindah(conn, o, "batal", f"customer:{customer_id}", alasan_batal="Diganti draf baru")
    alamat = alamat.strip() if pengambilan == "antar" else None
    o = conn.execute(
        "INSERT INTO orders (customer_id, status, metode_bayar, pengambilan, alamat, ongkir, ongkir_diisi, total) "
        "VALUES (%s,'draf',%s,%s,%s,0,%s,%s) RETURNING *",  # ongkir antar diisi admin saat menyetujui
        (customer_id, metode, pengambilan, alamat, pengambilan == "ambil", _total(items, 0))).fetchone()
    _simpan_item(conn, o["id"], items)
    if alamat:
        conn.execute("UPDATE customers SET alamat=%s WHERE id=%s", (alamat, customer_id))
    catat(conn, f"customer:{customer_id}", "buat_draf", "orders", o["id"], None, {"total": o["total"]})
    return o


def konfirmasi(conn, customer_id: int, order_id: int) -> dict:
    o = ambil(conn, order_id)
    if o["customer_id"] != customer_id:
        raise tidak_ada("Order")
    wajib_status(o, "draf")
    if not o["ringkasan_dikirim_pada"]:
        raise Galat("ringkasan_belum_dikirim", "Ringkasan order belum dikirim ke customer.")
    _cek_harga_masih_sama(conn, order_id)
    _cek_harga_sisa(conn, o)
    o = pindah(conn, o, "menunggu_admin", f"customer:{customer_id}", dikonfirmasi_pada=datetime.now(ZONA))
    pesan = f"Order baru #{o['id']} menunggu persetujuan.\n{nota._rincian(conn, o)}\n{nota.METODE[o['metode_bayar']]}"
    if not o["ongkir_diisi"]:
        pesan += f"\nDiantar ke: {o['alamat']}\nIsi ongkirnya di dashboard sebelum menyetujui."
    if o["metode_bayar"] == "bon":
        b = bon.ringkasan(conn, customer_id, o)
        pesan += (f"\nLimit bon {rupiah(b['limit_bon'])}, tunggakan {rupiah(b['tunggakan'])}, "
                  f"lewat jatuh tempo {rupiah(b['lewat_jatuh_tempo'])}.")
        if b["belum_selesai"]:
            pesan += f"\nOrder bon lain yang belum selesai {rupiah(b['belum_selesai'])}."
        if b["lewat_limit"]:
            pesan += f"\nPERHATIAN: dengan order ini, bonnya melewati limit sebesar {rupiah(b['lewat_limit'])}."
    notifikasi.ke_admin(conn, "order_baru", pesan, customer_id, ("order", o["id"]))
    return o


def batal_oleh_customer(conn, customer_id: int, order_id: int, terapkan: bool) -> dict:
    """Hanya order miliknya yang belum ada bukti bayar dan belum disiapkan. Selain itu keputusan admin.
    terapkan=False hanya memeriksa, dipakai sebelum menanyakan kepastian ke customer."""
    o = ambil(conn, order_id)
    if o["customer_id"] != customer_id:
        raise tidak_ada("Order")
    p = conn.execute("SELECT nominal, bukti_path FROM payments WHERE order_id=%s", (order_id,)).fetchone()
    lewat_batas = o["status"] == "menunggu_bayar" and (o["perlu_cek_mutasi"] or o["batas_waktu"] <= datetime.now(ZONA))
    if o["status"] == "batal":
        raise Galat("sudah_batal", f"Order #{order_id} memang sudah batal.")
    if o["status"] not in ("draf", "menunggu_admin", "menunggu_bayar") or (p and p["bukti_path"]) or lewat_batas:
        raise Galat("batal_perlu_admin", f"Order #{order_id} tidak bisa dibatalkan langsung oleh customer.")
    if not terapkan:
        return o
    baru = batalkan(conn, o, f"customer:{customer_id}", "Dibatalkan oleh customer", kabari=False)  # sudah dijawab di chat
    if o["status"] != "draf":  # draf belum pernah sampai ke admin
        cek = f" Kalau uang {rupiah(p['nominal'])} terlanjur masuk, aktifkan lagi atau refund." if p else ""
        notifikasi.ke_admin(conn, "order_batal", f"Order #{order_id} dibatalkan customer.{cek}", customer_id,
                            ("order", order_id))
    return baru


# --- Admin ---

def setujui(conn, admin_id: int, order_id: int, ongkir: int | None = None) -> dict:
    """Order antar wajib ada ongkirnya. Untuk transfer, total akhirnya disetujui customer dengan membayar tagihan. Untuk bon,
    ongkir menambah utang, jadi order kembali ke draf sampai customer membalas SETUJU."""
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_admin")
    _cek_harga_masih_sama(conn, order_id)
    if o["pengambilan"] == "antar":
        if ongkir is None and not o["ongkir_diisi"]:
            raise Galat("ongkir_belum_diisi", "Isi ongkirnya dulu. Kalau gratis, isi 0.", 422)
        berubah = ongkir is not None and ongkir != o["ongkir"]
        if ongkir is not None:
            o = conn.execute("UPDATE orders SET ongkir=%s, ongkir_diisi=true, tujuan=%s, total=total-ongkir+%s WHERE id=%s "
                             "RETURNING *", (ongkir, _tujuan(o["alamat"]), ongkir, order_id)).fetchone()
        if berubah and o["metode_bayar"] == "bon":
            return _minta_setuju_ongkir(conn, admin_id, o)
    elif ongkir:
        raise Galat("tanpa_ongkir", "Order ini diambil sendiri, jadi tidak ada ongkirnya.", 422)
    aktor, kini = f"user:{admin_id}", datetime.now(ZONA)
    if o["metode_bayar"] == "transfer":
        kode = bayar.pilih_kode_unik(conn, o["total"])
        o = pindah(conn, o, "menunggu_bayar", aktor, disetujui_pada=kini, kode_unik=kode)
        nominal = o["total"] + kode
        conn.execute("INSERT INTO payments (order_id, nominal, status) VALUES (%s,%s,'menunggu')", (order_id, nominal))
        from app.payments import link  # di sini supaya tidak impor melingkar
        pesan = nota.tagihan(o, nominal, link.buat(conn, order_id))
    else:
        o = pindah(conn, o, "disiapkan", aktor, disetujui_pada=kini)
        pesan = f"Pesanan #{o['id']} sudah disetujui dan sedang disiapkan. Total {rupiah(o['total'])}, " \
                f"{'bayar di toko' if o['metode_bayar'] == 'toko' else 'dicatat sebagai bon'}."
    catat(conn, aktor, "setujui_order", "orders", order_id, None, {"total": o["total"], "metode_bayar": o["metode_bayar"]}
          | ({"ongkir": o["ongkir"]} if o["pengambilan"] == "antar" else {}))
    notifikasi.ke_customer(conn, o["customer_id"], "order_disetujui", pesan, ("order", order_id))
    return o


def _minta_setuju_ongkir(conn, admin_id: int, o: dict) -> dict:
    o = pindah(conn, o, "draf", f"user:{admin_id}")
    catat(conn, f"user:{admin_id}", "isi_ongkir", "orders", o["id"], None, {"ongkir": o["ongkir"], "total": o["total"]})
    notifikasi.ke_customer(conn, o["customer_id"], "order_diubah",
                           f"Ongkirnya sudah dihitung admin, Kak.\n\n{nota.ringkasan(conn, o)}", ("order", o["id"]))
    _tandai_ringkasan(conn, o["id"])
    return o


def tolak(conn, admin_id: int, order_id: int, alasan: str) -> dict:
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_admin")
    catat(conn, f"user:{admin_id}", "tolak_order", "orders", order_id, None, {"alasan": alasan})
    return batalkan(conn, o, f"user:{admin_id}", alasan, "order_ditolak")


def _pasang_harga_khusus(items: list[dict], harga: dict[int, int]) -> None:
    """Harga yang disepakati admin. Customer tetap harus menyetujui ringkasan barunya."""
    for i in items:
        if (h := harga.get(i["id"])) and h != i["harga"]:
            i |= {"harga": h, "harga_khusus": True}
            if bulat(i["jumlah"] * h) < 1:
                raise Galat("jumlah_tidak_valid", f"Jumlah {i['nama']} terlalu kecil, harganya kurang dari Rp1.", 422)


def ubah(conn, admin_id: int, order_id: int, items=None, ongkir=None, metode=None, pengambilan=None,
         alamat=None, catatan=None) -> dict:
    """Order kembali ke draf (stok dilepas) dan customer harus konfirmasi ulang."""
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_admin")
    o = pindah(conn, o, "draf", f"user:{admin_id}")
    metode, pengambilan = metode or o["metode_bayar"], pengambilan or o["pengambilan"]
    alamat = (alamat or o["alamat"]) if pengambilan == "antar" else None
    _cek_cara(metode, pengambilan, alamat)
    items = items or [{"product_id": i["product_id"], "jumlah": i["jumlah"],
                       "harga": i["harga_satuan"] if i["harga_khusus"] else None} for i in nota.daftar_item(conn, order_id)]
    khusus = {i["product_id"]: i["harga"] for i in items if i.get("harga")}
    items = _siapkan_item(conn, items)
    _pasang_harga_khusus(items, khusus)
    asal = {r["product_id"]: r for r in conn.execute("SELECT product_id, harga_satuan, sisa_id FROM order_items WHERE order_id=%s", (order_id,))}
    for i in items:  # tetap tercatat sebagai barang sisa selama harganya tidak diganti admin
        if (a := asal.get(i["id"])) and a["harga_satuan"] == i["harga"]:
            i["sisa_id"] = a["sisa_id"]
    for i in items:
        if i["jumlah"] > i["tersedia"]:
            raise galat_stok_kurang(i, i["tersedia"])
    if pengambilan == "ambil":
        ongkir, diisi = 0, True
    elif ongkir is not None:
        diisi = True
    else:  # ongkir lama hanya berlaku untuk alamat yang sama
        diisi = o["ongkir_diisi"] and o["pengambilan"] == "antar" and alamat == o["alamat"]
        ongkir = o["ongkir"] if diisi else 0
    _simpan_item(conn, order_id, items)
    baru = conn.execute(
        "UPDATE orders SET metode_bayar=%s, pengambilan=%s, alamat=%s, ongkir=%s, ongkir_diisi=%s, tujuan=%s, total=%s "
        "WHERE id=%s RETURNING *",
        (metode, pengambilan, alamat, ongkir, diisi, _tujuan(alamat) if diisi else None, _total(items, ongkir), order_id)).fetchone()
    khusus = ", ".join(f"{i['nama']} ({i['merek']}) {rupiah(i['harga'])}" for i in items if i.get("harga_khusus"))
    catat(conn, f"user:{admin_id}", "ubah_order", "orders", order_id,
          {"total": o["total"], "ongkir": o["ongkir"]}, {"total": baru["total"], "ongkir": ongkir, "catatan": catatan}
          | ({"harga_khusus": khusus} if khusus else {}))
    awal = "Pesanan Kakak disesuaikan admin." + (f" Catatan: {catatan}" if catatan else "")
    notifikasi.ke_customer(conn, o["customer_id"], "order_diubah",
                           f"{awal}\n\n{nota.ringkasan(conn, baru)}", ("order", order_id))
    _tandai_ringkasan(conn, order_id)
    return baru


def batalkan(conn, o: dict, aktor: str, alasan: str, jenis="order_batal", kabari=True) -> dict:
    """Pembatalan bersama. Pengiriman yang belum berangkat ikut dibatalkan."""
    for d in conn.execute("UPDATE deliveries SET status='batal' WHERE order_id=%s AND status='dijadwalkan' "
                          "RETURNING *", (o["id"],)).fetchall():
        notifikasi.ke_supir(conn, d["supir_id"], "tugas_batal", f"Tugas kirim order #{o['id']} dibatalkan.")
    baru = pindah(conn, o, "batal", aktor, alasan_batal=alasan, perlu_cek_mutasi=False)
    dp = bon.batalkan_order(conn, o["id"], aktor)
    if dp:
        notifikasi.ke_admin(conn, "dp_dikembalikan", f"Order #{o['id']} dibatalkan. DP {rupiah(dp)} yang sudah diterima perlu "
                            "dikembalikan ke pembeli.", o["customer_id"], ("order", o["id"]))
    if kabari:
        notifikasi.ke_customer(conn, o["customer_id"], jenis, f"Pesanan #{o['id']} dibatalkan. Alasannya: {alasan}"
                               + (f"\nDP {rupiah(dp)} nanti diurus admin ya, Kak." if dp else ""), ("order", o["id"]))
    return baru


def batal_oleh_admin(conn, admin_id: int, order_id: int, alasan: str, sudah_cek_mutasi=False) -> dict:
    o = ambil(conn, order_id)
    wajib_status(o, "draf", "menunggu_admin", "menunggu_bayar", "cek_bayar", "disiapkan")
    if o["status"] in ("menunggu_bayar", "cek_bayar") and not sudah_cek_mutasi:
        raise Galat("cek_mutasi_dulu", "Cek mutasi rekening dulu, lalu kirim sudah_cek_mutasi=true.")
    if bayar.sudah_lunas(conn, order_id):
        raise Galat("sudah_lunas", "Order sudah dibayar. Pakai refund, dan hanya untuk kesalahan toko.")
    catat(conn, f"user:{admin_id}", "batal_order", "orders", order_id, None, {"alasan": alasan})
    return batalkan(conn, o, f"user:{admin_id}", alasan)


def serahkan(conn, admin_id: int, order_id: int, uang_diterima: int | None) -> dict:
    """Ambil sendiri: barang diserahkan di toko."""
    o = ambil(conn, order_id)
    wajib_status(o, "disiapkan")
    if o["pengambilan"] != "ambil":
        raise Galat("bukan_ambil_sendiri", "Order ini diantar, bukan diambil sendiri.")
    if not o["siap_pada"]:
        raise Galat("belum_hitung_fisik", "Konfirmasi hitung fisik dulu lewat aksi siapkan.")
    kembalian = _terima_tunai(conn, o, admin_id, uang_diterima) if o["metode_bayar"] == "toko" else 0
    o = pindah(conn, o, "selesai", f"user:{admin_id}")
    catat(conn, f"user:{admin_id}", "serahkan_order", "orders", order_id, None,
          {"total": o["total"], "uang_diterima": uang_diterima, "kembalian": kembalian})
    notifikasi.ke_customer(conn, o["customer_id"], "order_selesai",
                           f"Pesanan #{order_id} sudah diambil. Terima kasih, Kak. Kalau perlu nota, balas NOTA {order_id}.",
                           ("order", order_id))
    return {**o, "kembalian": kembalian}


def _terima_tunai(conn, o: dict, admin_id: int, uang: int | None) -> int:
    if uang is None or uang < o["total"]:
        raise Galat("uang_kurang", f"Uang diterima harus minimal {rupiah(o['total'])}.")
    conn.execute("INSERT INTO payments (order_id, nominal, nominal_masuk, status, diverifikasi_oleh, lunas_pada) "
                 "VALUES (%s,%s,%s,'lunas',%s,now())", (o["id"], o["total"], o["total"], admin_id))
    return uang - o["total"]


def _penjualan_yang_sama(conn, kunci: str, items: list[dict], isian: dict, ongkir: int | None) -> dict | None:
    """Penjualan yang sudah tercatat dengan kunci ini, atau None. Isinya harus sama persis."""
    o = conn.execute("SELECT * FROM orders WHERE kunci=%s", (kunci,)).fetchone()
    if not o:
        return None
    diminta: dict[int, Decimal] = {}
    for i in items:
        diminta[i["product_id"]] = diminta.get(i["product_id"], Decimal(0)) + Decimal(str(i["jumlah"]))
    log = conn.execute("SELECT sesudah FROM audit_logs WHERE aksi='penjualan_kasir' AND entitas='orders' AND entitas_id=%s",
                       (o["id"],)).fetchone()["sesudah"]
    if (any(isian[k] != {**o, **log}.get(k) for k in isian) or (ongkir is not None and ongkir != o["ongkir"])
            or diminta != {i["product_id"]: i["jumlah"] for i in nota.daftar_item(conn, o["id"])}):
        raise Galat("kunci_dipakai", f"Kunci transaksi ini sudah dipakai order #{o['id']}. Buat transaksi baru.")
    return {**o, "kembalian": log["kembalian"], "nota": nota.nota(conn, o)}


def _pelanggan_kasir(conn, customer_id: int | None, nomor_wa: str | None, nama: str | None, alamat: str | None) -> int | None:
    if customer_id:
        c = conn.execute("SELECT id, nama, alamat FROM customers WHERE id=%s", (customer_id,)).fetchone()
        if not c:
            raise tidak_ada("Pelanggan")
        if (nama and not c["nama"]) or (alamat and not c["alamat"]):
            conn.execute("UPDATE customers SET nama=coalesce(nama,%s), alamat=coalesce(alamat,%s) WHERE id=%s",
                         (nama, alamat, customer_id))
        return customer_id
    if not nomor_wa:
        return None
    from app.whatsapp.webhook import normalkan_nomor
    nomor = normalkan_nomor(nomor_wa)
    if not nomor:
        raise Galat("nomor_tidak_valid", "Format nomor WhatsApp tidak valid. Contoh: 6281234567890.")
    ada = conn.execute("SELECT id FROM customers WHERE nomor_wa=%s", (nomor,)).fetchone()
    if ada:
        if nama or alamat:
            conn.execute("UPDATE customers SET nama=coalesce(%s, nama), alamat=coalesce(%s, alamat) WHERE id=%s",
                         (nama, alamat, ada["id"]))
        return ada["id"]
    return conn.execute(
        "INSERT INTO customers (nomor_wa, nama, alamat) VALUES (%s,%s,%s) RETURNING id",
        (nomor, nama, alamat)).fetchone()["id"]


def penjualan_langsung(
    conn,
    admin_id: int,
    items: list[dict],
    uang_diterima: int | None = None,
    metode_bayar: str = "toko",
    pengambilan: str = "ambil",
    ongkir: int | None = None,
    alamat: str | None = None,
    customer_id: int | None = None,
    nama_customer: str | None = None,
    nomor_wa: str | None = None,
    ref_mutasi: str | None = None,
    nominal_dp: int | None = None,
    kunci: str | None = None,
) -> dict:
    """Kasir offline: dukung ambil sendiri (langsung selesai) maupun diantar (masuk antrean supir),
    serta metode bayar tunai (toko), transfer, atau DP/bon.
    kunci: transaksi yang terkirim dua kali dengan kunci sama hanya tercatat sekali."""
    if kunci:
        conn.execute("SELECT pg_advisory_xact_lock(724003, hashtext(%s))", (kunci,))  # dua klik serempak harus antre
    alamat = alamat if pengambilan == "antar" else None
    nominal_dp = nominal_dp if metode_bayar == "bon" else None
    if pengambilan == "antar" and not (alamat and alamat.strip()):
        raise Galat("alamat_wajib", "Alamat pengantaran wajib diisi untuk pesanan yang diantar.")
    cid = _pelanggan_kasir(conn, customer_id, nomor_wa, nama_customer, alamat)
    if (metode_bayar == "bon" or pengambilan == "antar") and not cid:
        raise Galat("pelanggan_wajib", "Pilih pelanggan atau isi nomor WhatsApp untuk pesanan diantar atau DP.")
    isian = {"customer_id": cid, "metode_bayar": metode_bayar, "pengambilan": pengambilan, "alamat": alamat,
             "uang_diterima": uang_diterima, "nominal_dp": nominal_dp}
    if kunci and (lama := _penjualan_yang_sama(conn, kunci, items, isian, ongkir)):
        return lama

    items = _siapkan_item(conn, items)
    ongkir_nilai = 0 if pengambilan == "ambil" else (ongkir if ongkir is not None else hitung_ongkir(conn, items, "antar"))
    total_nilai = _total(items, ongkir_nilai)
    if metode_bayar == "toko" and (uang_diterima is None or uang_diterima < total_nilai):
        raise Galat("uang_kurang", f"Uang diterima harus minimal {rupiah(total_nilai)}.")
    if metode_bayar == "bon" and nominal_dp is not None and nominal_dp >= total_nilai:
        raise Galat("dp_terlalu_besar", "Nominal DP harus kurang dari total belanja. Gunakan Tunai atau Transfer untuk bayar lunas.")

    o = conn.execute(
        "INSERT INTO orders (customer_id, sumber, status, metode_bayar, pengambilan, alamat, ongkir, total, "
        "tujuan, siap_pada, disetujui_pada, kunci) VALUES (%s,'kasir','draf',%s,%s,%s,%s,%s,%s,%s,now(),%s) RETURNING *",
        (cid, metode_bayar, pengambilan, alamat, ongkir_nilai, total_nilai, _tujuan(alamat),
         datetime.now(ZONA) if pengambilan == "ambil" else None, kunci),
    ).fetchone()
    _simpan_item(conn, o["id"], items)
    aktor = f"user:{admin_id}"
    jalur = ("menunggu_admin", "menunggu_bayar", "cek_bayar", "disiapkan") if metode_bayar == "transfer" else (
        "menunggu_admin", "disiapkan")
    for ke in jalur:
        o = pindah(conn, o, ke, aktor)

    kembalian = 0
    if metode_bayar == "toko":
        kembalian = _terima_tunai(conn, o, admin_id, uang_diterima)
    elif metode_bayar == "transfer":
        ref_bersih = ref_mutasi.strip() if ref_mutasi and ref_mutasi.strip() else None
        conn.execute(
            "INSERT INTO payments (order_id, nominal, nominal_masuk, ref_mutasi, status, diverifikasi_oleh, lunas_pada) "
            "VALUES (%s,%s,%s,%s,'lunas',%s,now())",
            (o["id"], total_nilai, total_nilai, ref_bersih, admin_id),
        )

    if pengambilan == "ambil":
        o = pindah(conn, o, "selesai", aktor)

    if metode_bayar == "bon" and nominal_dp:
        d = conn.execute("SELECT id FROM debts WHERE order_id=%s", (o["id"],)).fetchone()
        if not d:
            bon.catat_utang(conn, o)
            d = conn.execute("SELECT id FROM debts WHERE order_id=%s", (o["id"],)).fetchone()
        conn.execute("INSERT INTO debt_payments (debt_id, jumlah, user_id) VALUES (%s,%s,%s)",
                     (d["id"], nominal_dp, admin_id))
        conn.execute("UPDATE debts SET sisa = sisa - %s WHERE id=%s", (nominal_dp, d["id"]))

    ringkas_log: dict = {"total": o["total"], "uang_diterima": uang_diterima, "kembalian": kembalian}
    if metode_bayar != "toko" or pengambilan != "ambil":
        ringkas_log |= {
            "metode_bayar": metode_bayar,
            "pengambilan": pengambilan,
            "ongkir": ongkir_nilai,
        }
        if ref_mutasi:
            ringkas_log["ref_mutasi"] = ref_mutasi.strip()
        if nominal_dp:
            ringkas_log["nominal_dp"] = nominal_dp
    catat(conn, aktor, "penjualan_kasir", "orders", o["id"], None, ringkas_log)
    return {**o, "kembalian": kembalian, "nota": nota.nota(conn, o)}
