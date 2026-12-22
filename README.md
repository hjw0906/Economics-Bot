# Poke Economy — Discord 경제 시스템 봇 & 통합 관리자 대시보드

단일 Discord 서버에서 운영하는 가상 경제 시스템입니다. 일반 이용자는 Discord 슬래시 명령어로 경제 활동을 하고, 관리자는 웹 대시보드에서 채팅 보상, 주식 시장, 상점, 미니 게임, 도박, 로그, 백업을 관리합니다.

- 화폐 이름은 **Poke**로 고정되어 있습니다(변경 기능 없음).
- 모든 경제 데이터는 **MongoDB Atlas**에 저장되며, 봇과 웹 대시보드는 **같은 Express 백엔드**를 사용합니다.
- 관리자 기능은 웹 대시보드에만 있으며, 관리자 전용 Discord 명령어는 존재하지 않습니다.
- 실제 금전 결제 기능은 없습니다. 모든 경제 활동은 가상의 게임 경제 안에서만 이루어집니다.
- 봇과 웹 대시보드는 **하나의 Node.js 서비스**로 배포됩니다(Render 무료 Web Service 1개). Next.js 대시보드는 정적 파일(`web/out`)로 빌드되어 Express가 함께 서빙합니다.

---

## 1. 주요 기능

### Discord 봇 (슬래시 명령어만 제공)

| 구분 | 명령어 | 설명 |
| --- | --- | --- |
| 기본 경제 | `/잔액` `/자산` `/랭킹` `/프로필` `/거래내역` | 잔액·전체 자산·서버 자산 순위·공개 프로필·최근 거래 내역 |
| 주식 | `/주식목록` `/주식정보` `/주식구매` `/주식판매` `/내주식` `/주식랭킹` | 가상 주식 시장(실제 금융시장과 무관) |
| 상점 | `/상점` `/구매` `/인벤토리` `/구매내역` | Poke로 상품 구매, 재고/인벤토리 관리 |
| 게임 | `/게임` `/게임기록` `/게임통계` | 숫자 맞히기, 랜덤 상자, 행운의 번호, 랜덤 보너스 |
| 도박 | `/도박` | 확률 기반 도박 + 도박 강화권(선택형, 60초 타임아웃/취소 시 미실행) |

- Embed, 버튼 페이지네이션, 선택 메뉴, 모달을 사용합니다.
- 채팅 보상: 메시지 작성 시 Poke 지급. 쿨다운, 추가 보상 확률/범위, 최소 길이, 제외 채널/역할, 활성화 여부를 대시보드에서 즉시 반영합니다. 봇·웹훅·시스템 메시지와 반복 도배 메시지는 지급하지 않습니다.
- 주식: 종목별 상승형/하락형/일반형, 변동 범위, 최소/최대 가격, 가격 변동 활성화 여부를 설정합니다. 가격이 갱신될 때마다 이전/새 가격을 기록합니다.
- 도박: 금액 입력 → 잔액 확인 → 강화권 사용 여부 선택 → (사용 시) 추가 비용 계산 및 잔액 검증 → 서버 측 암호학적 난수로 결과 확정. 잔액 확인·차감·정산이 하나의 트랜잭션으로 처리됩니다. 강화권은 고정 가격제/수수료 비율제를 지원하며 인벤토리에 저장되지 않습니다. 도박 전용 영구 이력 컬렉션은 만들지 않습니다(거래 내역과 관리자 로그에 정산 요약만 기록).

### 웹 관리자 대시보드 (모바일/PC 반응형)

- 로그인, 대시보드(통계 카드 + Recharts 유통량/지급·사용 그래프 + 최근 활동)
- 이용자 관리(검색·정렬·상세·Poke 지급/차감·주식/인벤토리/구매/게임/거래 내역)
- 채팅 보상 설정, 주식 관리(가격 변동 그래프 포함), 상점 관리, 게임 관리(통계·기록), 도박 관리(방식별 오버라이드·강화권 가격 정책)
- 로그 관리(검색, 날짜/작업 종류 필터, 변경 전/후 데이터 및 세션 식별자 확인)
- 설정·백업(비밀번호 변경, 시스템 설정, 수동/자동 백업, 다운로드/삭제)

