# Lucky Draw — 실시간 관전 확장 통합 구현 스펙

> 이 문서는 기존 Lucky Draw 구현 스펙에 **실시간 관전 모드**를 통합한 단일 구현 기준 문서다.  
> 코딩 에이전트(예: Codex)가 이 문서만 보고 구현에 착수할 수 있도록 작성한다.  
> 핵심 원칙은 그대로 유지한다: **공정성 증명 가능성**, **drand 기반 결정론적 추첨**, **결과 영구 저장 없음**, **proof JSON 기반 독립 검증**.

---

## 0. 에이전트를 위한 사용 안내

- 구현 순서 권장:
  1. `lib/` 공용 라이브러리
  2. drand 연동 및 proof 생성/검증
  3. 기본 `/api/commit`, `/api/draw`
  4. TTL RoomStore 및 RealtimeBus
  5. room 기반 API
  6. 운영자/관중 프론트엔드
  7. 검증 페이지와 테스트
- 코드 식별자·파일명·API 경로는 영어로 작성한다.
- 사용자 노출 문구(UI 텍스트)는 한국어로 작성한다.
- `lib/weighted-draw`, `lib/hash`, `lib/proof`는 **브라우저·서버 양쪽에서 동작(isomorphic)** 해야 한다.
- isomorphic 모듈에서는 Node 전용 API를 쓰지 말고 Web Crypto(`crypto.subtle`)를 사용한다.
- 모든 작업은 §3 불변 규칙을 깨지 않는 선에서만 수행한다.

---

## 1. 개요

가중치 기반 추첨 서비스다. 각 참가자는 **세 글자 이름**과 **표(티켓) 개수**를 가지며, 표 개수에 비례한 확률로 **당첨자 1명**을 뽑는다.

구현 환경:

| 항목 | 내용 |
|---|---|
| 프레임워크 | Next.js App Router |
| 언어 | TypeScript |
| 배포 | Vercel 기준 |
| 난수원 | drand quicknet |
| 결과 저장 | 영구 DB 없음 |
| 결과 증명 | proof JSON 다운로드 및 독립 검증 |
| 연출 | 3릴 슬롯머신 |
| 실시간 관전 | TTL room + 작은 JSON 이벤트 브로드캐스트 |

핵심 가치는 다음과 같다.

1. **확률 정확성**  
   당첨자는 표 개수에 정확히 비례해 선택된다. 선택 연산은 BigInt와 거부 표본추출을 사용해 모듈로 편향을 제거한다.

2. **공정성 증명 가능성**  
   외부 공개 난수원 drand와 사전 커밋 방식을 결합한다. 운영자도 target round 공개 이후 결과를 임의로 바꿀 수 없다.

3. **무저장 원칙**  
   결과 영구 DB를 두지 않는다. 최종 결과 기록은 사용자가 내려받은 proof JSON으로만 남긴다.

4. **가벼운 실시간 관전**  
   관중에게 영상·프레임을 스트리밍하지 않는다. 서버는 `commit.published`, `draw.started` 같은 작은 이벤트만 보낸다. 각 브라우저는 동일한 `proof`와 `startedAt`을 기준으로 같은 슬롯머신 연출을 재생한다.

---

## 2. 확정 결정 사항

### 2.1 추첨 핵심

| 항목 | 결정 |
|---|---|
| 추첨 방식 | 가중치 추첨, 당첨자 1명, `P(i) = wᵢ / Σw` |
| 이름 형식 | 세 글자(3 음절) 이름 권장 |
| 데이터 입력 | 이름 + 표 개수 수동 입력 |
| 추첨 실행 위치 | 서버, Next.js Route Handler |
| 난수원 | drand quicknet |
| 그라인딩 방지 | 사전 커밋 2단계, 커밋 → 추첨 |
| 결과 저장 | 영구 DB 없음, proof JSON 다운로드 |
| 연출 | 3릴 슬롯머신, 왼쪽부터 한 글자씩 순차 정지 |

### 2.2 실시간 관전

| 항목 | 결정 |
|---|---|
| 관전 방식 | 링크 기반 room 입장 |
| 실시간 전송 단위 | 작은 JSON 이벤트만 전송 |
| 영상/프레임 스트리밍 | 없음 |
| 방 상태 | TTL 임시 상태 저장소 사용 |
| 결과 영구 저장 | 여전히 없음 |
| 중간 입장 | `snapshot + elapsed`로 동기화 |
| 커밋 공개 보강 | `commitHash + targetRound`를 관중에게 사전 브로드캐스트 |
| 방 만료 | 생성 또는 마지막 활동 기준 TTL 자동 삭제 |
| 검증 가능성 | 관중도 최종 proof를 받아 검증 가능 |

---

## 3. 불변 규칙 — 위반 금지

1. **무작위성의 유일한 출처는 drand 시드다.**  
   당첨자 선택 경로에서 `Math.random()`을 절대 사용하지 않는다.

2. **선택 연산은 정수(BigInt)만 사용한다.**  
   부동소수점 금지. 모듈로 편향은 거부 표본추출로 제거한다.

