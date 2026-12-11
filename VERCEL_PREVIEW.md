# Vercel 공개 조회 화면

Vercel에서는 임시 고객 또는 관리자 계정으로 로그인해 공고 사본을 조회합니다. 검색·필터·캘린더·상세 조회를 사용할 수 있습니다. 개인 조건·관심 목록·수집 이력은 제외하고 저장·수집 요청과 관리 API는 차단합니다. DB 원본, `.env`, API 키, 원본 수집 파일과 소스맵은 배포하지 않습니다.

## 임시 계정 관리

로컬 앱의 관리자 계정은 **데이터 연결 현황**에서 갱신을 실행할 수 있습니다. Vercel의 관리자 계정은 **데이터 연결 현황 → 전체 데이터 갱신**으로 클라우드 수집 작업을 실행할 수 있습니다. 고객 계정은 공고·일정·상세 결과를 조회할 수 있습니다.

계정 교체는 `npm run accounts:create`를 실행한 뒤 새 공개 검증 키만 커밋하고 배포합니다. 비밀번호는 로컬 `data/temporary-admin-*.txt`와 `data/temporary-client-*.txt`에서 각각 확인합니다. 생성된 고강도 비밀번호는 로그인에 필요한 키이며 링크·커밋·출력 로그에 포함하지 않습니다. 새 계정을 배포하면 교체 전 세션도 만료됩니다. Git 저장소에 있는 공개 공고 사본의 접근 권한은 Git 설정을 따릅니다.

## 카카오 로그인

카카오 계정이 있는 사람은 누구나 **카카오 로그인**으로 들어와 고객 계정과 같은 조회 권한을 받습니다. 관리자 기능은 기존 관리자 계정으로만 사용합니다. 청약모아는 카카오 회원번호와 닉네임만 받으며, 카카오 비밀번호는 카카오 화면에서만 입력합니다. 로그인 세션은 7일 동안 유지됩니다.

