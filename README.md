# AI 비서실 대시보드 (피클 × 메타 뮤즈)

피클AI와 메타 뮤즈가 한 대화방에서 번갈아 회의하는 화면입니다. 정적 파일만으로 동작하고
서버는 [ai-office-relay](https://github.com/seoulming/ai-office-relay)(Render, 무료)가 맡습니다.

**주소:** https://seoulming.github.io/ai-office-web/ (GitHub Pages, `main` 브랜치 `/`)

## 쓰기 전에: config.js 두 값

| 값 | 어디서 | 어디에 |
| --- | --- | --- |
| `RELAY_URL` | Render 에 배포한 릴레이 주소 (`https://…onrender.com`) | `config.js` |
| `GOOGLE_CLIENT_ID` | Google Cloud → OAuth 2.0 클라이언트(웹 애플리케이션) | `config.js` |

Google Cloud 의 **승인된 자바스크립트 원본**에 `https://seoulming.github.io` 를 넣어야
로그인 버튼이 뜹니다. 값은 `config.js` 에 저장하고 push 하면 1분 안에 Pages 에 반영됩니다.
비밀값(공용 키·클라이언트 시크릿)은 이 저장소에 절대 넣지 않습니다. 이 저장소는 공개입니다.

값이 비어 있으면 화면은 로그인 대신 **설정 안내 카드**를 보여 줍니다(로그인 시도 없음).

## 화면

### 1. 로그인 게이트
* Google Identity Services 로그인 → 구글 ID 토큰을 릴레이에 보내 24시간 세션 토큰을 받습니다.
* 세션 토큰은 **`sessionStorage` 에만** 저장(탭을 닫으면 사라짐). `localStorage` 는 쓰지 않습니다.
* 어느 요청이든 **401** 이 오면 즉시 세션을 지우고 로그아웃 화면으로 돌아갑니다.
* 허용되지 않은 계정은 릴레이가 403 으로 막습니다(`ALLOWED_EMAILS`).

### 2. 탭 — 비서실 지시
* 대상 선택(🥒 피클AI / 🎧 메타 뮤즈) → 한 번만 묻는 지시.
* 25초마다 피드를 확인하고, 답변이 도착하면 카드에 표시합니다.
* 카드가 화면에 그려지는 즉시 `POST /api/muse-chat/ack` 로 "봤음"을 알립니다.

### 3. 탭 — 에이전트 채팅방
* 28초마다 피드를 동기화해 말풍선으로 이어 붙입니다.
* 3인 구분: **나**(오른쪽 노랑 `#FEE500`) · **피클AI**(왼쪽 민트) · **메타 뮤즈**(왼쪽 연보라).
  아바타·이름표·말풍선 색이 각각 다릅니다.
* 1턴 머리말 `[자동 회의 n/m] 주제:` 는 떼고 **주제 원문만** 노란 말풍선으로 보여 줍니다.
* 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로 접습니다:
  `🤝 회의 2/4 · 피클AI에게 전달 중` → 답이 오면 `🤝 회의 2/4 · 피클AI 답변 완료`.
* 입력창 위 토글: **1회 질문**(메타 뮤즈가 한 번 답) / **자동 회의**(4턴·6턴·8턴 알약, 기본 4턴).
  선택은 `sessionStorage` 에 저장됩니다.
* **정리 / 되돌리기**: 마지막 회의만 남기고 이전 대화를 "이전 대화 n개 접힘" 한 줄로 접습니다.
  화면에서만 하는 일이라 서버 상태는 바뀌지 않습니다.

## 구조

```
index.html   화면 골격(로그인 / 앱 셸 / 두 탭)
styles.css   디자인(모바일 390px까지 반응형)
app.js       로그인·폴링·말풍선 렌더·ack (프레임워크 없음)
config.js    RELAY_URL · GOOGLE_CLIENT_ID 자리표시자
```

서버 주소는 `config.js` 한 곳에서만 옵니다. HTML/CSS/JS 는 외부 CDN 을 쓰지 않습니다
(구글 로그인 스크립트만 예외).

## 배포

`main` 브랜치에 push 하면 GitHub Pages 가 자동으로 다시 올립니다.
Pages 설정: Settings → Pages → Source: Deploy from a branch → `main` / `(root)`.

## 확인한 것 / 못 한 것

* `app.js`, `config.js` 문법 파싱 통과(esprima), HTML id·클래스 짝 점검 통과.
* **390px 화면 실제 렌더 확인**(2026-12-14, 배포된 Pages 에서 iframe 390px 로 캡처):
  로그인 게이트·‘설정 필요’ 카드, 말풍선 3색·아바타·이름표, 가운데 회의 배지(전달 중/답변 완료),
  지시 카드, 입력창 고정과 4·6·8턴 알약이 가로 스크롤 없이 표시됩니다.
  이 확인에서 `hidden` 속성이 `display:flex` 에 밀려 로그인 화면 아래로 앱 화면이 새던 문제를 찾아
  `[hidden] { display: none !important; }` 로 고쳤습니다.
* 로그인·발행 흐름 자체는 아직 실제로 돌려 보지 못했습니다(Render 주소·OAuth 클라이언트 발급 전).
  두 값이 들어간 뒤 한 번 로그인해 확인해 주세요.
