# 툭! (Took!)

앞 사람의 그림을 보고 짐작해서 다시 그리고, 마지막 사람이 제시어를 맞히는 릴레이 게임. 그룹마다 그림 대결, 4초 챌린지, 라이어 게임도 켤 수 있다.

- 기획과 규칙: [docs/PRD.md](docs/PRD.md)
- 새 게임 3종, 툭AI, 공유 카드: [docs/GAMES.md](docs/GAMES.md)
- 하단 탭, 친구, 스토리, 마이 페이지, 공지 올리기: [docs/SOCIAL.md](docs/SOCIAL.md)
- 다섯 언어와 지역 시간: [docs/I18N.md](docs/I18N.md)
- 서버: `supabase/` (DB 스키마, API 함수, 예약 작업)
- 앱: `mobile/` (Expo). 로그인, 그룹, 그리기와 맞히기, 결과, 홈 위젯
- 웹: `web/` (이용약관, 개인정보처리방침, 제시어 검수). GitHub Pages로 연다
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

로컬에서 예약 작업까지 돌리려면 Vault에 `took_api_url`(`http://kong:8000/functions/v1/api`)과 `took_cron_secret`(위의 값)을 넣는다. 제시어 생성과 툭AI까지 하려면 `supabase/functions/.env`에 `OPENAI_API`도 넣는다. 새 게임의 제시어 알림은 `DISCORD_WEBHOOK`과 `REVIEW_PAGE`(검수 페이지 주소)로 보낸다.

## 앱 실행

위젯과 푸시 때문에 Expo Go로는 실행할 수 없고 개발 빌드가 필요하다. `ios/`와 `android/`는 자동으로 만들어지므로 직접 고치지 않는다.

```bash
cd mobile
npm install
cp .env.example .env.local   # 서버 주소와 공개 키(publishable key)를 넣는다
npx expo run:ios      # 또는 npx expo run:android
```

로컬 서버(`supabase status`의 주소와 키)를 쓰는 개발 빌드에는 이름만으로 들어가는 테스트 로그인이 보인다. Android 에뮬레이터는 `adb reverse tcp:56321 tcp:56321`을 한 번 실행해야 로컬 서버에 닿는다. 구글·카카오·애플 로그인은 Supabase와 각 회사 콘솔 설정이 끝나야 동작한다.

초대 링크는 `https://www.yoy0z-maps.com/apps/took/invite/<코드>?lang=<언어>`다. 미리보기 카드와 페이지는 블로그 저장소의 `src/app/apps/took/invite`에 있다. 앱이 있는 iPhone은 링크를 누르면 앱이 바로 열리고(블로그의 `public/.well-known/apple-app-site-association`과 `app.json`의 `associatedDomains`), 카카오톡처럼 앱 안의 브라우저로 열리면 페이지의 버튼이 `took://join?code=<코드>`로 연다. Android는 아직 버튼으로만 열린다.

푸시는 Expo 프로젝트 `@yoy0z-maps/took`(ID는 `app.json`)을 거쳐 보낸다. 실제로 받으려면 푸시 키를 한 번 올려야 한다.

1. `mobile`에서 `npx eas-cli credentials -p ios`를 실행하고 Apple 계정으로 로그인한다.
2. `Push Notifications` > `Set up your project to use Push Notifications` > `Took`을 고르고, 새 키를 만들겠다고 답한다. 직접 만든 `.p8` 키가 있으면 아니라고 답하고 파일 경로, 키 ID, 팀 ID를 넣는다.
3. Android는 Firebase 프로젝트의 `google-services.json`을 앱에 넣고, FCM V1 서비스 계정 키를 Expo에 올린다.

이 키들은 git에 넣지 않는다.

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

루트의 `.env`에 `OPENAI_API`와 `DISCORD_WEBHOOK`이 있어야 한다. 둘 다 비밀 값이므로 git에 넣지 않는다.

웹 페이지는 저장소 Settings의 Pages에서 Source를 GitHub Actions로 바꿔 두면 `web/`이 바뀔 때 배포된다. 약관과 개인정보처리방침은 초안이므로 `[ ]`로 표시한 곳을 채우고 확인을 받은 뒤 출시한다.

## 매주 제시어 운영

릴레이의 제시어도 새 게임처럼 디스코드 알림의 링크에서 다섯 언어를 한 번에 검수한다([docs/I18N.md](docs/I18N.md)). 승인하면 바로 순번이 붙는다.

매주 월요일 10:00에 OpenAI로 7개가 자동 생성되고, 언어별 표현이 준비되면 검수 알림이 온다(OpenAI 요금 발생). 며칠 치가 남았는지는 SQL Editor에서 `select * from prompt_stock;`으로 본다.

출시일이 정해지면 `update app_settings set first_prompt_date = '출시일';`로 1번 제시어의 날짜를 바꾼다.

## 아직 없는 것

실제 소셜 로그인 확인, Expo 프로젝트와 푸시 키, 앱이 닫혀 있을 때의 위젯 갱신, 가입 코드 시도 횟수 제한, 차단, 릴레이 그림 신고, 신고한 그림 자동으로 숨기기.
