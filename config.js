/* ────────────────────────────────────────────────────────────────
 * AI 비서실 설정 파일
 *
 * 아래 두 값만 채우면 대시보드가 열립니다.
 * ⚠️ 여기에 절대 넣지 말 것: RELAY_SHARED_KEY(공용 키), 클라이언트 시크릿, 어떤 비밀값도.
 *    이 파일은 공개 저장소(GitHub Pages)에 그대로 올라갑니다.
 *
 * 1) RELAY_URL
 *    - Render 에서 ai-office-relay 를 배포한 뒤 나오는 주소
 *      예) https://ai-office-relay.onrender.com   (끝의 / 는 없어도 됩니다)
 *
 * 2) GOOGLE_CLIENT_ID
 *    - Google Cloud Console → API 및 서비스 → 사용자 인증 정보
 *      → OAuth 2.0 클라이언트 ID 만들기 → 애플리케이션 유형: 웹 애플리케이션
 *    - 승인된 자바스크립트 원본에 https://seoulming.github.io 를 추가
 *    - 발급된 클라이언트 ID(…apps.googleusercontent.com)를 그대로 붙여넣기
 *
 * 값을 바꾼 뒤 GitHub 에 push 하면 GitHub Pages 가 1분 안에 새 파일로 갱신합니다.
 * ──────────────────────────────────────────────────────────────── */
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "690596392234-q9hvd72kcidias0or28j7ce7qumpq06h.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay-5b7t.onrender.com",
};
