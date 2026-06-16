# Lucky Draw

가중치 기반 추첨 서비스입니다. 참가자 이름과 표 개수를 커밋한 뒤, drand quicknet 공개 라운드만으로 당첨자 1명을 결정합니다.

## 실행

```bash
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

## 공정성 규칙

- 당첨자 선택 경로는 drand randomness와 participantsHash에서 도출한 seed만 사용합니다.
- 선택 연산은 `BigInt` 정수 누적합으로 수행합니다.
- modulo bias는 SHA-256 digest를 rejection sampling으로 거른 뒤 `% totalWeight`를 적용해 제거합니다.
- `canonicalJSON`은 객체 키를 재귀적으로 정렬하고, 배열 순서를 보존하며, 공백 없는 UTF-8 JSON 문자열을 해시 입력으로 사용합니다.
- `lib/hash`, `lib/weighted-draw`, `lib/proof`는 브라우저와 서버에서 함께 쓰는 isomorphic 모듈이며 Web Crypto 기반입니다.
- `SlotMachine`은 `winnerIndex`를 입력으로 받아 표시만 하며 당첨자를 계산하지 않습니다.

## Proof 검증

`/verify` 페이지는 proof JSON을 서비스 서버로 업로드하지 않습니다. 브라우저에서 `lib/proof`를 실행하고, 공개 drand relay에서 라운드를 직접 조회해 participantsHash, seed, rejection sampling 결과, winnerIndex를 재계산합니다.

## Room 상태

실시간 관전 방은 영구 저장소가 아닙니다. `RoomState`는 관중 중간 입장을 복원하기 위한 TTL 임시 상태이며, 생성 시 TTL을 갖고 만료되면 삭제됩니다. 추첨이 시작되면 `startedAt`, `durationMs`, `proof`를 TTL 상태에 잠시 보관해 관중이 `serverNow` 보정값과 `elapsed = correctedNow() - startedAt`으로 같은 연출에 합류할 수 있게 합니다.

현재 구현의 `RoomStore`와 `RealtimeBus`는 개발용 in-memory adapter입니다. 운영 환경에서는 Redis/KV/Durable Object 같은 TTL 저장소와 managed realtime/pub-sub로 교체해야 합니다.