3. **연출은 결과를 결정하지 않는다.**  
   `SlotMachine` 컴포넌트는 `winnerIndex`를 입력으로 받아 재생만 한다. 컴포넌트 내부에서 당첨자를 계산하지 않는다.

4. **사전 커밋은 목표 라운드 공개 이전에 이루어진다.**  
   커밋, 참가자 해시, 목표 라운드는 해당 drand 라운드의 난수가 공개되기 전에 확정·공개되어야 한다.

5. **정규(canonical) 직렬화 규칙은 고정 불변이다.**  
   해시 재현성이 검증의 근간이므로 §6.1 규칙을 모든 환경에서 동일하게 적용한다.

6. **공용 검증 로직은 클라이언트에서도 실행 가능해야 한다.**  
   `lib/weighted-draw`, `lib/hash`, `lib/proof`는 클라이언트에서 import 가능해야 한다.

7. **Room 상태는 결과 영구 저장소가 아니다.**  
   room 상태는 실시간 코디네이션을 위한 TTL 임시 상태이며, 만료 후 자동 삭제되어야 한다.

8. **브로드캐스트 이벤트는 결과를 결정하지 않는다.**  
   결과 결정은 기존 drand + participantsHash + weighted draw 경로만 사용한다.

9. **관전자 동기화는 `startedAt` 기준으로만 수행한다.**  
   클라이언트는 서버가 제공한 `serverNow`로 시계 오차를 보정하고, `elapsed = correctedNow() - startedAt`으로 현재 연출 상태를 계산한다.

10. **중간 입장자는 반드시 room snapshot을 먼저 받는다.**  
    이벤트를 놓친 클라이언트도 `RoomState`만으로 현재 커밋·추첨·결과 상태를 복원할 수 있어야 한다.

11. **최종 proof는 관중에게도 동일하게 공개된다.**  
    관중 화면은 proof를 내려받거나 복사할 수 있어야 하며, 검증 페이지로 이동할 수 있어야 한다.

---

## 4. 전체 아키텍처

### 4.1 기본 사전 커밋 2단계 플로우

#### 단계 1 — 커밋

1. 운영자가 참가자 목록을 입력한다.
2. 서버가 `participantsHash = SHA-256(canonicalJSON(participants))`를 계산한다.
3. 서버가 drand 최신 라운드를 조회한다.
4. 서버가 미래 라운드 `targetRound = latestRound + N`을 정한다.
   - 기본 권장: quicknet 3초 주기 기준 `N >= 30`
   - 즉, 약 90초 이상의 공개 여유를 확보한다.
5. `Commit` 객체를 만든다.
6. `commitHash = SHA-256(canonicalJSON(commit))`를 계산한다.
7. 운영자는 추첨 전에 `commit` 전체 또는 `commitHash`를 참가자에게 공개한다.

#### 단계 2 — 추첨

`targetRound`가 drand에 공개된 후 실행한다.

1. 서버가 drand에서 `targetRound`의 비콘을 가져오고 서명을 검증한다.
2. `seed = SHA-256(drandRandomnessBytes ‖ participantsHashBytes)`를 도출한다.
3. 가중 선택 알고리즘으로 당첨자 1명을 선택한다.
4. `Proof`를 생성해 클라이언트에 반환한다.
5. 클라이언트는 `proof.selection.winnerIndex`를 `SlotMachine`에 전달해 연출을 재생한다.

### 4.2 실시간 관전 확장 플로우

실시간 관전은 기존 추첨 결과 결정 경로를 바꾸지 않는다. 다음 보조 계층만 추가한다.

```txt
운영자
  └─ POST /api/rooms
       → roomId, hostUrl, viewerUrl 발급

운영자
  └─ POST /api/rooms/:roomId/commit
       → Commit 생성
       → TTL RoomState 저장
       → commit.published 브로드캐스트

관중
  └─ GET /api/rooms/:roomId
       → snapshot + serverNow 수신
       → 현재 상태 복원

운영자
  └─ POST /api/rooms/:roomId/draw
       → 기존 draw와 동일하게 proof 생성
       → startedAt = now + START_DELAY_MS
       → draw.started 브로드캐스트

관중/운영자
  └─ proof + startedAt 기준으로 각자 SlotMachine 재생
       → 중간 입장자는 elapsed만큼 점프
       → 완료 후 proof 검증 가능
```

### 4.3 실시간이 가벼운 이유

서버는 슬롯머신 프레임을 보내지 않는다.

서버가 보내는 것은 다음뿐이다.

```jsonc
{
  "type": "draw.started",
  "startedAt": "2026-06-16T07:02:10.000Z",
  "durationMs": 6400,
  "proof": { "...": "..." },
  "serverNow": "2026-06-16T07:02:08.500Z"
}
```

각 브라우저는 다음을 계산한다.

```ts
elapsed = correctedNow() - Date.parse(startedAt);
```

연출이 결정론적이면, 모든 브라우저는 같은 결과와 같은 진행 상태를 자연스럽게 재현한다.

---

## 5. 데이터 모델

`lib/types.ts`

### 5.1 추첨 기본 타입

