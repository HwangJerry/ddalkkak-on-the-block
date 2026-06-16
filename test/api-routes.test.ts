import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as commitPost } from "@/app/api/commit/route";
import { POST as drawPost } from "@/app/api/draw/route";
import {
  QUICKNET_CHAIN_HASH,
  getLatestRound,
  getRound
} from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import type { Commit, DrandRound, Participant } from "@/lib/types";

vi.mock("@/lib/drand", () => ({
  QUICKNET_CHAIN_HASH:
    "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  getLatestRound: vi.fn(),
  getRound: vi.fn()
}));

const participants: Participant[] = [
  { name: "김민준", tickets: 5 },
  { name: "이서준", tickets: 2 }
];

const drandRound: DrandRound = {
  round: 1030,
  randomness:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  signature:
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
};

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json"
    }
  });
}

async function buildCommit(targetRound = drandRound.round): Promise<Commit> {
  return {
    participantsHash: await sha256Hex(canonicalJSON(participants)),
    totalTickets: 7,
    targetRound,
    drandChainHash: QUICKNET_CHAIN_HASH,
    algoVersion: "1.0",
    committedAt: "2026-06-16T00:00:00.000Z"
  };
}

describe("basic draw API routes", () => {
  beforeEach(() => {
    vi.mocked(getLatestRound).mockReset();
    vi.mocked(getRound).mockReset();
  });

  it("creates a commit for a future drand round", async () => {
    vi.mocked(getLatestRound).mockResolvedValue(1000);

    const response = await commitPost(
      jsonRequest({ participants, futureRounds: 30 })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.commit).toMatchObject({
      participantsHash: await sha256Hex(canonicalJSON(participants)),
      totalTickets: 7,
      targetRound: 1030,
      drandChainHash: QUICKNET_CHAIN_HASH,
      algoVersion: "1.0"
    });
    await expect(sha256Hex(canonicalJSON(body.commit))).resolves.toBe(
      body.commitHash
    );
  });

  it("rejects a draw when participantsHash does not match the commit", async () => {
    const commit = {
      ...(await buildCommit()),
      participantsHash:
        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
    };

    const response = await drawPost(jsonRequest({ commit, participants }));
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body).toEqual({ error: "participantsHash mismatch" });
    expect(getLatestRound).not.toHaveBeenCalled();
    expect(getRound).not.toHaveBeenCalled();
  });

  it("returns 425 when the target drand round is not available yet", async () => {
    const commit = await buildCommit(1030);
    vi.mocked(getLatestRound).mockResolvedValue(1029);

    const response = await drawPost(jsonRequest({ commit, participants }));
    const body = await response.json();

    expect(response.status).toBe(425);
    expect(body).toEqual({
      error: "target round not yet available",
      currentRound: 1029
    });
    expect(getRound).not.toHaveBeenCalled();
  });

  it("builds proof when the target drand round is available", async () => {
    const commit = await buildCommit(1030);
    vi.mocked(getLatestRound).mockResolvedValue(1030);
    vi.mocked(getRound).mockResolvedValue(drandRound);

    const response = await drawPost(jsonRequest({ commit, participants }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.proof.participantsHash).toBe(commit.participantsHash);
    expect(body.proof.commit.commitHash).toBe(
      await sha256Hex(canonicalJSON(commit))
    );
    expect(body.proof.drand.round).toBe(1030);
    expect(body.proof.selection.winnerIndex).toBeGreaterThanOrEqual(0);
  });
});
