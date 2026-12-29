# 툭! (Took!)

친구끼리 그림과 문장을 이어 전달하고, 마지막 사람이 제시어를 맞히는 릴레이 게임.

- 기획과 규칙: [docs/PRD.md](docs/PRD.md)
- 서버: `supabase/` (DB 스키마, API 함수, 예약 작업)
- 나중에 FastAPI로 옮기는 방법: [docs/FASTAPI.md](docs/FASTAPI.md)
- `backend/`: 지금은 쓰지 않는 FastAPI 구현. 확장할 때 출발점으로 쓴다

## 로컬 실행

Docker와 Supabase CLI가 필요하다.

```bash
supabase start
echo "CRON_SECRET=$(openssl rand -hex 24)" > supabase/functions/.env   # 처음 한 번
supabase functions serve --env-file supabase/functions/.env
curl http://127.0.0.1:56321/functions/v1/api/health
```

로컬에서 예약 작업까지 돌리려면 Vault에 `took_api_url`(`http://kong:8000/functions/v1/api`)과 `took_cron_secret`(위의 값)을 넣는다. 제시어 생성까지 하려면 `supabase/functions/.env`에 `OPENAI_API`도 넣는다.

## 테스트

`supabase start` 상태에서 실행한다. 별도 데이터베이스 `took_test`를 매번 새로 만들어 쓰므로 개발 데이터는 건드리지 않는다.

```bash
cd supabase/functions/tests
npx -y deno task test
```

`smoke.ts`는 실제 로그인, 저장소, 예약 작업까지 한 번에 확인한다. 필요한 환경 변수는 파일 맨 위에 있다.

## 배포

```bash
supabase login
./supabase/deploy.sh
```

## 매주 제시어 운영

매주 월요일 10:00에 OpenAI로 7개가 자동 생성된다(OpenAI 요금 발생). 검수는 Supabase 화면에서 한다.

1. Table Editor의 `prompts`에서 `PENDING`인 행의 `status`를 `APPROVED` 또는 `REJECTED`로 바꾼다.
2. SQL Editor에서 `select * from publish_prompts();`를 실행하면 순번이 붙고 배포된다.
3. `select * from prompt_stock;`으로 며칠 치가 남았는지 본다.

출시일이 정해지면 `update app_settings set first_prompt_date = '출시일';`로 1번 제시어의 날짜를 바꾼다.

## 아직 없는 것

모바일 앱과 위젯 화면, 푸시 실제 발송(지금은 `notification_outbox`에 쌓이기만 한다), 가입 코드 시도 횟수 제한, 신고·차단·계정 삭제.
