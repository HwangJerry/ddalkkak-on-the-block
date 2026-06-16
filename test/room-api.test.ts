import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as commitRoom } from "@/app/api/rooms/[roomId]/commit/route";
import { POST as drawRoom } from "@/app/api/rooms/[roomId]/draw/route";
import { GET as getRoom } from "@/app/api/rooms/[roomId]/route";
import { POST as createRoom } from "@/app/api/rooms/route";
import {
  getLatestRound,
  getRound
} from "@/lib/drand";
import type { DrandRound, Participant } from "@/lib/types";

vi.mock("@/lib/drand", () => ({
  QUICKNET_CHAIN_HASH:
    "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  getLatestRound: vi.fn(),
  getRound: vi.fn()
}));

const participants: Participant[] = [
  { name: "김하나", tickets: 5 },
  { name: "이두리", tickets: 2 },
  { name: "박세나", tickets: 1 }
];

const drandRound: DrandRound = {
  round: 2030,
  randomness:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  signature:
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
};

type TestGlobals = typeof globalThis & {
  __luckyDrawRoomStore?: unknown;
  __luckyDrawRealtimeBus?: unknown;
};

function jsonRequest(body?: unknown): Request {
  return new Request("http://localhost/api/rooms", {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      "content-type": "application/json"
    }
  });
}

function roomContext(roomId: string) {
  return {
    params: Promise.resolve({ roomId })
  };
}

async function createCommittedRoom(ttlSeconds = 120) {
  vi.mocked(getLatestRound).mockResolvedValueOnce(2000);

  const createResponse = await createRoom(jsonRequest({ ttlSeconds }));
  const created = await createResponse.json();
  const commitResponse = await commitRoom(
    jsonRequest({
      hostToken: created.hostToken,
      participants,
      futureRounds: 30
    }),
    roomContext(created.roomId)
  );
  const committed = await commitResponse.json();

  expect(commitResponse.status).toBe(200);

  return {
    roomId: created.roomId as string,
    hostToken: created.hostToken as string,
    commit: committed.commit
  };
}

describe("room API", () => {
  beforeEach(() => {
    const globals = globalThis as TestGlobals;
    globals.__luckyDrawRoomStore = undefined;
    globals.__luckyDrawRealtimeBus = undefined;
    vi.mocked(getLatestRound).mockReset();
    vi.mocked(getRound).mockReset();
  });

  it("creates a room with a host token and viewer URL without the token", async () => {
    const response = await createRoom(jsonRequest({ ttlSeconds: 120 }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.roomId).toEqual(expect.any(String));
    expect(body.hostToken).toEqual(expect.any(String));
    expect(body.hostUrl).toContain(`/rooms/${encodeURIComponent(body.roomId)}/host?token=`);
    expect(body.viewerUrl).toBe(`/rooms/${encodeURIComponent(body.roomId)}`);
    expect(body.viewerUrl).not.toContain(body.hostToken);
  });

  it("returns a room snapshot without hostTokenHash", async () => {
    const createResponse = await createRoom(jsonRequest({ ttlSeconds: 120 }));
    const created = await createResponse.json();
    const response = await getRoom(
      new Request(`http://localhost/api/rooms/${created.roomId}`),
      roomContext(created.roomId)
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.room).toMatchObject({
      roomId: created.roomId,
      phase: "created"
    });
    expect(body.room.hostTokenHash).toBeUndefined();
    expect(body.serverNow).toEqual(expect.any(String));
    expect(body.subscribeUrl).toBe(`/api/rooms/${encodeURIComponent(created.roomId)}/events`);
  });

  it("returns 404 for an unknown room", async () => {
    const response = await getRoom(
      new Request("http://localhost/api/rooms/missing"),
      roomContext("missing")
    );

    expect(response.status).toBe(404);
  });

  it("rejects room commit requests without the host token", async () => {
    const createResponse = await createRoom(jsonRequest({ ttlSeconds: 120 }));
    const created = await createResponse.json();
    const response = await commitRoom(
      jsonRequest({
        hostToken: "wrong-token",
        participants,
        futureRounds: 30
      }),
      roomContext(created.roomId)
    );

    expect(response.status).toBe(401);
    expect(getLatestRound).not.toHaveBeenCalled();
  });

  it("returns 425 for room draw before targetRound is available", async () => {
    const room = await createCommittedRoom();
    vi.mocked(getLatestRound).mockResolvedValueOnce(2029);

    const response = await drawRoom(
      jsonRequest({ hostToken: room.hostToken }),
      roomContext(room.roomId)
    );
    const body = await response.json();

    expect(response.status).toBe(425);
    expect(body).toEqual({
      error: "target round not yet available",
      currentRound: 2029
    });
    expect(getRound).not.toHaveBeenCalled();
  });

  it("starts a room draw once, extends TTL, and rejects duplicate draws", async () => {
    const room = await createCommittedRoom(1);
    vi.mocked(getLatestRound).mockResolvedValue(2030);
    vi.mocked(getRound).mockResolvedValue(drandRound);

    const firstResponse = await drawRoom(
      jsonRequest({ hostToken: room.hostToken }),
      roomContext(room.roomId)
    );
    const firstBody = await firstResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(firstBody.room.phase).toBe("drawing");
    expect(firstBody.room.draw.startedAt).toEqual(expect.any(String));
    expect(firstBody.room.draw.proof.selection.winnerIndex).toBeGreaterThanOrEqual(
      0
    );

    const retainedForMs = Date.parse(firstBody.room.expiresAt) - Date.now();
    expect(retainedForMs).toBeGreaterThanOrEqual(10 * 60 * 1000);

    const secondResponse = await drawRoom(
      jsonRequest({ hostToken: room.hostToken }),
      roomContext(room.roomId)
    );
    const secondBody = await secondResponse.json();

    expect(secondResponse.status).toBe(409);
    expect(secondBody).toEqual({
      error: "draw already started or completed"
    });
  });
});