### 데이터 안정성 · 보안

- Mongoose 트랜잭션(스냅샷 격리)으로 잔액 변경과 거래 기록을 원자적으로 처리합니다. 조건부 업데이트(`balance >= 금액`)로 동시 거래의 중복 지급/중복 차감을 막습니다.
- Discord 상호작용 ID/요청 키 기반 중복 요청 방지(고유 인덱스).
- 관리자 인증: 자체 아이디/비밀번호, bcrypt 해시, HttpOnly + Secure(프로덕션) + SameSite=Lax 쿠키, 요청별 CSRF 토큰 헤더 검증, 로그인 실패 횟수 제한(8회 실패 시 15분 잠금) 및 IP 속도 제한, 세션 만료(TTL 인덱스), 로그아웃, 비밀번호 변경.
- 관리자 계정은 시스템 전체에 **정확히 하나**만 존재하는 공용 계정이며, 로그인할 때마다 독립적인 세션 문서를 생성합니다. 한 사람이 로그아웃해도 다른 세션은 유지됩니다.
- MongoDB 연결 끊김 시 드라이버 자동 재연결, 최초 연결 실패 시 백오프 재시도, Discord 봇 로그인 실패 시 15초 간격 재시도.
- 모든 관리자 API는 서버 측에서 세션을 검증하며, 변경 요청(POST/PUT/PATCH/DELETE)은 CSRF 토큰이 없으면 403으로 차단됩니다.

---

## 2. 기술 스택

| 구분 | 사용 기술 |
| --- | --- |
| Backend | Node.js 20+, TypeScript, discord.js v14, Express.js, Mongoose |
| Frontend | Next.js (App Router, 정적 export), TypeScript, Tailwind CSS, Recharts, lucide-react |
| Database | MongoDB Atlas (M0 무료 클러스터), Mongoose ODM, 멀티 도큐먼트 트랜잭션 |
| Auth | 자체 아이디/비밀번호 로그인, bcryptjs, MongoDB 기반 세션, CSRF 토큰 |
| Hosting | Render 무료 Web Service 1개 (봇 + API + 대시보드 통합) |

---

## 3. 프로젝트 구조

```
.
├── package.json              # npm workspaces(server, web) 루트 스크립트
├── render.yaml               # Render Blueprint(무료 Web Service)
├── .env.example              # 환경변수 예시
├── server/                   # Express API + Discord 봇 + 서비스 로직
│   ├── scripts/hash-password.js
│   ├── tests/integration.test.ts
│   └── src/
│       ├── index.ts          # 서버 시작/종료 처리
│       ├── config/           # env, 상수(화폐 Poke 고정 등)
│       ├── database/         # 연결(재시도), 트랜잭션 헬퍼
│       ├── models/           # 16개 컬렉션 + 백업 컬렉션
│       ├── services/         # 경제 원장, 주식, 상점, 게임, 도박, 채팅 보상,
│       │                     #   인증, 로그, 대시보드, 백업, 스케줄러
│       ├── api/              # Express 앱, 미들웨어(인증/CSRF/속도제한/오류), 라우트
│       ├── bot/              # Discord 클라이언트, 이벤트, 슬래시 명령어, 자동완성
│       └── utils/            # 안전한 난수, 검증, 오류, 로거
└── web/                      # Next.js 관리자 대시보드
    ├── app/                  # 로그인(/), 대시보드 및 관리 페이지(정적 export)
    ├── components/           # UI 컴포넌트, 사이드바 셸, 토스트, 확인 대화상자
    ├── services/api.ts       # 쿠키/CSRF 포함 fetch 래퍼
    └── lib/                  # 포맷터, 라벨
```

### MongoDB 컬렉션