```ts
export interface Participant {
  name: string;     // 세 글자 권장. Array.from(name).length === 3 가정
  tickets: number;  // 양의 정수
}

export interface Commit {
  participantsHash: string; // hex, SHA-256
  totalTickets: number;     // Σw
  targetRound: number;      // 미래 drand 라운드
  drandChainHash: string;   // quicknet chain hash
  algoVersion: string;      // 예: "1.0"
  committedAt: string;      // ISO8601 UTC
}

export interface DrandRound {
  round: number;
  randomness: string;       // hex
  signature: string;        // hex, BLS
}

export interface Proof {
  version: string;                 // "1.0"
  participants: Participant[];
  participantsHash: string;
  totalTickets: number;
  commit: {
    commitHash: string;
    committedAt: string;
    targetRound: number;
  };
  drand: {
    chainHash: string;
    round: number;
    randomness: string;
  };
  seed: string;                    // hex, SHA-256
  selection: {
    r: string;                     // 0 <= r < Σw, 10진 문자열
    rejections: number;
    winnerIndex: number;
    winner: string;
  };
  algorithm: string;               // "cumulative-weight + SHA256 rejection sampling"
}
```

### 5.2 Room 타입

```ts
export type RoomPhase =
  | "created"
  | "committed"
  | "waiting"
  | "drawing"
  | "result"
  | "expired";

export interface RoomState {
  roomId: string;
  phase: RoomPhase;

  createdAt: string;        // ISO8601 UTC
  expiresAt: string;        // ISO8601 UTC
  updatedAt: string;        // ISO8601 UTC

  hostTokenHash: string;    // host 권한 확인용. 원문 token은 저장하지 않음.

  participants?: Participant[];

  commit?: Commit;
  commitHash?: string;

  publicCommit?: {
    commitHash: string;
    participantsHash: string;
    totalTickets: number;
    targetRound: number;
    drandChainHash: string;
    committedAt: string;
  };

  draw?: {
    startedAt: string;      // 슬롯머신 연출 기준 시각
    durationMs: number;     // 예: 6400
    proof: Proof;
  };

  result?: {
    winnerIndex: number;
    winner: string;
    completedAt: string;
  };
}
```

### 5.3 Room 이벤트 타입

```ts
export type RoomEvent =
  | {
      type: "room.snapshot";
      room: RoomState;
      serverNow: string;
    }
  | {
      type: "commit.published";
      roomId: string;
      publicCommit: NonNullable<RoomState["publicCommit"]>;
      serverNow: string;
    }
  | {
      type: "draw.started";
      roomId: string;
      startedAt: string;
      durationMs: number;
      proof: Proof;
      serverNow: string;
    }
  | {
      type: "draw.completed";
      roomId: string;
      result: NonNullable<RoomState["result"]>;
      serverNow: string;
    }
  | {
      type: "room.expired";
      roomId: string;
      serverNow: string;
    };
```

### 5.4 proof를 room에 임시 저장하는 이유

`RoomState.draw.proof`를 TTL 저장소에 잠시 넣는 것은 허용한다.

이유:

- 중간 입장자가 현재 추첨 상태를 복원해야 한다.
- 관중 화면에서 동일한 결과와 동일한 연출을 재생해야 한다.
- 관중도 proof를 내려받거나 검증 페이지로 이동할 수 있어야 한다.

단, 이것은 결과 영구 저장이 아니다. room TTL이 만료되면 삭제되어야 한다. 영구 기록은 여전히 사용자가 내려받은 proof JSON에만 의존한다.

---

## 6. 핵심 알고리즘

### 6.1 정규 직렬화 & 해시

`lib/hash.ts`

필수 함수:

```ts
export function canonicalJSON(value: unknown): string;
export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array>;
export async function sha256Hex(input: string | Uint8Array): Promise<string>;
```

규칙:

- 객체 키를 재귀적으로 사전순 정렬한다.
- 배열 순서는 보존한다.
- 공백은 넣지 않는다.
- 문자열은 UTF-8 기준으로 처리한다.
- 동일 입력은 모든 환경에서 동일 문자열을 생성해야 한다.

사용:

```ts
participantsHash = await sha256Hex(canonicalJSON(participants));
commitHash = await sha256Hex(canonicalJSON(commit));
```

### 6.2 가중 선택 — 거부 표본추출

`lib/weighted-draw.ts`

부동소수점과 모듈로 편향 없이 표 개수에 정확히 비례하는 선택을 수행한다.

```ts
function u64be(n: number): Uint8Array {
  // 8바이트 big-endian 카운터
}

function bytesToBigInt(b: Uint8Array): bigint {
  // big-endian byte array → bigint
}

export async function selectWinner(
  seed: Uint8Array,
  weights: bigint[],
): Promise<{ index: number; r: bigint; rejections: number }> {
  const W = weights.reduce((a, b) => a + b, 0n);
  if (W <= 0n) throw new Error("total weight must be positive");

  const MAX = 1n << 256n;
  const limit = (MAX / W) * W;

  let counter = 0;

  for (;;) {
    const digest = await sha256Bytes(concat(seed, u64be(counter)));
    const h = bytesToBigInt(digest);

    if (h < limit) {
      const r = h % W;
      let acc = 0n;

      for (let i = 0; i < weights.length; i++) {
        acc += weights[i];
        if (r < acc) {
          return { index: i, r, rejections: counter };
        }
      }
    }

    counter++;
  }
}
```

