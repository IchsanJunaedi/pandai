"""Hasil kerja AI. Semua angka dihitung SQL dari chat, notifikasi, dan order; tidak ada yang dinilai AI sendiri."""
from app.config import aturan_toko

# Satu percakapan = satu customer dalam satu hari. "Ditanyakan ke admin" termasuk saat AI gagal menjawab.
PERCAKAPAN = """
WITH chat AS (
  SELECT customer_id, created_at::date AS hari, count(*) AS pesan,
    count(*) FILTER (WHERE extract(hour FROM created_at) NOT BETWEEN %(buka)s AND %(tutup)s - 1) AS luar_jam
  FROM chat_messages WHERE arah='masuk' AND created_at >= current_date - (%(hari)s - 1) GROUP BY 1, 2),
tanya AS (
  SELECT DISTINCT customer_id, created_at::date AS hari FROM notifications
  WHERE jenis IN ('diteruskan','foto_customer') AND created_at >= current_date - (%(hari)s - 1))
SELECT count(*) AS percakapan, count(t.customer_id) AS ditanyakan, count(*) - count(t.customer_id) AS dijawab_sendiri,
  coalesce(sum(c.pesan),0)::int AS pesan, coalesce(sum(c.luar_jam),0)::int AS pesan_luar_jam
FROM chat c LEFT JOIN tanya t USING (customer_id, hari)"""

# Hanya pesan yang langsung diikuti balasan. Kalau customer mengirim beberapa pesan beruntun, balasannya tidak jelas untuk yang mana.
DETIK_AI = """
SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM dibalas - created_at))::float AS n FROM (
  SELECT arah, created_at, lag(arah) OVER w AS sebelum, lead(arah) OVER w AS sesudah, lead(created_at) OVER w AS dibalas
  FROM chat_messages WHERE created_at >= current_date - (%(hari)s - 1) WINDOW w AS (PARTITION BY customer_id ORDER BY id)) x
WHERE arah='masuk' AND sesudah='keluar' AND sebelum IS DISTINCT FROM 'masuk'"""

ADMIN = """
SELECT count(*) AS pertanyaan, count(dibalas_pada) AS dibalas,
  (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM dibalas_pada - created_at)))::float AS detik
FROM notifications WHERE jenis IN ('diteruskan','foto_customer') AND customer_id IS NOT NULL
  AND created_at >= current_date - (%(hari)s - 1)"""

PESANAN = """
SELECT count(*) AS masuk, count(*) FILTER (WHERE ditolak) AS ditolak, count(*) FILTER (WHERE diubah AND NOT ditolak) AS diubah,
  count(*) FILTER (WHERE disetujui AND NOT diubah AND NOT ditolak) AS langsung,
  count(*) FILTER (WHERE NOT disetujui AND NOT diubah AND NOT ditolak) AS belum,
  count(*) FILTER (WHERE status='selesai') AS selesai, coalesce(sum(total) FILTER (WHERE status='selesai'),0)::bigint AS nilai_selesai
FROM (SELECT o.status, o.total, o.disetujui_pada IS NOT NULL AS disetujui,
  EXISTS (SELECT 1 FROM audit_logs a WHERE a.entitas='orders' AND a.entitas_id=o.id AND a.aksi='tolak_order') AS ditolak,
  EXISTS (SELECT 1 FROM audit_logs a WHERE a.entitas='orders' AND a.entitas_id=o.id AND a.aksi='ubah_order') AS diubah
  FROM orders o WHERE o.sumber='whatsapp' AND o.dikonfirmasi_pada >= current_date - (%(hari)s - 1)) x"""


def hitung(conn, hari: int) -> dict:
    buka, tutup = aturan_toko()["waktu"]["jam_ingatkan"]
    p = {"hari": hari, "buka": buka, "tutup": tutup}

    def satu(q):
        return conn.execute(q, p).fetchone()
    return {"hari": hari, "jam_kerja": [buka, tutup], **satu(PERCAKAPAN), "detik_ai": satu(DETIK_AI)["n"],
            "admin": satu(ADMIN), "pesanan": satu(PESANAN)}
