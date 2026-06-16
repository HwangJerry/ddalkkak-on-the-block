# AGENTS.md

Lucky Draw — 가중치 추첨 서비스. 표 개수에 비례해 당첨자 1명을 뽑고, 결과는 누구나 재현·검증 가능해야 한다.

**구현 진실 원천: [`lucky-draw-spec.md`](./lucky-draw-spec.md)** — 작업 전 반드시 참조. 이 파일은 항상 지켜야 할 핵심만 요약한다.

## 절대 규칙 (위반 금지)
1. 당첨자 선택의 무작위성은 **drand 시드만** 사용. 선택 경로에 `Math.random()` 금지.
2. 선택 연산은 **BigInt 정수만**. 부동소수점 금지. 편향은 거부 표본추출로 0.
3. 슬롯머신 연출은 결과를 결정하지 않는다. `SlotMachine`은 `winnerIndex`를 **입력으로만** 받는다.
4. 사전 커밋(참가자 해시 + 목표 라운드)은 그 drand 라운드 공개 **이전에** 확정·공개된다.
5. 정규(canonical) 직렬화 규칙은 고정 불변(키 정렬·무공백·UTF-8). 해시 재현성이 검증의 근간.
6. `lib/hash`, `lib/weighted-draw`, `lib/proof`는 **isomorphic**(브라우저·서버 공용). Node 전용 API 금지, Web Crypto(`crypto.subtle`) 사용.

## 스택
- Next.js (App Router) · TypeScript · 추첨은 서버(Route Handler) 실행.
- 난수: drand **quicknet** (`drand-client`, BLS 서명 검증 필수).
- 저장소 없음(DB 미사용). 결과는 proof JSON 다운로드.
- 연출: CSS 3D 드럼 + `requestAnimationFrame`. WebGL 미사용.

## 명령어 (계획된 스캐폴드 기준)
- `npm run dev` — 개발 서버
- `npm run build` — 프로덕션 빌드
- `npm test` — 단위 테스트
- `npm run lint` / `npm run typecheck`

## 컨벤션
- 코드 식별자·파일명·API 경로는 **영어**, UI 노출 문구는 **한국어**.
- 이름은 세 글자(3 음절) 가정. `tickets`는 양의 정수.
- 디렉토리: `app/`(page·verify·api), `components/`, `lib/`. 자세한 구조·타입·API 계약·완료 기준은 spec 문서 참조.

## 작업 시
- 변경이 절대 규칙에 닿으면 spec(§3·§6·§11)을 먼저 확인.
- PR/커밋 전 `lint`·`typecheck`·`test` 통과. 선택 로직·정규 직렬화·proof 검증은 테스트 동반.