### 6.3 시드 도출

```ts
seed = await sha256Bytes(
  concat(
    hexToBytes(drand.randomness),
    hexToBytes(participantsHash),
  ),
);
```

### 6.4 증명 생성/검증

`lib/proof.ts`

```ts
export async function buildProof(input: {
  participants: Participant[];
  commit: Commit;
  commitHash: string;
  drand: DrandRound;
}): Promise<Proof>;

export async function verifyProof(
  proof: Proof,
  fetchDrandRound: (round: number) => Promise<DrandRound>,
): Promise<{ ok: boolean; reasons: string[] }>;
```

`verifyProof`는 §12의 검증 절차를 그대로 코드화한다.

---

## 7. drand 연동

`lib/drand.ts`

### 7.1 네트워크

| 항목 | 값 |
|---|---|
| 네트워크 | quicknet |
| chainHash | `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971` |
| period | 3초 |
| scheme | `bls-unchained-g1-rfc9380` |
| randomness | `SHA-256(signature)` |

### 7.2 필수 함수

```ts
export async function getLatestRound(): Promise<number>;
export async function getRound(round: number): Promise<DrandRound>;
export function getRoundTime(round: number): Date;
```

요구사항:

- `getRound(round)`는 BLS 서명 검증을 포함해야 한다.
- 검증 실패 시 throw한다.
- 다중 릴레이 fallback을 둔다.
  - `api.drand.sh`
  - `api2.drand.sh`
  - `drand.cloudflare.com`
- 서버 함수에서 drand 도메인으로 outbound fetch가 필요하다.

---

## 8. Room 상태 저장소

`lib/room-store.ts`

### 8.1 인터페이스

```ts
export interface RoomStore {
  createRoom(input: {
    hostTokenHash: string;
    ttlSeconds: number;
  }): Promise<RoomState>;

  getRoom(roomId: string): Promise<RoomState | null>;

  updateRoom(
    roomId: string,
    updater: (current: RoomState) => RoomState,
    options?: { expectedPhase?: RoomPhase | RoomPhase[] },
  ): Promise<RoomState>;

  touchRoom(roomId: string, ttlSeconds: number): Promise<void>;

  expireRoom(roomId: string): Promise<void>;
}
```

### 8.2 필수 동작

- 모든 room key는 TTL을 가진다.
- TTL 기본값은 2시간을 권장한다.
- `draw.started` 이후에는 최소 `durationMs + 10분` 이상 유지한다.
- 같은 room에서 중복 추첨 실행이 발생하지 않도록 원자적 compare-and-set을 사용한다.
- 저장소 장애 시 실시간 관전은 실패할 수 있다.
- 저장소 장애가 이미 생성된 proof의 독립 검증 가능성을 훼손해서는 안 된다.

### 8.3 저장되는 것

- `roomId`
- `phase`
- `participants`
- `commit`
- `commitHash`
- `publicCommit`
- `startedAt`
- `proof`
- `result`
- `expiresAt`

### 8.4 저장하지 않는 것

- 영구 결과 이력
- 사용자 계정 정보
- 관중별 접속 로그
- `hostToken` 원문

---

## 9. 실시간 브로드캐스트 계층

`lib/realtime.ts`

### 9.1 인터페이스

```ts
export interface RealtimeBus {
  publish(roomId: string, event: RoomEvent): Promise<void>;
  getSubscribeUrl(roomId: string): Promise<string>;
}
```

### 9.2 구현 방향

특정 벤더에 직접 종속되지 않도록 어댑터 형태로 구현한다.

가능한 조합:

```txt
RoomStore: TTL KV / Redis 계열 / Durable Object 계열
RealtimeBus: WebSocket / SSE / managed pub-sub
```

프론트엔드와 API가 특정 벤더 SDK에 직접 의존하지 않게 한다.

### 9.3 이벤트 전송 원칙

- 이벤트는 작고 재전송 가능해야 한다.
- 이벤트 유실에 대비해 항상 `GET /api/rooms/:roomId` snapshot으로 복원 가능해야 한다.
- `draw.started` 이벤트 하나로 추첨 연출을 시작할 수 있어야 한다.
- 프레임 단위 애니메이션 상태를 서버에서 보내지 않는다.

---

## 10. API 계약

## 10.1 기본 API

### `POST /api/commit`

```jsonc
// Request
{
  "participants": [{ "name": "김민준", "tickets": 5 }],
  "futureRounds": 30
}

// Response 200
{
  "commit": { "...": "Commit" },
  "commitHash": "..."
}
```

처리:

1. 입력 검증
2. participantsHash 계산
3. drand latest 조회
4. targetRound 결정
5. Commit 생성
6. commitHash 반환

### `POST /api/draw`

