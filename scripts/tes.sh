#!/bin/sh
# Semua tes, tiap file paralel dengan database sendiri (pandai_1_test, pandai_2_test, ...).
cd "$(dirname "$0")/.." || exit 1
url=$(sed -n 's/^TEST_DATABASE_URL=//p' .env)
hasil=$(mktemp -d)
for f in tests/test_*.py; do
  nama=$(basename "$f" .py); no=$(echo "$nama" | cut -d_ -f2)
  ( TEST_DATABASE_URL="${url%/*}/pandai_${no}_test" .venv/bin/pytest -q -p no:cacheprovider "$f" >"$hasil/$nama" 2>&1 \
    || touch "$hasil/$nama.gagal" ) &
done
wait
gagal=0
for f in "$hasil"/test_*; do
  case $f in *.gagal) continue;; esac
  if [ -e "$f.gagal" ]; then gagal=1; cat "$f"; else echo "$(basename "$f"): $(tail -1 "$f")"; fi
done
rm -rf "$hasil"
exit $gagal
