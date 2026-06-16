import { describe, expect, it } from "vitest";

import { QUICKNET_CHAIN_HASH } from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import { buildProof, deriveSeed, verifyProof } from "@/lib/proof";
import type { Commit, DrandRound, Participant, Proof } from "@/lib/types";

const participants: Participant[] = [
  { name: "김민준", tickets: 1 },
  { name: "이서준", tickets: 3 },
  { name: "박도윤", tickets: 5 }
];

const drandRound: DrandRound = {
  round: 123456,
  randomness:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  signature:
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
};

async function buildValidProof(): Promise<Proof> {
  const participantsHash = await sha256Hex(canonicalJSON(participants));
  const commit: Commit = {
    participantsHash,
    totalTickets: 9,
    targetRound: drandRound.round,
    drandChainHash: QUICKNET_CHAIN_HASH,
    algoVersion: "1.0",
    committedAt: "2026-06-16T00:00:00.000Z"
  };
  const commitHash = await sha256Hex(canonicalJSON(commit));

  return buildProof({
    participants,
    commit,
    commitHash,
    drand: drandRound
  });
}

async function fetchMock(round: number): Promise<DrandRound> {
  if (round !== drandRound.round) {
    throw new Error("round not found");
  }

  return drandRound;
}

describe("proof", () => {
  it("derives seed from drand randomness and participants hash", async () => {
    const participantsHash = await sha256Hex(canonicalJSON(participants));
    const seed = await deriveSeed(drandRound.randomness, participantsHash);

    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    await expect(deriveSeed(drandRound.randomness, participantsHash)).resolves.toBe(
      seed
    );
  });

  it("verifies a valid proof", async () => {
    const proof = await buildValidProof();

    await expect(verifyProof(proof, fetchMock)).resolves.toEqual({
      ok: true,
      reasons: []
    });
  });

  it("fails when participants are tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      participants: [{ name: "최서아", tickets: 9 }, ...proof.participants.slice(1)]
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("participantsHash mismatch");
  });

  it("fails when drand randomness is tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      drand: {
        ...proof.drand,
        randomness:
          "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
      }
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("drand randomness mismatch");
  });

  it("fails when winnerIndex is tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      selection: {
        ...proof.selection,
        winnerIndex: (proof.selection.winnerIndex + 1) % proof.participants.length
      }
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("winnerIndex mismatch");
  });

  it("fails when r is tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      selection: {
        ...proof.selection,
        r: (BigInt(proof.selection.r) + 1n).toString(10)
      }
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("r mismatch");
  });

  it("fails when rejection count is tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      selection: {
        ...proof.selection,
        rejections: proof.selection.rejections + 1
      }
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("rejections mismatch");
  });

  it("fails when proof version is tampered", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      version: "2.0"
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("version mismatch");
  });

  it("fails when commit targetRound and drand round do not match", async () => {
    const proof = await buildValidProof();
    const tampered = {
      ...proof,
      commit: {
        ...proof.commit,
        targetRound: proof.drand.round + 1
      }
    };

    const result = await verifyProof(tampered, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain(
      "commit targetRound and drand round mismatch"
    );
  });
});