```jsonc
// Request
{
  "commit": { "...": "Commit" },
  "participants": [{ "name": "김민준", "tickets": 5 }]
}

// Response 200
{
  "proof": { "...": "Proof" }
}

// Response 425
{
  "error": "target round not yet available",
  "currentRound": 123
}

// Response 409
{
  "error": "participantsHash mismatch"
}
```

처리:

1. `sha256Hex(canonicalJSON(participants)) === commit.participantsHash` 확인
2. targetRound 도달 여부 확인
3. drand 라운드 조회 및 서명 검증
4. seed 도출
5. selectWinner 실행
6. Proof 반환

## 10.2 Room API

### `POST /api/rooms`

운영자가 새 방을 만든다.

```jsonc
// Request
{
  "ttlSeconds": 7200
}

// Response 200
{
  "roomId": "abc123",
  "hostToken": "secret-host-token",
  "hostUrl": "/rooms/abc123/host?token=...",
  "viewerUrl": "/rooms/abc123"
}
```

처리:

1. `roomId` 생성
2. `hostToken` 생성
3. `hostTokenHash = SHA-256(hostToken)` 저장
4. `RoomState.phase = "created"`로 TTL 저장
5. host URL과 viewer URL 반환

---

### `GET /api/rooms/:roomId`

중간 입장자가 현재 상태를 복원하기 위한 snapshot API다.

```jsonc
// Response 200
{
  "room": { "...": "RoomState" },
  "serverNow": "2026-06-16T07:02:12.000Z",
  "subscribeUrl": "..."
}

// Response 404
{
  "error": "room not found or expired"
}
```

클라이언트는 응답으로 시계 오차를 보정한다.

```ts
const clockOffset = Date.parse(serverNow) - Date.now();

function correctedNow() {
  return Date.now() + clockOffset;
}
```

---

### `POST /api/rooms/:roomId/commit`

방 안에서 커밋을 생성하고 관중에게 공개한다.

```jsonc
// Request
{
  "hostToken": "...",
  "participants": [{ "name": "김민준", "tickets": 5 }],
  "futureRounds": 30
}

// Response 200
{
  "room": { "...": "RoomState" },
  "commit": { "...": "Commit" },
  "commitHash": "..."
}

// Response 401
{
  "error": "invalid host token"
}

// Response 409
{
  "error": "room is not in created phase"
}
```

처리:

1. hostToken 검증
2. `/api/commit`과 동일하게 Commit 생성
3. `RoomState.phase = "committed"` 또는 `"waiting"`으로 업데이트
4. `publicCommit` 구성
5. `commit.published` 이벤트 브로드캐스트

브로드캐스트 예시:

```jsonc
{
  "type": "commit.published",
  "roomId": "abc123",
  "publicCommit": {
    "commitHash": "...",
    "participantsHash": "...",
    "totalTickets": 100,
    "targetRound": 1234567,
    "drandChainHash": "...",
    "committedAt": "2026-06-16T07:00:00.000Z"
  },
  "serverNow": "2026-06-16T07:00:01.000Z"
}
```

이 이벤트는 “커밋을 targetRound 공개 전에 공개했다”는 신뢰 가정을 보강한다. 완전한 불변 원장은 아니지만, 여러 관중의 브라우저가 `commitHash + targetRound + committedAt`를 사전에 목격하게 된다.

---

### `POST /api/rooms/:roomId/draw`

방 안에서 추첨을 실행하고 관중에게 시작 이벤트를 보낸다.

```jsonc
// Request
{
  "hostToken": "..."
}

// Response 200
{
  "room": { "...": "RoomState" },
  "proof": { "...": "Proof" },
  "startedAt": "2026-06-16T07:02:10.000Z",
  "durationMs": 6400
}

// Response 401
{
  "error": "invalid host token"
}

// Response 409
{
  "error": "draw already started or completed"
}

// Response 425
{
  "error": "target round not yet available",
  "currentRound": 1234566
}
```

처리:

1. hostToken 검증
2. room의 `commit`과 `participants` 조회
3. 기본 `/api/draw`와 동일한 검증·drand 조회·proof 생성 수행
4. `startedAt = now + START_DELAY_MS` 설정
   - 권장값: `1500ms`
5. `RoomState.phase = "drawing"`으로 업데이트
6. `draw.started` 이벤트 브로드캐스트

`START_DELAY_MS`를 두는 이유는 운영자와 관중이 이벤트를 받은 뒤 거의 동시에 애니메이션을 시작할 수 있게 하기 위해서다.

브로드캐스트 예시:

```jsonc
{
  "type": "draw.started",
  "roomId": "abc123",
  "startedAt": "2026-06-16T07:02:10.000Z",
  "durationMs": 6400,
  "proof": { "...": "Proof" },
  "serverNow": "2026-06-16T07:02:08.500Z"
}
```

---

## 11. 프론트엔드

### 11.1 페이지 구조

