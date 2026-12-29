#!/usr/bin/env bash
# เข้ารหัสไฟล์สำรอง แล้วลองถอดรหัสและนำเข้าฐานข้อมูลเปล่าทันที ไฟล์ที่กู้คืนไม่ได้จะทำให้งานล้มเหลว
# ใช้: BACKUP_PASSPHRASE=... scripts/backup-encrypt.sh backup.sql out.sql.gpg
set -euo pipefail
input=$1
output=$2
: "${BACKUP_PASSPHRASE:?ยังไม่ได้ตั้ง BACKUP_PASSPHRASE}"

gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 \
  --output "$output" "$input" 3<<<"$BACKUP_PASSPHRASE"

check=$(mktemp -d)
trap 'rm -rf "$check"' EXIT
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --output "$check/restored.sql" --decrypt "$output" 3<<<"$BACKUP_PASSPHRASE"
sqlite3 -bail "$check/restored.db" < "$check/restored.sql"
# อ่านตารางหลักได้ และหมวดเริ่มต้นต้องมีอยู่ (ไม่พิมพ์จำนวน เพราะ log ของ repo สาธารณะใครก็อ่านได้)
test "$(sqlite3 "$check/restored.db" 'SELECT count(*) > 0 FROM categories')" = 1
sqlite3 "$check/restored.db" 'SELECT count(*) FROM users; SELECT count(*) FROM transactions;' > /dev/null
test "$(sqlite3 "$check/restored.db" 'PRAGMA integrity_check')" = ok
rm "$input"
echo "สำรองแล้ว และทดลองกู้คืนผ่าน"