| 컬렉션 | 역할 |
| --- | --- |
| `users` | Discord 사용자 ID 기준 이용자, Poke 잔액, 누적 획득/사용, 마지막 채팅 보상 시각 |
| `transactions` | 모든 잔액 변동 내역(부호 있는 금액, 변동 후 잔액, 사유, 메타데이터, 요청 키) |
| `stocks` | 종목명/코드/현재·이전 가격/변동률/유형/변동 범위/최소·최대 가격/활성화 |
| `stockholdings` | 이용자별 종목 보유 수량, 평균 단가, 총 매입 원금 |
| `stockpricehistories` | 가격 갱신 기록(이전 가격 → 새 가격, 변동률, 시각) |
| `shopitems` | 상품명/설명/가격/이미지 URL/재고/무제한/판매 여부/판매량 |
| `inventories` | 이용자별 보유 상품 수량 |
| `purchasehistories` | 상품 구매 기록 |
| `games` | 게임 키/이름/유형/활성화/보상/지급 조건/설정/일일 참여·보상 제한 |
| `gamehistories` | 게임 참여 결과와 보상 지급 기록 |
| `gamblingsettings` | 도박 공통 설정, 방식별 오버라이드, 강화권 설정(단일 문서) |
| `chatrewardsettings` | 채팅 보상 설정(단일 문서) |
| `systemsettings` | 주식 가격 변동 주기/활성화, 자동 백업 설정(단일 문서) |
| `adminlogs` | 관리자 작업·설정 변경·인증·게임 참여·도박 정산 요약 로그(변경 전/후, 사유, 세션 식별자) |
| `adminaccounts` | 공용 관리자 계정(정확히 1개, bcrypt 해시) |
| `adminsessions` | 독립 로그인 세션(토큰 해시, CSRF 토큰, 만료 시각, 폐기 시각, TTL 인덱스) |
| `backups` | 정기/수동 백업 스냅샷(gzip JSON, 최신 7개 보관) |

주요 인덱스: `users.discordId`(unique), `users.balance`, `transactions.userId+createdAt`, `transactions.type+createdAt`, `transactions.requestKey`(unique, sparse), `stockholdings.userId+stockId`(unique), `stockpricehistories.stockId+changedAt`, `gamehistories.userId+createdAt`, `gamehistories.requestKey`(unique, sparse), `adminsessions.tokenHash`(unique), `adminsessions.expiresAt`(TTL), `adminlogs.createdAt`, `adminlogs.action+createdAt` 등.

> 거래 내역은 `transactions`에 별도 보존됩니다. 채팅 보상은 `chat_reward`/`chat_bonus`, 게임 보상은 `game_reward`(참여 요약은 `adminlogs`의 `game_play`), 도박은 `gamble` 트랜잭션과 `adminlogs`의 `gamble` 로그로 기록됩니다.

---

## 4. 설치 방법

요구 사항: Node.js 20 이상(권장 22), npm, MongoDB(Atlas 권장). MongoDB는 **복제 셋(replica set)** 이어야 트랜잭션이 동작합니다(Atlas 무료 M0 포함).

```bash
git clone <your-repository-url>
cd <repository>
npm install
```

npm workspaces로 `server`와 `web` 의존성이 한 번에 설치됩니다.

---

## 5. 환경변수 설정 방법

```bash
cp .env.example .env
```

