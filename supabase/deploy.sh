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
# Apple로 로그인한 계정을 지울 때 쓰는 열쇠(선택). .env와 같은 폴더의 AuthKey_<키 ID>.p8 파일이다.
APPLE_TEAM=$(value APPLE_TEAM_ID)
# 푸시(APNs) 키는 Expo에 올려 두고 여기서는 쓰지 않는다. APPLE_KEY_ID는 예전 이름이다.
APPLE_KEY=$(value APPLE_KEY_ID_FOR_SIGN_IN); APPLE_KEY=${APPLE_KEY:-$(value APPLE_KEY_ID)}
APPLE_FILE=$(dirname "$(readlink .env || echo .env)")/AuthKey_$APPLE_KEY.p8
[ -n "$REF" ] && [ -n "$SUPABASE_DB_PASSWORD" ] && [ -n "$OPENAI" ] && [ -n "$DISCORD" ] || { echo ".env 값을 확인하세요."; exit 1; }

# 비밀값은 명령줄 인자로 넘기지 않고, 끝나면 지우는 임시 파일로만 넘긴다.
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
CRON=$(openssl rand -hex 24)
printf 'OPENAI_API=%s\nCRON_SECRET=%s\nDISCORD_WEBHOOK=%s\nREVIEW_PAGE=%s\n' "$OPENAI" "$CRON" "$DISCORD" "$REVIEW_PAGE" > "$TMP/secrets.env"
if [ -n "$APPLE_KEY" ]; then
  [ -n "$APPLE_TEAM" ] && [ -f "$APPLE_FILE" ] || { echo "APPLE_TEAM_ID와 $APPLE_FILE 파일을 확인하세요."; exit 1; }
  printf 'APPLE_TEAM_ID=%s\nAPPLE_KEY_ID=%s\nAPPLE_PRIVATE_KEY="%s"\n' "$APPLE_TEAM" "$APPLE_KEY" \
    "$(awk '{printf "%s\\n", $0}' "$APPLE_FILE")" >> "$TMP/secrets.env"
elif [ -n "$APPLE_TEAM" ]; then
  echo ".env에 APPLE_TEAM_ID는 있는데 APPLE_KEY_ID_FOR_SIGN_IN이 없습니다."; exit 1
else
  echo "Apple 열쇠가 없어, Apple 계정 연결은 이용자가 직접 끊도록 안내합니다."
fi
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