1. [Kakao Developers](https://developers.kakao.com)에서 애플리케이션을 만들고 **카카오 로그인 → 사용 설정**을 ON으로 켭니다.
2. **플랫폼 → Web**에 운영 도메인을, **Redirect URI**에 `https://<운영 도메인>/api/auth/kakao/callback`을 등록합니다. 로컬에서 시험할 때는 `http://localhost:4310/api/auth/kakao/callback`도 추가합니다.
3. **동의항목**에서 닉네임을 필수 동의로 설정합니다.
4. Vercel 프로젝트 **Settings → Environment Variables**에 다음 값을 넣고 다시 배포합니다.
   - `KAKAO_REST_API_KEY`: 앱 키의 REST API 키
   - `KAKAO_CLIENT_SECRET`: 카카오 로그인 → 보안의 Client Secret
   - `SESSION_SECRET`: 32자 이상의 무작위 문자열(예: `openssl rand -base64 48`). 바꾸면 기존 카카오 세션이 모두 만료됩니다.
   - `KAKAO_REDIRECT_URI`(선택): 요청 도메인 대신 고정할 콜백 주소

세 값(`KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `SESSION_SECRET`)이 모두 있을 때만 로그인 화면에 카카오 버튼이 나타납니다.

## 카카오톡 공유

공고 상세의 **카카오톡 공유**로 가족·지인에게 공고를 보낼 수 있습니다. 받은 사람이 링크(`/?notice=<공고 id>`)를 열면 로그인 후 해당 공고 상세가 열립니다. 키가 없어도 **공고 공유하기** 버튼은 휴대폰 공유 창(없으면 링크 복사)으로 동작합니다.

1. Kakao Developers 앱의 **앱 키**에서 **JavaScript 키**를 확인하고, 같은 화면의 **JavaScript SDK 도메인**에 운영 주소(`https://<운영 도메인>`)를 추가합니다.
2. **제품 링크 관리 → 웹 도메인**에도 운영 주소를 등록합니다. 메시지의 링크가 이 도메인이어야 열립니다.
3. Vercel **Settings → Environment Variables**에 `KAKAO_JAVASCRIPT_KEY`(JavaScript 키)를 넣고 다시 배포합니다.

JavaScript 키는 브라우저에 공개되는 값이며, 키가 있을 때만 화면에 카카오 SDK(t1.kakaocdn.net, SRI 고정)와 공유 창을 허용합니다.

## 새 공고 휴대폰 알림

매일 공고 수집(GitHub Actions)이 새 공개 사본을 발행하면, 직전 사본에 없던 접수 예정·접수 중 공고를 골라 알림을 켠 휴대폰에 보냅니다. 발행 커밋의 Vercel 배포가 끝난 뒤(최대 6분 대기) 보내므로 알림을 누르면 새 공고가 보입니다. 알림 설정이 없거나 발송이 실패해도 공고 발행은 그대로 진행됩니다.

- **Android**: Chrome에서 헤더의 **새 공고 알림**을 눌러 켭니다. 홈 화면에 설치하면 앱 알림처럼 표시됩니다.
- **iPhone·iPad(iOS 16.4 이상)**: Safari **공유 → 홈 화면에 추가** 후, 홈 화면 아이콘으로 연 앱에서 **새 공고 알림**을 켭니다. Safari 탭에서는 켤 수 없습니다.

저장하는 정보는 브라우저가 만든 알림 주소(구독 정보)뿐이며, 알림을 끄거나 주소가 만료되면 삭제합니다.

### 설정

1. 로컬에서 `npm run push:keys`를 실행합니다. 키는 Git 제외 경로 `data/vapid-keys.txt`에만 저장되며 화면에 비공개 키를 출력하지 않습니다.
2. Vercel 프로젝트 **Storage**에서 **Upstash for Redis**(Marketplace)를 만들어 이 프로젝트에 연결합니다. `KV_REST_API_URL`·`KV_REST_API_TOKEN` 환경변수가 자동으로 추가됩니다(`UPSTASH_REDIS_REST_URL`·`UPSTASH_REDIS_REST_TOKEN` 이름도 인식합니다).
3. Vercel **Settings → Environment Variables**에 `VAPID_PUBLIC_KEY`를 넣고 다시 배포합니다. 비공개 키는 Vercel에 넣지 않습니다.
4. GitHub 저장소 **Settings → Secrets and variables → Actions**에 `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`을 등록합니다. 저장소 값은 Vercel의 Upstash 환경변수 화면에서 복사합니다.

설정 후 휴대폰에서 알림을 켠 다음, GitHub **Actions → Send test push notification → Run workflow**로 테스트 알림을 보낼 수 있습니다. 알림을 켠 기기가 없거나 전달에 실패하면 실행이 실패로 표시됩니다.

공개키와 저장소가 모두 연결된 배포에서만 헤더에 **새 공고 알림** 버튼이 나타납니다. 키를 바꾸면 기존 구독은 더 이상 받을 수 없으므로 사용자가 알림을 다시 켜야 합니다.

## 휴대폰에 설치

- **Android**에서 공개 HTTPS 주소를 Chrome으로 엽니다. 화면의 **앱 설치 안내**를 누르거나 Chrome 메뉴에서 **홈 화면에 추가** 또는 **앱 설치**를 선택합니다.
- **iPhone·iPad**에서 공개 주소를 Safari로 엽니다. **공유 → 홈 화면에 추가 → 추가**를 선택합니다.

홈 화면의 청약모아 아이콘을 누르면 앱 창으로 열립니다. 화면 파일만 기기에 저장하며 공고 조회에는 인터넷 연결이 필요합니다.

## Git 자동 배포

`vercel.json`의 `npm run build:vercel`이 Build Output API 패키지를 만듭니다. 로컬 SQLite 없이 `apps/api/snapshots/public-notices.snapshot.json`의 검증된 공개 사본을 사용합니다. 이 사본은 공개 Git 저장소에도 포함됩니다.

`PREVIEW_AUTH_HASH`와 `PREVIEW_HOURS`는 Vercel 공개 배포에서 사용하지 않습니다. 임시 계정은 생성 후 1년, 로그인 세션은 최대 8시간 동안 유효합니다. 기존 `data/vercel-preview-access.txt`의 인증 정보도 공개 배포에서는 사용하지 않습니다. Vercel 계정 자체의 Deployment Protection은 별도 설정이며 이 코드에서 변경하지 않습니다.

`main`에 병합하면 연결된 Vercel 프로젝트의 운영 주소에 자동 배포됩니다. CI에서도 인증 환경변수 없이 배포 패키지를 검사합니다.

## 매일 오전 8시 37분 자동 갱신 (GitHub Actions, 기본)

`.github/workflows/daily-refresh.yml`이 매일 **오전 8시 37분 한국시간(UTC 23:37)**에 `npm run data:cloud`를 실행합니다. 직전 공개 사본에서 시작해 청약홈·LH·마이홈·서울 청년안심주택·SH/GH를 수집하고, 검증을 통과하면 공개 사본 파일만 `main`에 커밋합니다. Vercel이 그 커밋을 자동 배포합니다. GitHub 예약 실행은 부하에 따라 늦게 시작되거나 건너뛰어질 수 있어 혼잡한 정각(특히 UTC 00시)을 피했습니다. 실제로 5~23시간 밀린 적이 있어 오전 10시 7분·낮 12시 17분·오후 3시 47분(한국시간)에 예비 예약을 둡니다. 예비 예약은 최신 `main`의 사본이 오늘 이미 발행됐으면 설치 전에 끝나고, 앞선 실행이 실패하거나 아직 시작되지 않았으면 수집합니다. 정확한 시각이 필요하면 **Run workflow**로 직접 실행합니다. 저장소 시크릿 `IH_SERVICE_KEY`가 있으면 인천도시공사 공고도 함께 수집하며, 실패해도 다른 출처 발행은 계속합니다.

1. GitHub 저장소 **Settings → Secrets and variables → Actions**에 `APPLYHOME_SERVICE_KEY`, `LH_SERVICE_KEY`, `MYHOME_SERVICE_KEY`를 등록합니다. 청약홈 결과 API(15098905) 승인이 있으면 `APPLYHOME_RESULTS_SERVICE_KEY`도 등록합니다. 없으면 경쟁률 조회만 건너뜁니다.
2. 발행에는 저장소 기본 토큰(`GITHUB_TOKEN`, contents 쓰기)을 사용하므로 별도 토큰이 필요 없습니다.
3. **Actions → Daily housing data refresh → Run workflow**로 즉시 실행해 확인할 수 있습니다.

운영 사이트 관리 화면의 **전체 데이터 갱신** 버튼은 아래 Render 작업을 호출하므로 Render를 설정하지 않으면 비활성으로 표시됩니다. Render와 GitHub Actions를 동시에 운영하면 같은 사본을 두 곳에서 발행해 한쪽이 HTTP 409로 실패합니다. 하나만 사용하세요.

## 클라우드 공고 갱신 (Render, 선택)

Render에서 이 저장소의 `main` 브랜치와 [Render Blueprint](https://render.com/docs/infrastructure-as-code) 파일 `render.yaml`로 수집 서비스를 생성합니다. 수집 작업은 Render에서 실행 시간에 따라 과금됩니다. 템플릿은 매일 **오전 9시 한국시간(UTC 00시)**에도 같은 명령을 실행합니다.

1. Render의 수집 서비스에 `APPLYHOME_SERVICE_KEY`, `LH_SERVICE_KEY`, `MYHOME_SERVICE_KEY`를 설정합니다. 청약홈 결과 API(15098905) 승인이 있으면 `APPLYHOME_RESULTS_SERVICE_KEY`도 설정합니다. 없으면 경쟁률 조회만 건너뜁니다. LH 키에 마이홈 서비스 승인도 있으면 같은 키를 쓸 수 있습니다. 같은 서비스에 이 저장소의 Contents 쓰기 권한을 가진 `GITHUB_PUBLISH_TOKEN`을 설정합니다.
2. Vercel 운영 프로젝트의 환경에 Render 서비스 ID인 `RENDER_REFRESH_SERVICE_ID`와 Render 작업 조회·생성이 가능한 `RENDER_REFRESH_API_KEY`를 설정하고 재배포합니다.
3. 운영 사이트의 **데이터 현황 → 전체 데이터 갱신**을 눌러 실행합니다. 작업 상태는 관리 화면에서 확인하고, 실패 상세는 Render 작업 로그에서 확인합니다.

클라우드 수집은 GitHub에 발행된 직전 공개 사본에서 시작합니다. 청약홈·LH·마이홈·서울 청년안심주택·SH/GH와 주택형별 공급 정보, 청약홈 APT 결과(키가 있을 때)를 수집합니다. 인천도시공사 직접 API는 제외합니다. 필수 API와 가격·결과 검증이 성공하면 공개 사본만 GitHub에 반영하고 Vercel이 자동 배포합니다. 다른 작업이 공개 사본을 먼저 발행한 경우 GitHub가 이전 사본을 기준으로 한 변경을 거부합니다.

## PC에서 공고 갱신

운영 일일 갱신은 **매일 오전 8시 한국시간(UTC 23시)**에 시작하도록 수집 전용 PC 또는 서버에 등록합니다. 청약홈 분양·가격·APT 결과, LH, 마이홈 공고와 SH·GH 게시판을 한 번 조회합니다. 필수 API와 가격·결과 검증을 통과하면 공개 사본만 `main`에 푸시합니다. 화면 반영 시각은 수집과 Vercel 빌드가 끝나는 시각입니다. 인천도시공사 직접 API는 일일 갱신에서 제외합니다.

수집 전용 `main` 체크아웃에 Node.js 22 이상과 Git을 설치하고 `npm ci`를 실행합니다. 로컬 `.env`에 `APPLYHOME_SERVICE_KEY`, `LH_SERVICE_KEY`, `MYHOME_SERVICE_KEY`, `APPLYHOME_RESULTS_SERVICE_KEY`를 설정합니다. LH 인증키에 마이홈 서비스 승인도 있으면 마이홈 키를 공유할 수 있습니다. 예약을 실행하는 OS 계정의 Git 자격 증명과 커밋 작성자 설정으로 `origin/main`에 푸시할 수 있어야 합니다. `.env`와 수집 DB는 이 계정의 저장소에 보관합니다.

- **Windows**에서 수집 체크아웃 루트에서 PowerShell로 `.\scripts\install-daily-refresh.ps1`을 실행합니다. 작업 스케줄러의 **CheongyakMoa Daily Refresh**에 등록되며, 해당 Windows 계정에 로그인된 상태에서 실행됩니다.
- **Linux**에서는 cron 시간대를 UTC로 설정하고 `0 23 * * * /절대경로/node /수집체크아웃/scripts/publish-daily-data.mjs`를 수집 계정에 등록합니다. Git을 찾을 수 있도록 예약 작업의 `PATH`를 설정합니다.

예약 결과는 `data/daily-refresh.log`, 수집 검증은 `data/refresh-report.json`에서 확인합니다. 중단 뒤 잠금 파일이 남았다면 수집 프로세스가 종료된 것을 확인한 다음 `data/daily-refresh.lock`을 삭제합니다. 푸시에만 실패한 경우 다음 실행에서 대기 중인 사본 커밋을 재시도합니다. 다른 커밋과 충돌한 경우 로그에서 확인할 수 있습니다.

수동 갱신은 관리자 앱의 **데이터 연결 현황 → 전체 데이터 갱신**에서 실행합니다. 예약 작업 없이 앱을 켜 둔 동안 수집할 수 있습니다. 같은 버튼으로 운영에 발행하려면 위와 같이 수집 전용 `main` 체크아웃과 Git 자격 증명을 준비하고 로컬 `.env`에 `PUBLISH_DATA_ON_REFRESH=1`을 설정한 뒤 앱을 다시 시작합니다. 검증에 실패하면 아래 상태 메시지와 `data/daily-refresh.log`를 확인할 수 있습니다. 운영 공유 화면은 공개 사본을 조회합니다.

파일로 확인하려면 수집 후 `npm.cmd run snapshot:preview`를 실행해 생성된 사본을 검토·커밋·푸시할 수 있습니다. 화면에는 사본 생성 시각을 표시하며, 접수 상태는 조회 시점의 한국 날짜로 다시 계산합니다.

## PC에서 수동 배포

프로젝트 루트에서 다음 명령을 실행합니다. 이 경로도 계정 로그인과 공고 조회를 제공하는 패키지를 만듭니다.

```powershell
npm.cmd run preview:vercel
npx.cmd vercel deploy --prebuilt --prod --scope kiminwoos-projects
```

프로젝트 연결 정보는 보존하며 `.vercel/output`만 갱신합니다. 허용한 화면 파일과 공고 API만 단일 함수로 제공합니다. 유료 기능은 활성화하지 않으며 사용량은 본인의 Vercel 요금제에 따릅니다.

## 로컬 개발과 운영 범위

로컬 개발은 `npm.cmd run dev`와 `http://127.0.0.1:4310`을 사용합니다. 별도 `npm.cmd run preview`의 로컬 보호 화면은 기존 비밀번호·만료 정책을 유지합니다.

로그인·개인별 추천·관심 저장·자동 수집을 외부에서 운영하려면 사용자 인증과 권한 분리, 외부 영구 DB, 별도 수집 작업 환경이 필요합니다. 현재 Vercel 배포는 공개 공고 조회 전용입니다.
