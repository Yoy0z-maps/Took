# FastAPI로 확장하는 방법

지금 서버는 Supabase Edge Function 하나(`supabase/functions/api`)다. 이 문서는 나중에 API를 FastAPI로 옮기는 순서를 적는다. 로그인, DB, 그림 저장소는 계속 Supabase를 쓴다.

## 언제 옮기나

FastAPI로 옮기면 서버를 직접 배포하고 운영해야 한다. 아래 중 하나가 실제로 생겼을 때가 적당하다.

- Edge Function의 실행 시간이나 메모리 제한에 걸리는 작업이 생겼다.
- 이미지 처리나 추천처럼 Python 라이브러리가 필요하다.
- FastAPI 운영 경험을 쌓는 것이 목표다.

## 무엇이 바뀌고 무엇이 그대로인가

| 부분 | 지금 | 옮긴 뒤 |
|---|---|---|
| 앱이 부르는 주소 | `<프로젝트>.supabase.co/functions/v1/api/v1/...` | `<새 서버>/api/v1/...` |
| API 경로와 응답 | `/api/v1` 아래 16개 경로 | 그대로 |
| 로그인 | Supabase Auth | 그대로. FastAPI는 토큰 서명만 확인 |
| DB와 스키마 | `supabase/migrations` | 그대로. 스키마는 계속 여기서만 바꾼다 |
| 그림 저장 | 비공개 버킷 `drawings` | 그대로 |
| 예약 작업 | `pg_cron`이 함수를 호출 | `pg_cron`이 FastAPI를 호출 |
| 게임 규칙 | TypeScript | Python |

앱은 서버 주소를 설정값 하나(`API_BASE_URL`)로 둔다. 앱이 테이블을 직접 읽지 않으므로 이 값만 바꾸면 된다.

## 출발점: `backend/`

`backend/`에 처음 만든 FastAPI 구현이 남아 있다. 같은 경로와 같은 게임 규칙으로 만들었고, 2026-12-28 기준 자체 테스트 47개를 통과했다. 다만 그 테스트는 자기 스키마에서 돌린 것이므로, Supabase 스키마에 붙이려면 아래를 고쳐야 한다.

| 항목 | `backend/`의 현재 상태 | 고칠 내용 |
|---|---|---|
| 스키마 관리 | Alembic이 테이블을 만든다 | Alembic을 지운다. 모델은 `supabase/migrations`에 맞추기만 한다 |
| `prompts.normalized` | 코드가 값을 넣는다 | DB가 계산하는 컬럼이므로 모델에서 `Computed`로 바꾸고 값을 넣지 않는다 |
| `prompts.aliases`, `rounds.aliases` | jsonb | `text[]`이므로 `ARRAY(Text)`로 바꾼다 |
| 1번 제시어 날짜 | 설정 `first_prompt_date` | `app_settings` 테이블에서 읽는다 |
| 그림 저장 | 로컬 폴더(`services/storage.py`) | Supabase Storage의 `drawings` 버킷. 파일 이름은 `<image_key>.png`, `<image_key>.blurred.png` |
| 흐린 그림 | 원본 크기로 다시 키운 PNG | 24px PNG로 저장하고 앱이 키운다 |
| 업로드 형식 | PNG, JPEG, WEBP | PNG만 |
| 요청 형식 오류 | FastAPI 기본 422 형식 | `{"error": {"code": "VALIDATION_ERROR", ...}}` |
| 예약 작업 | 별도 스케줄러 프로세스 | 아래 내부 경로 두 개를 만들고 스케줄러는 지운다 |
| 제시어 검수 | CLI | Supabase 화면과 `publish_prompts()`를 그대로 쓰고 CLI는 지운다 |

Supabase로 옮긴 뒤 바뀐 규칙은 `backend/`에 반영되지 않는다. 옮길 때는 `supabase/functions/api/domain`과 `services`를 기준으로 비교한다.

## 옮기는 순서

### 1. DB에 연결한다

Supabase 화면의 Connect에서 **Session pooler** 주소를 받아 드라이버만 바꾼다.

```text
TOOK_DATABASE_URL=postgresql+asyncpg://postgres.<ref>:<비밀번호>@<pooler 주소>:5432/postgres
```

- 직접 연결 주소는 IPv6 전용이라 IPv4만 되는 서버에서는 접속할 수 없다.
- Transaction pooler(6543)를 쓰면 asyncpg의 prepared statement 캐시를 꺼야 한다. 서버를 계속 켜 두는 FastAPI에는 Session pooler가 맞다.
- 모든 테이블은 RLS가 켜져 있고 정책이 없다. 서버는 테이블 소유자인 `postgres`로 접속하므로 읽고 쓸 수 있다. 권한 확인은 지금처럼 서버 코드가 맡는다.

### 2. 로그인 토큰을 확인한다

`backend/app/core/security.py`가 이미 `SUPABASE_PROJECT_URL`로 공개 서명 키(JWKS)를 받아 서명, 발급자, 대상, 만료를 확인한다. 고칠 것은 없고, `TOOK_JWT_SECRET`은 비워 둔다.

### 3. 내부 경로를 만든다

두 경로 모두 `x-cron-secret` 헤더가 서버의 `CRON_SECRET`과 다르면 404로 응답한다.

| 경로 | 할 일 |
|---|---|
| `POST /api/internal/open-rounds` | 공개 시각이 지난 그룹의 라운드를 연다. 응답은 `{"opened": n}` |
| `POST /api/internal/generate-prompts` | 제시어 7개를 만들어 PENDING으로 넣는다. 응답은 `{"created": 7}` |

### 4. 같은 테스트로 확인한다

`supabase/functions/tests/game_test.ts`는 HTTP 요청으로 게임을 진행하므로 시나리오를 그대로 옮길 수 있다. 특히 동시 가입, 동시 제출, 예약 작업 동시 실행, 위젯에서 원본이 새지 않는지를 확인한다.

### 5. 트래픽을 옮긴다

두 서버가 같은 DB를 쓰고 같은 그룹 행을 `FOR UPDATE`로 잠그므로 잠시 함께 켜 두어도 진행이 꼬이지 않는다. 단, FastAPI도 모든 변경 전에 그룹 행을 먼저 잠가야 한다.

1. FastAPI를 배포하고 테스트 계정으로 한 라운드를 끝까지 진행한다.
2. 새 앱 버전의 `API_BASE_URL`을 새 서버로 바꾼다.
3. 예약 작업의 주소를 바꾼다. `CRON_SECRET`은 같은 값을 새 서버에도 넣는다.

   ```sql
   select vault.update_secret(
     (select id from vault.secrets where name = 'took_api_url'),
     'https://<새 서버>/api'
   );
   ```

4. 예전 앱 버전이 남아 있는 동안 Edge Function을 켜 둔다. 요청이 없어지면 `supabase functions delete api`로 지운다.

문제가 생기면 2번과 3번의 주소를 되돌리면 된다. DB를 옮기지 않으므로 데이터를 되돌릴 일은 없다.

### 6. 규칙은 한쪽에만 둔다

옮기는 기간이 길어지면 두 언어의 규칙이 달라지기 쉽다. 이 기간에는 규칙을 바꾸지 말고, 끝나면 `supabase/functions/api`를 지운다. `supabase/migrations`는 계속 쓴다.
