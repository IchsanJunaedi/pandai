#!/bin/sh
# Semua tes, 4 file sekaligus, tiap file dengan database sendiri (pandai_1_test, pandai_2_test, ...).
# Dibatasi 4 karena kalau semuanya serempak komputernya kewalahan dan tes yang mengukur waktu bisa gagal.
cd "$(dirname "$0")/.." || exit 1
url=${TEST_DATABASE_URL:-$(sed -n 's/^TEST_DATABASE_URL=//p' .env)}
export DASAR_TES="${url%/*}" HASIL_TES="$(mktemp -d)"
ls -S tests/test_*.py | xargs -P "${PARALEL:-4}" -I{} sh -c '
  nama=$(basename "$1" .py); no=$(echo "$nama" | cut -d_ -f2)
  TEST_DATABASE_URL="$DASAR_TES/pandai_${no}_test" .venv/bin/pytest -q -p no:cacheprovider "$1" >"$HASIL_TES/$nama" 2>&1 \
    || touch "$HASIL_TES/$nama.gagal"' _ {}
gagal=0
for f in "$HASIL_TES"/test_*; do
  case $f in *.gagal) continue;; esac
  if [ -e "$f.gagal" ]; then gagal=1; cat "$f"; else echo "$(basename "$f"): $(tail -1 "$f")"; fi
done
rm -rf "$HASIL_TES"
exit $gagal
