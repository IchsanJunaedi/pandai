from apscheduler.schedulers.background import BackgroundScheduler

from app.config import ZONA
from app.jobs import tugas
from app.whatsapp import antrean
from app.whatsapp.pengirim import kirim_antrean


def buat() -> BackgroundScheduler:
    """max_instances=1 dan coalesce: job yang sama tidak pernah tumpang tindih."""
    s = BackgroundScheduler(timezone=ZONA, job_defaults={"max_instances": 1, "coalesce": True, "misfire_grace_time": 3600})
    s.add_job(kirim_antrean, "interval", seconds=5, id="kirim_notifikasi")
    s.add_job(antrean.lanjutkan, "interval", minutes=1, id="lanjutkan_chat")
    for f in (tugas.periksa_persetujuan, tugas.ingatkan_setuju, tugas.periksa_pembayaran, tugas.periksa_pengambilan,
              tugas.tanya_jadi):
        s.add_job(f, "interval", minutes=5, id=f.__name__)
    s.add_job(tugas.pagi, "cron", hour=8, id="pagi")
    s.add_job(tugas.mingguan, "cron", day_of_week="mon", hour=8, minute=5, id="mingguan")
    s.add_job(tugas.malam, "cron", hour=21, id="malam")
    return s