```txt
app/
  layout.tsx
  page.tsx
  verify/page.tsx
  rooms/
    [roomId]/
      page.tsx          # 관중 화면
      host/page.tsx     # 운영자 방 화면
  api/
    commit/route.ts
    draw/route.ts
    rooms/route.ts
    rooms/[roomId]/route.ts
    rooms/[roomId]/commit/route.ts
    rooms/[roomId]/draw/route.ts
```

### 11.2 운영자 기본 화면

상태 흐름:

```txt
editing → committed/waiting → drawing → result
```

기능:

- 참가자 입력
- 커밋 생성
- commitHash·targetRound·예상 공개 시각 표시
- targetRound 도달 후 추첨 실행
- SlotMachine 재생
- 결과 표시
- proof 다운로드

### 11.3 운영자 room 화면

상태 흐름:

```txt
created → committed/waiting → drawing → result
```

기능:

- 참가자 입력
- 관전 링크 복사
- 커밋 생성
- 커밋 사전 공개 상태 표시
- targetRound 남은 시간 표시
- 추첨 실행
- proof 다운로드
- 관중 수 표시

관중 수는 신뢰 기능이 아니라 UX 정보로만 취급한다.

### 11.4 관중 화면

상태 흐름:

```txt
loading → waitingCommit → waitingDraw → drawing → result → expired
```

기능:

- 방 입장 시 `GET /api/rooms/:roomId` 호출
- `serverNow`로 clock offset 계산
- `commit.published` 수신 시 커밋 정보 표시
- `draw.started` 수신 시 SlotMachine 재생
- 중간 입장 시 `elapsed`만큼 애니메이션 점프
- result 상태에서는 당첨자·proof 다운로드·검증 버튼 표시

관중 문구 예시:

```txt
커밋이 공개되었습니다.
이 커밋은 drand 라운드 1,234,567 공개 전에 관중에게 전달되었습니다.

commitHash
abc123...

targetRound
1,234,567
```

---

## 12. SlotMachine 결정론적 재생

### 12.1 기본 책임

`SlotMachine`은 결과를 계산하지 않는다. 결과는 서버가 생성한 proof에 포함된 `winnerIndex`로만 전달된다.

### 12.2 Props

```ts
interface SlotMachinePlayback {
  startedAt: number;       // epoch ms
  correctedNow: () => number;
  durationMs: number;
}

interface SlotMachineProps {
  participants: Participant[];
  winnerIndex: number;
  playback: SlotMachinePlayback;
  onComplete?: () => void;
}
```

### 12.3 절대 시간 기반 렌더링

좋은 방식:

```ts
const elapsed = correctedNow() - startedAt;
const progress = clamp(elapsed / duration, 0, 1);
const angle = computeReelAngle(reelIndex, elapsed, winnerIndex, participants);
```

피해야 할 방식:

```ts
angle += delta * speed;
```

프레임 누적 방식은 중간 입장, 탭 비활성화, 프레임 드랍 상황에서 클라이언트마다 상태가 달라질 수 있다.

### 12.4 릴 구성

- 세 릴은 당첨자 이름의 1·2·3번째 글자다.
- 각 릴은 참가자의 해당 글자를 표 개수에 비례해 포함한다.
- 최종 정지는 `participants[winnerIndex]`의 각 글자에서 이루어진다.
- 동일 이름 중복은 허용하지만, 최종 당첨자는 항상 `winnerIndex`로 구분한다.

### 12.5 타이밍 상수

```ts
const FIRST_STOP = 2800;
const STOP_GAP = 1800;
const DURATIONS = [
  FIRST_STOP,
  FIRST_STOP + STOP_GAP,
  FIRST_STOP + STOP_GAP * 2,
];
const TOTAL_DURATION = FIRST_STOP + STOP_GAP * 2;
```

권장 `durationMs`: `6400ms`

### 12.6 접근성

`prefers-reduced-motion: reduce`일 때는 짧은 타이밍을 사용한다.

```ts
const REDUCED_DURATIONS = [200, 380, 560];
```

레버 또는 실행 버튼은 키보드 포커스와 Enter/Space 실행을 지원해야 한다.

---

## 13. 중간 입장 동기화

관중이 방에 들어왔을 때:

1. `GET /api/rooms/:roomId`로 snapshot 수신
2. `serverNow`로 clock offset 계산
3. room phase에 따라 렌더링

```ts
const clockOffset = Date.parse(serverNow) - Date.now();

function correctedNow() {
  return Date.now() + clockOffset;
}

switch (room.phase) {
  case "created":
    showWaitingForCommit();
    break;

  case "committed":
  case "waiting":
    showPublicCommit(room.publicCommit);
    break;

  case "drawing": {
    const elapsed = correctedNow() - Date.parse(room.draw.startedAt);

    if (elapsed < 0) {
      showCountdown(-elapsed);
    } else if (elapsed < room.draw.durationMs) {
      playSlotMachineFromElapsed(elapsed);
    } else {
      showResult(room.draw.proof);
    }

    break;
  }

  case "result":
    showResult(room.draw.proof);
    break;

  case "expired":
    showExpired();
    break;
}
```

---

## 14. 검증 절차

`app/verify`는 proof JSON만으로 결과를 독립 재현한다.