`.env` 파일을 열고 아래 값을 채웁니다. Render에서는 대시보드의 **Environment** 탭에 같은 이름으로 등록합니다. 비밀값은 절대 커밋하지 마세요(`.env`는 `.gitignore`에 포함).

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `MONGODB_URI` | ✅ | MongoDB Atlas 연결 문자열(데이터베이스 이름 포함) |
| `DISCORD_TOKEN` | 봇 사용 시 | Discord 봇 토큰. 비우면 봇 없이 웹 대시보드만 동작 |
| `DISCORD_CLIENT_ID` | 권장 | Discord 애플리케이션 ID(슬래시 명령어 등록에 사용) |
| `DISCORD_GUILD_ID` | 권장 | 단일 Discord 서버 ID(길드 명령어 즉시 등록 + 다른 서버 차단) |
| `ADMIN_USERNAME` | ✅(최초 실행) | 공용 관리자 아이디 |
| `ADMIN_PASSWORD_HASH` | ✅(최초 실행) | 관리자 비밀번호의 bcrypt 해시 |
| `PORT` | - | 서버 포트(기본 3000, Render가 자동 지정) |
| `NODE_ENV` | - | `production`이면 기본적으로 Secure 쿠키 사용 |
| `COOKIE_SECURE` | - | HTTPS 환경에서 `true`(Render는 `true`) |
| `TRUST_PROXY` | - | 프록시 뒤에서 클라이언트 IP 신뢰(기본 true) |
| `SESSION_TTL_HOURS` | - | 관리자 세션 유효 시간(기본 12시간) |
| `BACKUP_INTERVAL_HOURS` | - | 자동 백업 기본 주기(대시보드에서 변경 가능) |
| `DISABLE_WORKERS` | - | `true`면 가격 변동/자동 백업 스케줄러 비활성화(테스트용) |
| `WEB_DIR` | - | 대시보드 정적 파일 경로(기본 `./web/out`) |

### 관리자 비밀번호 해시 만들기

```bash
npm run hash-password -- "MyStrongPassword123"
```

출력된 `$2a$10$...` 값을 `ADMIN_PASSWORD_HASH`에 넣습니다. 비밀번호는 8자 이상, 영문과 숫자를 포함해야 합니다(변경 시 검증).

---

## 6. MongoDB Atlas 연결 방법

1. [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) 가입 후 **Build a Database → M0(Free)** 클러스터를 생성합니다.
2. **Database Access**에서 데이터베이스 사용자(아이디/비밀번호)를 만듭니다.
3. **Network Access**에서 Render 무료 서비스는 고정 아웃바운드 IP가 없으므로 `0.0.0.0/0`(Allow access from anywhere)을 추가합니다.
4. **Database → Connect → Drivers**에서 Node.js 연결 문자열을 복사합니다. 예:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
5. 문자열에 데이터베이스 이름을 추가합니다: `.../poke_economy?retryWrites=true&w=majority`
6. 이 값을 `MONGODB_URI`에 설정합니다. Atlas M0는 복제 셋이므로 트랜잭션이 바로 동작합니다.

> 로컬에서 테스트하려면 복제 셋으로 MongoDB를 실행해야 합니다. 예: `mongod --replSet rs0 --dbpath ./data` 후 최초 1회 `rs.initiate()`. 또는 Atlas 연결 문자열을 그대로 사용해도 됩니다.

---

## 7. Discord 봇 생성 및 초대 방법

