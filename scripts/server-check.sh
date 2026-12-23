#!/bin/bash
# Tries a fresh server from start to end. It adds a platform owner and a school, so run it only on an empty install: bash scripts/server-check.sh
set -euo pipefail
WEB=${WEB:-https://localhost}
JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT
ask() { curl -sk --fail-with-body -b "$JAR" -c "$JAR" -X "$1" -H 'content-type: application/json' ${3:+-d "$3"} "$WEB/api$2"; }

timeout 120 bash -c "until curl -skf $WEB/api/health; do sleep 2; done"; echo
curl -skI "$WEB" | grep -i strict-transport-security

first=$(docker compose run --rm create-owner check@example.com | sed -n 's/.*temporary password \([^ ]*\)\. .*/\1/p')
ask POST /auth/login "{\"identifier\":\"check@example.com\",\"password\":\"$first\"}"
grep -q TRUE "$JAR" || { echo 'The login cookie is not limited to HTTPS'; exit 1; }
ask POST /auth/change-password "{\"current\":\"$first\",\"next\":\"$(openssl rand -hex 12)aA1@\"}"
school() { ask POST /platform/schools "{\"name\":\"$1\",\"pack\":\"large\",\"firstName\":\"Head\",\"lastName\":\"\",\"email\":\"$2@example.com\"}" >/dev/null; }
school 'Before the backup' before
# The nightly run makes its first copy when it starts. It must be of the school, and not of another database.
timeout 60 docker compose exec -T backup bash -c 'until ls /backups/school-*.enc; do sleep 2; done'
docker compose exec -T backup /backup.sh now
school 'After the backup' after
docker compose exec -T backup /backup.sh check

docker compose stop app
file=$(docker compose exec -T backup sh -c 'ls /backups/*.enc | tail -1' | tr -d '\r')
docker compose exec -T backup /backup.sh restore "$file"
docker compose --profile https up -d
timeout 60 bash -c "until curl -skf $WEB/api/health; do sleep 2; done"; echo
names=$(ask GET /platform/schools)
[[ $names == *'Before the backup'* && $names != *'After the backup'* ]] || { echo "Wrong data after restoring: $names"; exit 1; }
echo 'The server, HTTPS, login, backup and restore all work.'