1. `sha256Hex(canonicalJSON(proof.participants)) === proof.participantsHash` 확인
2. `proof.drand.round`의 비콘을 공개 drand에서 직접 조회하고 BLS 서명 검증
3. 조회한 `randomness`가 `proof.drand.randomness`와 일치하는지 확인
4. `seed = SHA-256(randomnessBytes ‖ participantsHashBytes)` 재계산
5. 재계산한 seed가 `proof.seed`와 일치하는지 확인
6. `selectWinner(seed, weights)` 재실행
7. `winnerIndex`와 `r`이 proof와 일치하는지 확인
8. `proof.drand.round === proof.commit.targetRound` 확인
9. `proof.drand.round`가 `committedAt` 이후 생성되는 라운드인지 확인

검증 페이지는 서버를 거치지 않고 브라우저에서 실행한다.

---

## 15. 입력 검증 & 엣지 케이스

- 참가자 0명 → 추첨 불가
- `Σw <= 0` → 추첨 불가
- `tickets`는 양의 정수만 허용
- `tickets` 0, 음수, 소수는 거부
- 이름은 `Array.from(name).length === 3` 권장
- 이름이 3글자가 아니면 경고한다.
- 릴 연출에서는 부족한 글자를 placeholder `·`로 처리한다.
- 동일 이름 중복 허용
- 동일 이름은 인덱스로 구분한다.
- 서로 다른 참가자의 글자가 우연히 조합돼 보여도 최종 당첨자는 `proof.selection.winnerIndex`로 확정한다.
- `Σw`가 매우 커도 BigInt로 처리한다.
- targetRound 미도달 시 425를 반환한다.
- drand 라운드 조회/검증 실패 시 다중 릴레이 재시도 후 에러 처리한다.
- room 만료 시 관중 화면은 expired 상태를 표시한다.

---

## 16. 보안 및 남용 방지

### 16.1 Host 권한

- `hostToken`은 충분히 긴 랜덤 문자열이어야 한다.
- 저장소에는 `hostTokenHash`만 저장한다.
- host 전용 API는 매번 `SHA-256(hostToken)`으로 검증한다.
- 관중 URL에는 hostToken이 절대 포함되지 않는다.

### 16.2 중복 추첨 방지

`/api/rooms/:roomId/draw`는 현재 phase가 `committed` 또는 `waiting`일 때만 `drawing`으로 전환할 수 있다.

동시에 두 번 호출되면 하나만 성공해야 한다.

실패 응답:

```jsonc
{
  "error": "draw already started or completed"
}
```

### 16.3 TTL 만료

방이 만료되면 다음 이벤트를 보낼 수 있다.

```jsonc
{
  "type": "room.expired",
  "roomId": "abc123",
  "serverNow": "2026-06-16T09:00:00.000Z"
}
```

관중 화면 문구:

```txt
이 추첨 방은 만료되었습니다.
결과 검증은 proof JSON을 가진 사람만 계속 수행할 수 있습니다.
```

### 16.4 개인정보 최소화

- 계정 기반 로그인은 범위 밖이다.
- 관중별 식별자를 저장하지 않는다.
- 실시간 접속자 수가 필요하면 익명 presence 수준으로만 처리한다.
- presence 정보는 결과 검증이나 신뢰 보장의 근거로 사용하지 않는다.

---

## 17. 디렉토리 구조

```txt
app/
  layout.tsx
  page.tsx                         # 기본 운영자 화면
  verify/page.tsx                  # proof 업로드 → 클라이언트 독립 검증
  rooms/
    [roomId]/
      page.tsx                     # 관중 화면
      host/page.tsx                # 운영자 room 화면
  api/
    commit/route.ts                # POST: 참가자 → Commit
    draw/route.ts                  # POST: Commit + 참가자 → Proof
    rooms/route.ts                 # POST: room 생성
    rooms/[roomId]/route.ts        # GET: room snapshot
    rooms/[roomId]/commit/route.ts # POST: room commit
    rooms/[roomId]/draw/route.ts   # POST: room draw

components/
  SlotMachine.tsx
  ParticipantEditor.tsx
  CommitPanel.tsx
  ResultPanel.tsx
  RoomHostPanel.tsx
  RoomViewerPanel.tsx
  PublicCommitPanel.tsx

lib/
  types.ts                         # 공용 타입
  hash.ts                          # canonical JSON + SHA-256
  weighted-draw.ts                 # BigInt 누적합 + 거부 표본추출
  drand.ts                         # drand 조회·BLS 검증
  proof.ts                         # proof 생성/검증
  room-store.ts                    # TTL room 상태 저장소 인터페이스/구현
  realtime.ts                      # RealtimeBus 인터페이스/구현
  time.ts                          # serverNow, clock offset 보조
```

---

## 18. 완료 기준

### 18.1 기존 추첨 기능

