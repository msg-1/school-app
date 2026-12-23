#!/bin/bash
# Load test on the server itself, on a separate copy: sudo bash scripts/load.sh
# The live site keeps running. The copy may use processors 0-5 only, and has a memory limit. Everything is removed at the end.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "${APP_DIR:-/opt/apps/adyasetu}"
LIVE_PORT=$(sed -n 's/^APP_PORT=//p' .env); LIVE_PORT=${LIVE_PORT:-3000}
PASS=$(openssl rand -hex 16); LOGIN=$(sed -n 's/^.*[Pp]assword[^:]*: *//p' sample-logins.txt | head -1 | tr -d '\r')
[ -n "$LOGIN" ] || { echo 'No password found in sample-logins.txt'; exit 1; }
IMAGE=${IMAGE:-$(docker compose images -q app | head -1)}
CPUS=${CPUS:-0-5}
clean() { kill "${STATS:-}" 2>/dev/null || true; docker rm -fv load-tester load-app load-db >/dev/null 2>&1 || true; docker network rm load-net >/dev/null 2>&1 || true; }
trap clean EXIT
clean
docker network create load-net >/dev/null
docker run -d --name load-db --network load-net --cpuset-cpus "$CPUS" --memory 3g -p 127.0.0.1:5439:5432 -e POSTGRES_PASSWORD="$PASS" -e POSTGRES_DB=school_load postgres:16 >/dev/null
for _ in $(seq 30); do docker exec load-db pg_isready -h 127.0.0.1 -U postgres -d school_load >/dev/null 2>&1 && break; sleep 1; done
docker exec load-db psql -qU postgres -d school_load -c "create role school_app login nosuperuser nobypassrls password '$PASS'"
echo 'Copying the data...'
docker compose exec -T db pg_dump -U postgres school | docker exec -i load-db psql -qU postgres -d school_load -v ON_ERROR_STOP=1 >/dev/null
# The tested version may be newer than the live one.
docker run --rm --network load-net -e OWNER_DATABASE_URL="postgres://postgres:$PASS@load-db:5432/school_load" -e APP_DB_PASSWORD="$PASS" "$IMAGE" node api/dist/migrate.js
docker exec load-db psql -qU postgres -d school_load -c analyze
docker run -d --name load-app --network load-net --cpuset-cpus "$CPUS" --memory 2g -p 127.0.0.1:3101:3000 -e DATABASE_URL="postgres://school_app:$PASS@load-db:5432/school_load" "$IMAGE" >/dev/null
sleep 6
(while sleep 10; do docker stats --no-stream --format '{{.Name}} cpu {{.CPUPerc}} memory {{.MemUsage}}' load-app load-db 2>/dev/null | paste -sd' ' | sed "s/^/$(date +%T) /"; done) > "$HERE/load-stats.txt" &
STATS=$!
docker run --name load-tester --network host --cpuset-cpus "$CPUS" --memory 2g -v "$HERE/load.mjs:/app/scripts/load.mjs:ro" \
  -e OWNER_DATABASE_URL="postgres://postgres:$PASS@127.0.0.1:5439/school_load" -e SAMPLE_PASSWORD="$LOGIN" -e LIVE="http://127.0.0.1:$LIVE_PORT" \
  -e STEPS -e SECONDS="${STEP_SECONDS:-60}" -e SOAK -e LOGINS -e CODES=1 "$IMAGE" node /app/scripts/load.mjs 2>&1 | tee "$HERE/load-result.txt"
echo "app restarts: $(docker inspect -f '{{.RestartCount}} stopped by memory: {{.State.OOMKilled}} running: {{.State.Running}}' load-app)" | tee -a "$HERE/load-result.txt"
docker logs load-app 2>&1 | grep -iE 'error|fail' | cut -c1-160 | sort | uniq -c | sort -rn | head -10 | tee -a "$HERE/load-result.txt"
