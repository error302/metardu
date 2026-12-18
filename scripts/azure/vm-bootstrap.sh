#!/usr/bin/env bash
# METARDU Azure VM bootstrap (Ubuntu 24.04 LTS).
#
# Idempotent: safe to re-run. It installs Docker, prepares /opt/metardu,
# restores the archived database into the stack's own Postgres volume, and
# starts the compose stack. It never deletes an existing database volume and
# never overwrites an existing .env.
#
# Expected payload in /opt/metardu/release (transferred before running):
#   db_*.sql.gz      pg_dump plain SQL, gzip
#   roles_*.sql      pg_dumpall --roles-only
#   uploads_*.tar.gz uploads volume archive
#   .env             production environment (never committed)
#   images.tar.gz    docker save of the exact running images
#   compose files    docker-compose.yml + the Dockerfiles it references
set -euo pipefail

APP_DIR=/opt/metardu
RELEASE_DIR=$APP_DIR/release
COMPOSE="docker compose --env-file $APP_DIR/.env -f $APP_DIR/docker-compose.yml"

log() { printf '[bootstrap] %s\n' "$*"; }
die() { printf '[bootstrap] ERROR: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root (sudo $0)"

# --- 1. Docker -------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
  log "installing Docker Engine"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  log "Docker already present: $(docker --version)"
fi
systemctl enable --now docker

# --- 2. Layout -------------------------------------------------------------
mkdir -p "$APP_DIR" "$RELEASE_DIR"
chmod 700 "$APP_DIR"
[[ -f $APP_DIR/.env ]] || cp "$RELEASE_DIR/.env" "$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"
for f in docker-compose.yml Dockerfile Dockerfile.collaboration Dockerfile.ntrip Dockerfile.backup; do
  if [[ -f $RELEASE_DIR/$f && ! -f $APP_DIR/$f ]]; then cp "$RELEASE_DIR/$f" "$APP_DIR/$f"; fi
done

# --- 3. Images -------------------------------------------------------------
if [[ -f $RELEASE_DIR/images.tar.gz ]]; then
  log "loading images from the source host"
  gunzip -c "$RELEASE_DIR/images.tar.gz" | docker load
else
  log "no images archive; the stack will build from source"
fi

# --- 4. Data ---------------------------------------------------------------
cd "$APP_DIR"
log "starting postgres and redis"
$COMPOSE up -d metardu-postgres metardu-redis

log "waiting for postgres"
for i in $(seq 1 60); do
  if docker exec metardu-postgres pg_isready -U metardu -d metardu >/dev/null 2>&1; then break; fi
  sleep 2
done
docker exec metardu-postgres pg_isready -U metardu -d metardu >/dev/null || die "postgres did not become ready"

LEDGER=$(docker exec metardu-postgres psql -U metardu -d metardu -At -c \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='schema_migrations';" 2>/dev/null || echo 0)

if [[ "$LEDGER" == "1" ]]; then
  log "database already restored (schema_migrations present); skipping restore"
else
  DB_DUMP=$(ls -1 "$RELEASE_DIR"/db_*.sql.gz | head -1)
  ROLES_DUMP=$(ls -1 "$RELEASE_DIR"/roles_*.sql | head -1)
  [[ -n ${DB_DUMP:-} ]] || die "no db_*.sql.gz in $RELEASE_DIR"

  log "restoring cluster roles"
  # The metardu role already exists (created by the image); that single error is expected.
  docker cp "$ROLES_DUMP" metardu-postgres:/tmp/roles.sql
  docker exec metardu-postgres psql -U metardu -d metardu -q -f /tmp/roles.sql 2>&1 \
    | grep -v 'role "metardu" already exists' || true
  docker exec metardu-postgres rm -f /tmp/roles.sql

  log "resetting empty database for a clean restore"
  docker exec metardu-postgres psql -U metardu -d postgres -v ON_ERROR_STOP=1 -q \
    -c "DROP DATABASE IF EXISTS metardu WITH (FORCE);" \
    -c "CREATE DATABASE metardu OWNER metardu;"

  log "restoring database from $(basename "$DB_DUMP")"
  docker cp "$DB_DUMP" metardu-postgres:/tmp/db.sql.gz
  docker exec metardu-postgres sh -lc \
    'gunzip -c /tmp/db.sql.gz | psql -U metardu -d metardu -v ON_ERROR_STOP=1 -q'
  docker exec metardu-postgres rm -f /tmp/db.sql.gz

  COUNT=$(docker exec metardu-postgres psql -U metardu -d metardu -At -c 'SELECT count(*) FROM schema_migrations;')
  log "restored ledger rows: $COUNT"
fi

# --- 5. Uploads ------------------------------------------------------------
UPLOADS_DUMP=$(ls -1 "$RELEASE_DIR"/uploads_*.tar.gz 2>/dev/null | head -1 || true)
if [[ -n ${UPLOADS_DUMP:-} ]]; then
  EXISTING=$(docker run --rm -v metardu_uploads_data:/u:ro alpine sh -lc 'find /u -type f | wc -l' 2>/dev/null || echo 0)
  if [[ "$EXISTING" == "0" ]]; then
    log "restoring uploads volume"
    docker run --rm -v metardu_uploads_data:/u -v "$RELEASE_DIR:/in:ro" alpine \
      sh -lc "tar -xzf /in/$(basename "$UPLOADS_DUMP") -C /u"
  else
    log "uploads volume already populated ($EXISTING files); skipping"
  fi
fi

# --- 6. Stack --------------------------------------------------------------
log "starting the full stack"
$COMPOSE up -d
log "done. Verify with: cd $APP_DIR && $COMPOSE ps"
