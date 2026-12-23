#!/bin/bash
# Copies of the whole database, encrypted with BACKUP_PASSWORD. Without that password nobody can open them, so keep it somewhere else too.
#   daily           one copy every night at 2, for as long as this runs
#   now             one copy now
#   check           restores the newest copy beside the real database, counts, and removes it again
#   restore FILE    puts a copy in place. The database of today is kept under another name. Stop the app first.
set -euo pipefail
: "${BACKUP_PASSWORD:?Set BACKUP_PASSWORD}"
DB=${BACKUP_DB:-${PGDATABASE:-school}}; DIR=${BACKUP_DIR:-/backups}; KEEP=${BACKUP_KEEP:-30}
export PGDATABASE=postgres BACKUP_DB=$DB # The nightly run calls this script again, which must not copy "postgres".
umask 077

open_copy() { openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSWORD -in "$1"; }
sql() { psql -v ON_ERROR_STOP=1 -qAt "$@"; }

now() {
  mkdir -p "$DIR"
  rm -f "$DIR/$DB"-*.part
  local file="$DIR/$DB-$(date +%Y%m%d-%H%M%S).dump.enc"
  pg_dump -Fc "$DB" | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSWORD -out "$file.part"
  # A copy counts only when it can be opened again.
  open_copy "$file.part" | { pg_restore --list >/dev/null; cat >/dev/null; }
  mv "$file.part" "$file"
  ls -1 "$DIR/$DB"-*.dump.enc | sort -r | tail -n +$((KEEP + 1)) | xargs -r rm --
  echo "Saved $file, $(du -h "$file" | cut -f1)"
}
fill() { sql -c "create database \"$2\""; open_copy "$1" | pg_restore --exit-on-error -d "$2"; }
count() { sql -d "$1" -c "select (select count(*) from schools) || ' schools, ' || (select count(*) from students) || ' students, ' || (select count(*) from payments) || ' payments'"; }

check() {
  local file; file=$(ls -1 "$DIR/$DB"-*.dump.enc | sort | tail -1)
  try="${DB}_check"
  trap 'sql -c "drop database if exists \"$try\""' EXIT # Also when it fails: this is real data.
  sql -c "drop database if exists \"$try\""
  fill "$file" "$try"
  echo "$file opens and holds $(count "$try"). The real database holds $(count "$DB")."
}
restore() {
  local file=$1 new="${DB}_new" old="${DB}_before_$(date +%Y%m%d_%H%M%S)"
  sql -c "drop database if exists \"$new\""
  # Filled first, so that a broken copy changes nothing.
  fill "$file" "$new"
  sql -c "alter database \"$DB\" rename to \"$old\"" -c "alter database \"$new\" rename to \"$DB\"" \
    -c "revoke temporary on database \"$DB\" from public" # A copy does not carry this one (migration 015).
  echo "Restored $(count "$DB"). The database from before is kept as $old."
}
daily() {
  # A computer that was off at 2 makes its copy when it starts.
  [ -n "$(find "$DIR" -name "$DB-*.dump.enc" -mtime -1 2>/dev/null)" ] || "$0" now || echo "BACKUP FAILED at $(date)" >&2
  while true; do
    sleep $(( ($(date -d 'tomorrow 02:00' +%s) - $(date +%s)) % 86400 + 1 ))
    # A run of its own, so that any failing step stops it.
    "$0" now || echo "BACKUP FAILED at $(date)" >&2
  done
}
case "${1:-}" in
  daily|now|check) "$1" ;;
  restore) restore "${2:?Give the file to restore}" ;;
  *) sed -n '2,7p' "$0"; exit 1 ;;
esac