1. [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**으로 애플리케이션을 만듭니다.
2. **General Information**에서 **Application ID**(= `DISCORD_CLIENT_ID`)를 복사합니다.
3. **Bot** 탭에서 **Reset Token** 후 토큰(= `DISCORD_TOKEN`)을 복사합니다.
4. 같은 **Bot** 탭의 **Privileged Gateway Intents**에서 두 항목을 모두 켭니다.
   - **Message Content Intent** (채팅 보상에 필요)
   - **Server Members Intent** (역할 제외 필터에 필요)
5. **OAuth2 → URL Generator**에서
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`, `Use External Emojis`(선택)
   를 선택하고 생성된 URL로 봇을 **운영할 서버 1개에만** 초대합니다.
6. Discord 설정 → 고급 → 개발자 모드 ON → 서버 아이콘 우클릭 → **서버 ID 복사**(= `DISCORD_GUILD_ID`).
7. 봇을 실행하면 슬래시 명령어 19개가 해당 길드에 즉시 등록됩니다(`/잔액`, `/자산`, `/랭킹`, `/프로필`, `/거래내역`, `/주식목록`, `/주식정보`, `/주식구매`, `/주식판매`, `/내주식`, `/주식랭킹`, `/상점`, `/구매`, `/인벤토리`, `/구매내역`, `/게임`, `/게임기록`, `/게임통계`, `/도박`).

> `DISCORD_GUILD_ID`가 비어 있으면 전역 명령어로 등록을 시도하며(반영까지 최대 1시간), 봇은 모든 서버에서 응답할 수 있습니다. 단일 서버 운영을 위해 반드시 `DISCORD_GUILD_ID`를 설정하세요.

---

## 8. 관리자 계정 초기 설정

- 서버를 **처음 실행**할 때 `ADMIN_USERNAME`과 `ADMIN_PASSWORD_HASH`로 관리자 계정이 **한 번만** 생성됩니다. 이후 재시작해도 중복 생성되지 않으며, 환경변수를 바꿔도 기존 계정은 바뀌지 않습니다.
- 여러 명이 같은 아이디/비밀번호로 동시에 로그인할 수 있고, 각 로그인은 독립 세션으로 관리됩니다(한 사람이 로그아웃해도 다른 세션 유지).
- 비밀번호 변경은 로그인 후 **설정 · 백업 → 비밀번호 변경**에서 합니다(현재 비밀번호 확인, bcrypt로 새 해시 저장, 관리자 로그에 기록).
- 회원가입, 관리자 추가/삭제, 권한 구분 기능은 제공하지 않습니다.
- 환경변수에 `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`가 없고 기존 계정도 없다면 로그인이 불가능하니 반드시 설정하세요.

---

## 9. 로컬 실행 방법

```bash
# 1) 의존성 설치
npm install

# 2) .env 작성 (섹션 5 참고). MONGODB_URI는 복제 셋이어야 합니다.
cp .env.example .env

# 3) 백엔드 + 대시보드 빌드 (Express가 web/out을 함께 서빙)
npm run build

# 4) 실행 (기본 포트 3000)
npm start
```

- 대시보드: `http://localhost:3000/`
- 상태 확인: `http://localhost:3000/api/health`
- `DISCORD_TOKEN`이 없으면 Discord 봇만 비활성화되고 웹 대시보드는 정상 동작합니다.
- 개발 중 서버 코드를 자동 재시작하려면 `npm run build -w web` 후 `npm run dev:server`를 사용합니다(서버가 `web/out`을 서빙).

### 테스트

```bash
# 로컬 복제 셋 MongoDB(기본 mongodb://127.0.0.1:27017)가 필요합니다.
npm test
# 다른 테스트 DB를 쓰려면:
TEST_MONGODB_URI="mongodb://127.0.0.1:27017/poke_test?replicaSet=rs0" npm test
```

통합 테스트(`server/tests/integration.test.ts`)는 테스트 전용 데이터베이스(`poke_test`)를 삭제하고 다음을 검증합니다.

- 관리자 계정 1개 생성, 로그인, 독립 세션, 로그아웃/만료, 비밀번호 변경
- Poke 지급/차감 원자성, 거래 내역·관리자 로그(변경 전/후, 세션 ID) 기록
- 채팅 보상 지급, 중복 메시지/쿨다운/도배/제외 채널·역할/짧은 메시지 차단, 추가 보상
- 주식 구매/판매, 중복 요청 차단, 잔액 부족, 동시 구매 시 초과 차감 방지, 가격 변동·기록
- 상점 구매, 재고 차감, 동시 구매 시 초과 판매 방지, 인벤토리/구매 기록
- 게임 보상, 일일 참여 제한, 중복 요청 차단, 관리자 CRUD·통계·기록
- 도박 강화권 가격 계산(고정/비율), 잔액 부족 시 미실행, 승리 확률 보정·최대 제한, 부분 손실, 중복 요청 차단, 도박 전용 컬렉션 미생성
- 대시보드 집계 일관성(`totalEarned - totalSpent = balance`), 백업 생성/다운로드/삭제
- HTTP API 인증 차단(401), CSRF 차단(403), 동시 로그인 세션, 설정 변경, 로그 검색/필터, 정적 대시보드 서빙, 로그인 실패 잠금(429)

> Discord 실제 서버 연결(슬래시 명령어 등록/응답)과 Render 실제 배포는 실제 토큰과 계정이 필요해 자동 테스트에 포함되지 않습니다. 명령어 정의는 빌더 검증을 통과하며 19개 명령어로 직렬화됩니다.

---

## 10. Render 배포 방법

### 방법 A: Blueprint(`render.yaml`) 사용

1. 코드를 GitHub 저장소에 푸시합니다.
2. Render → **New → Blueprint** → 저장소 선택 → `render.yaml`이 감지되면 적용합니다.
3. 비밀값(`MONGODB_URI`, `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`)을 입력합니다.

### 방법 B: 수동 Web Service 생성

1. Render → **New → Web Service** → GitHub 저장소 연결, Root Directory는 비워 둡니다.
2. Runtime: **Node**, Plan: **Free**, Region: 원하는 지역(예: Singapore).
3. **Build Command**: `npm install --include=dev && npm run build`
4. **Start Command**: `npm start`
5. **Health Check Path**: `/api/health`
6. **Environment**에 섹션 5의 변수를 등록합니다(`NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `NODE_VERSION=22.12.0` 권장).
7. 배포가 끝나면 `https://<서비스>.onrender.com/api/health`에서 `"status":"ok"`와 `"database":"connected"`를 확인하고, 대시보드에 로그인해 로그·설정을 확인합니다.

### Render 무료 티어 주의사항

- 무료 Web Service는 일정 시간(약 15분) 트래픽이 없으면 **슬립**합니다. 슬립 중에는 Discord 봇이 오프라인이 되어 실시간 응답이 되지 않으며, 첫 요청 시 깨어나는 데 시간(수십 초)이 걸릴 수 있습니다. 깨어나면 봇이 자동으로 다시 로그인하고 스케줄러가 재개됩니다.
- 서버는 Mongo **Atlas**에만 데이터를 저장하므로 재시작/재배포/슬립 후에도 데이터가 유지됩니다. Render 로컬 파일 시스템에는 아무런 중요 데이터도 저장하지 않습니다.
- 하나의 서비스에서 봇·API·대시보드를 함께 실행해 무료 서비스 수 제한을 절약합니다.
- 대시보드 첫 접속이 느리면 잠시 후 새로고침하세요(서비스 기동 시간).

---

## 11. 문제 해결 방법

| 증상 | 원인 / 해결 |
| --- | --- |
| `MONGODB_URI is not set` | `.env` 또는 Render 환경변수에 `MONGODB_URI`를 설정하세요. |
| `Transaction numbers are only allowed on a replica set member` | MongoDB가 단일(standalone) 인스턴스입니다. Atlas 또는 `mongod --replSet`로 실행하세요. |
| MongoDB 연결 실패 | Atlas Network Access에 `0.0.0.0/0`(또는 Render IP)이 있는지, 사용자 비밀번호/DB 이름이 맞는지 확인하세요. 서버는 자동으로 재시도합니다. |
| 관리자 로그인이 항상 실패 | 최초 실행 시 `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`가 설정되어 있었는지 확인하세요. 해시는 `npm run hash-password -- "비밀번호"`로 만든 bcrypt 값이어야 합니다. 8회 실패 시 15분 잠기며 서버 재시작 시 잠금이 해제됩니다. |
| `CSRF_INVALID` | 페이지를 새로고침한 뒤 다시 시도하세요. 쿠키가 차단되었거나 다른 탭에서 세션이 만료된 경우 다시 로그인하세요. |
| 로그인 후 다시 로그인 화면으로 감 | `COOKIE_SECURE=true`인데 HTTP로 접속했거나, 리버스 프록시 환경에서 `COOKIE_SECURE=false`가 필요한 경우입니다. Render(HTTPS)에서는 `true`, 로컬 HTTP에서는 `false`로 설정하세요. |
| 봇이 온라인으로 표시되지 않음 | `DISCORD_TOKEN` 확인, Render 슬립 여부 확인, 서버 로그에서 `Discord login failed` 여부 확인. 토큰을 재발급했다면 환경변수도 갱신하세요. |
| 봇은 온라인인데 채팅 보상이 없음 | Developer Portal에서 **Message Content Intent**가 켜져 있는지, 대시보드에서 기능이 활성화되어 있는지, 제외 채널/역할·최소 길이·쿨다운·도배 차단에 걸리지 않았는지 확인하세요. |
| 역할 제외가 동작하지 않음 | **Server Members Intent**를 켜고 봇을 재시작하세요. |
| 슬래시 명령어가 안 보임 | `DISCORD_GUILD_ID` 설정 후 재시작하세요(길드 명령어는 즉시 반영). Discord 앱을 재시작하거나 명령어 새로고침(`Ctrl+R`)을 해보세요. |
| `/주식구매`에서 "종목을 찾을 수 없음" | `/주식목록`에서 종목 코드/이름을 확인하고, 대시보드에서 종목이 활성화되어 있는지 확인하세요. |
| 도박 강화권 버튼이 비활성 | 강화권이 꺼져 있거나 해당 방식이 "사용 가능 도박 종류"에 없거나, 베팅 금액+강화권 비용보다 잔액이 부족한 경우입니다. |
| 가격이 변하지 않음 | 대시보드의 "가격 변동 설정"에서 자동 가격 변동이 켜져 있고, 종목의 "가격 변동"이 활성화되어 있는지 확인하세요. 무료 서버 슬립 중에는 갱신되지 않습니다. |
| 백업 생성 실패(14MB 제한) | 무료 티어 문서 크기 제한(16MB)을 피하기 위한 제한입니다. Atlas 자체 백업(Cloud Backup/Snapshot)을 함께 사용하거나 오래된 데이터를 정리하세요. |
| 모바일에서 표가 잘림 | 표는 카드 내부에서 가로 스크롤됩니다. 페이지 전체 가로 스크롤이 생기면 브라우저 캐시를 지우고 새로고침하세요. |
| 무료 플랜에서 대시보드가 자주 느려짐 | 슬립 후 콜드 스타트 때문입니다. 유료 인스턴스 또는 외부 모니터링으로 주기적 요청(정책 범위 내)을 고려하세요. |

---

## 12. 스크립트 정리

| 명령어 | 설명 |
| --- | --- |
| `npm run build` | 서버 TypeScript 빌드 + Next.js 정적 대시보드 빌드(`web/out`) |
| `npm start` | 빌드된 서버 실행(API + Discord 봇 + 대시보드 정적 서빙 + 스케줄러) |
| `npm run dev:server` | 서버 개발 모드(tsx watch). 대시보드는 `web/out` 빌드본 사용 |
| `npm run typecheck` | 서버·웹 타입 검사 |
| `npm test` | 통합 테스트(로컬 복제 셋 MongoDB 필요) |
| `npm run hash-password -- "<비밀번호>"` | `ADMIN_PASSWORD_HASH`용 bcrypt 해시 생성 |

---

## 13. 운영 정책 요약

- 단일 Discord 서버 전용: `DISCORD_GUILD_ID`가 설정되면 다른 길드의 명령어/메시지는 무시합니다.
- 화폐 이름은 Poke로 고정이며 변경 API/UI는 존재하지 않습니다.
- 관리자 전용 Discord 명령어는 없습니다. 모든 관리 기능은 웹 대시보드에서만 제공됩니다.
- 도박은 별도 이력 컬렉션을 만들지 않으며, 대시보드에서 도박 기록/통계를 조회하는 기능도 제공하지 않습니다. 잔액 변동은 `transactions`, 정산 요약은 `adminlogs`(action `gamble`)에 기록됩니다.
- 로그의 세션 식별자(`sessionId`)는 로그인 세션을 구분하기 위한 값이며, 공용 계정 특성상 실제 작업자를 특정하지 않습니다.
- 실제 금전 결제, 현금 환전, 외부 금융시장 연동 기능은 존재하지 않습니다.