- [ ] `lib/weighted-draw`가 BigInt + 거부 표본추출로 동작한다.
- [ ] 충분한 시행에서 당첨 빈도가 표 비율에 수렴함을 단위 테스트로 검증한다.
- [ ] `canonicalJSON`이 키 순서·중첩에 무관하게 동일 해시를 산출함을 테스트한다.
- [ ] `/api/commit` → `/api/draw` 왕복으로 유효한 proof를 생성한다.
- [ ] participantsHash 불일치 시 409를 반환한다.
- [ ] targetRound 미도달 시 425를 반환한다.
- [ ] drand 라운드 BLS 서명 검증이 동작한다.
- [ ] 위조 서명은 거부한다.
- [ ] `app/verify`가 서버 없이 proof를 재현·검증한다.
- [ ] `SlotMachine`은 `winnerIndex`를 입력으로만 사용한다.
- [ ] `SlotMachine` 내부에서 당첨자를 계산하지 않는다.
- [ ] 왼쪽부터 순차 정지한다.
- [ ] `prefers-reduced-motion`에 대응한다.
- [ ] `lib/hash`, `lib/weighted-draw`, `lib/proof`가 클라이언트 번들에서 정상 동작한다.
- [ ] 당첨자 선택 경로 어디에도 `Math.random()`을 사용하지 않는다.

### 18.2 실시간 관전 기능

- [ ] 운영자가 room을 생성하면 `hostUrl`과 `viewerUrl`이 발급된다.
- [ ] 관중은 `viewerUrl`로 입장해 현재 room snapshot을 복원할 수 있다.
- [ ] 커밋 생성 시 `commit.published` 이벤트가 관중에게 브로드캐스트된다.
- [ ] `commitHash + targetRound + committedAt`가 관중 화면에 라운드 공개 전에 표시된다.
- [ ] 추첨 실행 시 `draw.started` 이벤트 하나만으로 모든 클라이언트가 같은 슬롯머신 연출을 재생한다.
- [ ] 중간 입장자는 `startedAt`과 `serverNow`로 `elapsed`를 계산해 현재 연출 지점으로 점프한다.
- [ ] `SlotMachine`은 프레임 누적이 아니라 절대 시간 기반으로 렌더링한다.
- [ ] room 상태는 TTL 이후 자동 삭제된다.
- [ ] room 저장소에 남는 정보는 실시간 코디네이션용 임시 상태로 한정된다.
- [ ] proof 다운로드와 `app/verify` 검증은 기존 방식 그대로 동작한다.
- [ ] 동일 room에서 `/draw`가 중복 호출되어도 proof가 2개 생성되지 않는다.

---

## 19. 범위 밖

- 다중 당첨자
- 비복원 추출
- 결과 영구 저장 DB
- 서버측 결과 이력 페이지
- 계정/로그인 기반 권한 관리
- 완전한 불변 원장 기록
- WebGL 또는 `@react-three/fiber` 기반 고급 3D 연출
- 영상 스트리밍
- 프레임 단위 서버 동기화

---

## 20. 남은 신뢰 가정

### 20.1 기본 스펙의 신뢰 가정

DB가 없으므로 “커밋을 targetRound 공개 전에 외부에 게시”하는 행위 자체는 앱이 완전히 강제할 수 없다.

앱은 커밋과 타임스탬프를 생성·제공하지만, 운영자가 그것을 라운드 공개 전에 실제로 공개하는지가 그라인딩 방지의 마지막 인적 전제다.

이 전제를 완전히 없애려면 커밋을 공개·불변 매체에 자동 기록하는 장치가 필요하다. 그 경우 무저장 원칙을 재검토해야 한다.

### 20.2 실시간 관전 확장의 보강 효과

room 기반 관전 모드는 이 신뢰 가정을 완전히 제거하지는 않는다.

다만 다음을 보강한다.

- `commitHash`가 관중에게 라운드 공개 전에 전파된다.
- `targetRound`가 관중에게 라운드 공개 전에 표시된다.
- 여러 관중 브라우저가 사전 커밋을 목격한다.
- 이후 proof로 실제 결과를 독립 검증할 수 있다.

즉, 완전한 불변 원장은 아니지만 기존 “운영자가 외부에 공개했다”는 인적 전제를 의미 있게 강화한다.

---

## 21. 최종 요약

이 설계는 기존 Lucky Draw의 무저장·검증 가능성 원칙을 유지하면서 실시간 관전 기능을 추가한다.

핵심은 다음과 같다.

```txt
결과 결정은 기존대로 drand + participantsHash + BigInt weighted draw로 수행한다.
실시간 관전은 결과를 결정하지 않는다.
서버는 작은 이벤트만 브로드캐스트한다.
각 브라우저는 proof + startedAt 기준으로 같은 연출을 재생한다.
중간 입장자는 room snapshot과 elapsed 계산으로 현재 상태를 복원한다.
room 상태는 TTL 임시 상태이며 영구 결과 저장소가 아니다.
최종 결과의 영구 증거는 여전히 proof JSON이다.
```

따라서 이 확장은 “무저장 원칙”의 정신을 유지하면서도 다음을 달성한다.

- 링크 기반 실시간 관전
- 중간 입장 동기화
- 저대역폭 실시간 UX
- 커밋 사전 공개의 다수 목격자 확보
- proof 기반 독립 검증
