#!/usr/bin/env bash
# Dev/test only: a minimal Supabase-compatible stack for automated browser tests
# when `supabase start` is unavailable. Requires: a running PostgreSQL 16
# (PGHOST/PGPORT, superuser "postgres"), Docker with the images
# supabase/gotrue and postgrest/postgrest, and Node.js.
#
# Usage: scripts/local-stack/start.sh   (prints the env vars for the app)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGHOST="${PGHOST:-127.0.0.1}"; PGPORT="${PGPORT:-54329}"; DB="${E2E_DB:-sp_e2e}"
SECRET="${JWT_SECRET:-local-dev-jwt-secret-at-least-32-characters-long}"
GOTRUE_IMAGE="${GOTRUE_IMAGE:-supabase/gotrue:v2.199.0}"
POSTGREST_IMAGE="${POSTGREST_IMAGE:-postgrest/postgrest:v16.6}"
PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U postgres -v ON_ERROR_STOP=1 -q)

docker rm -f sp-auth sp-rest >/dev/null 2>&1 || true
"${PSQL[@]}" -c "drop database if exists $DB with (force)" -c "create database $DB"
sed "s/current_database_placeholder/$DB/" "$HERE/bootstrap.sql" | "${PSQL[@]}" -d "$DB"

docker run -d --name sp-auth --network host \
  -e GOTRUE_API_HOST=127.0.0.1 -e PORT=54332 -e API_EXTERNAL_URL=http://localhost:54321/auth/v1 \
  -e GOTRUE_DB_DRIVER=postgres \
  -e "DATABASE_URL=postgres://supabase_auth_admin:auth-admin-dev-password@$PGHOST:$PGPORT/$DB?search_path=auth&sslmode=disable" \
  -e GOTRUE_SITE_URL=http://localhost:3000 -e GOTRUE_URI_ALLOW_LIST=http://localhost:3000/auth/confirm \
  -e GOTRUE_JWT_SECRET="$SECRET" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_PASSWORD_MIN_LENGTH=8 -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 \
  "$GOTRUE_IMAGE" >/dev/null

# Wait for GoTrue to create the auth schema, then apply our migrations.
for _ in $(seq 1 30); do
  curl -sf http://127.0.0.1:54332/health >/dev/null && break; sleep 1
done
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -d "$DB" -f "$f"; done

docker run -d --name sp-rest --network host \
  -e PGRST_DB_URI="postgres://authenticator:authenticator-dev-password@$PGHOST:$PGPORT/$DB" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$SECRET" \
  -e PGRST_SERVER_PORT=54331 -e PGRST_SERVER_HOST=127.0.0.1 "$POSTGREST_IMAGE" >/dev/null

pgrep -f "local-stack/gateway.mjs" >/dev/null || (nohup node "$HERE/gateway.mjs" >/tmp/sp-gateway.log 2>&1 &)
sleep 2
eval "$(JWT_SECRET="$SECRET" node "$HERE/make-keys.mjs")"
echo "NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321"
echo "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY"
# Local-only service key (signed with the dev JWT secret above, not a real key).
echo "SUPABASE_SECRET_KEY=$SERVICE_ROLE_KEY"
