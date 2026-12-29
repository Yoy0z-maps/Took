#!/bin/bash
# 실제 Supabase 프로젝트에 스키마, 비밀값, 함수, 예약 작업을 배포한다. 다시 실행해도 된다.
# 먼저 `supabase login`이 되어 있어야 한다.
set -euo pipefail
cd "$(dirname "$0")/.."

value() { sed -nE "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | tail -1 | sed -E "s/[[:space:]]+$//; s/^([\"'])(.*)\1$/\2/"; }
URL=$(value SUPABASE_PROJECT_URL); URL=${URL%/}
REF=${URL#https://}; REF=${REF%%.*}
export SUPABASE_DB_PASSWORD; SUPABASE_DB_PASSWORD=$(value SUPABASE_DATABASE_PW)
OPENAI=$(value OPENAI_API)
DISCORD=$(value DISCORD_WEBHOOK)
# 제시어 검수 페이지. web/ 폴더를 GitHub Pages로 올린 주소다.
REVIEW_PAGE=https://yoy0z-maps.github.io/Took/review/
[ -n "$REF" ] && [ -n "$SUPABASE_DB_PASSWORD" ] && [ -n "$OPENAI" ] && [ -n "$DISCORD" ] || { echo ".env 값을 확인하세요."; exit 1; }

# 비밀값은 명령줄 인자로 넘기지 않고, 끝나면 지우는 임시 파일로만 넘긴다.
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
CRON=$(openssl rand -hex 24)
printf 'OPENAI_API=%s\nCRON_SECRET=%s\nDISCORD_WEBHOOK=%s\nREVIEW_PAGE=%s\n' "$OPENAI" "$CRON" "$DISCORD" "$REVIEW_PAGE" > "$TMP/secrets.env"
cat > "$TMP/vault.sql" <<SQL
delete from vault.secrets where name in ('took_api_url', 'took_cron_secret');
select vault.create_secret('$URL/functions/v1/api', 'took_api_url') is not null
   and vault.create_secret('$CRON', 'took_cron_secret') is not null as ok;
SQL

supabase link --project-ref "$REF"
supabase db push --remote                 # 적용할 목록을 보여주고 확인을 받는다
supabase secrets set --env-file "$TMP/secrets.env" --remote="$REF"
supabase functions deploy api --use-api --remote="$REF"
supabase db query --remote --file "$TMP/vault.sql"
curl -fsS "$URL/functions/v1/api/health"; echo
