import { canonicalJSON, sha256Bytes, sha256Hex } from "@/lib/hash";
import { selectWinner } from "@/lib/weighted-draw";
import type { Commit, DrandRound, Participant, Proof } from "@/lib/types";

export interface ProofVerificationResult {
  ok: boolean;
  reasons: string[];
}

export type FetchDrandRound = (round: number) => Promise<DrandRound>;

export interface BuildProofInput {
  participants: Participant[];
  commit: Commit;
  commitHash: string;
  drand: DrandRound;
}

export const PROOF_VERSION = "1.0";
export const PROOF_ALGORITHM =
  "cumulative-weight + SHA256 rejection sampling";

const HEX_BYTE_LENGTH = 2;

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const output = new Uint8Array(a.length + b.length);
  output.set(a, 0);
  output.set(b, a.length);

  return output;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % HEX_BYTE_LENGTH !== 0) {
    throw new Error("hex string must have an even length");
  }

  if (!/^[0-9a-f]*$/i.test(hex)) {
    throw new Error("hex string contains non-hex characters");
  }

  const bytes = new Uint8Array(hex.length / HEX_BYTE_LENGTH);

  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return bytes;
}

function getWeights(participants: Participant[]): bigint[] {
  return participants.map((participant) => {
    if (!Number.isSafeInteger(participant.tickets) || participant.tickets <= 0) {
      throw new Error("participant tickets must be positive safe integers");
    }

    return BigInt(participant.tickets);
  });
}

function getTotalTickets(participants: Participant[]): number {
  return participants.reduce((sum, participant) => sum + participant.tickets, 0);
}

function addReasonWhen(
  reasons: string[],
  condition: boolean,
  reason: string
): void {
  if (condition) {
    reasons.push(reason);
  }
}

export async function deriveSeed(
  randomnessHex: string,
  participantsHashHex: string
): Promise<string> {
  const seed = await sha256Bytes(
    concatBytes(hexToBytes(randomnessHex), hexToBytes(participantsHashHex))
  );

  return bytesToHex(seed);
}

export async function buildProof(input: BuildProofInput): Promise<Proof> {
  const participantsHash = await sha256Hex(
    canonicalJSON(input.participants)
  );
  const weights = getWeights(input.participants);
  const totalTickets = getTotalTickets(input.participants);

  if (participantsHash !== input.commit.participantsHash) {
    throw new Error("participantsHash does not match commit");
  }

  if (totalTickets !== input.commit.totalTickets) {
    throw new Error("totalTickets does not match commit");
  }

  if (input.drand.round !== input.commit.targetRound) {
    throw new Error("drand round does not match commit targetRound");
  }

  const seed = await deriveSeed(input.drand.randomness, participantsHash);
  const selection = await selectWinner(hexToBytes(seed), weights);
  const winner = input.participants[selection.index]?.name;

  if (winner === undefined) {
    throw new Error("winner index is out of bounds");
  }

  return {
    version: PROOF_VERSION,
    participants: input.participants,
    participantsHash,
    totalTickets,
    commit: {
      commitHash: input.commitHash,
      committedAt: input.commit.committedAt,
      targetRound: input.commit.targetRound
    },
    drand: {
      chainHash: input.commit.drandChainHash,
      round: input.drand.round,
      randomness: input.drand.randomness
    },
    seed,
    selection: {
      r: selection.r.toString(10),
      rejections: selection.rejections,
      winnerIndex: selection.index,
      winner
    },
    algorithm: PROOF_ALGORITHM
  };
}

export async function verifyProof(
  proof: Proof,
  fetchDrandRound: FetchDrandRound
): Promise<ProofVerificationResult> {
  const reasons: string[] = [];

  try {
    const participantsHash = await sha256Hex(canonicalJSON(proof.participants));
    addReasonWhen(
      reasons,
      proof.version !== PROOF_VERSION,
      "version mismatch"
    );
    addReasonWhen(
      reasons,
      participantsHash !== proof.participantsHash,
      "participantsHash mismatch"
    );

    const drandRound = await fetchDrandRound(proof.drand.round);
    addReasonWhen(
      reasons,
      drandRound.round !== proof.drand.round,
      "drand round mismatch"
    );
    addReasonWhen(
      reasons,
      drandRound.randomness !== proof.drand.randomness,
      "drand randomness mismatch"
    );

    const seed = await deriveSeed(proof.drand.randomness, participantsHash);
    addReasonWhen(reasons, seed !== proof.seed, "seed mismatch");

    const weights = getWeights(proof.participants);
    const selection = await selectWinner(hexToBytes(seed), weights);
    const winner = proof.participants[selection.index]?.name;

    addReasonWhen(
      reasons,
      selection.index !== proof.selection.winnerIndex,
      "winnerIndex mismatch"
    );
    addReasonWhen(
      reasons,
      selection.r.toString(10) !== proof.selection.r,
      "r mismatch"
    );
    addReasonWhen(
      reasons,
      selection.rejections !== proof.selection.rejections,
      "rejections mismatch"
    );
    addReasonWhen(
      reasons,
      winner !== proof.selection.winner,
      "winner mismatch"
    );
    addReasonWhen(
      reasons,
      proof.commit.targetRound !== proof.drand.round,
      "commit targetRound and drand round mismatch"
    );
    addReasonWhen(
      reasons,
      getTotalTickets(proof.participants) !== proof.totalTickets,
      "totalTickets mismatch"
    );
    addReasonWhen(
      reasons,
      proof.algorithm !== PROOF_ALGORITHM,
      "algorithm mismatch"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    reasons.push(`verification error: ${message}`);
  }

  return {
    ok: reasons.length === 0,
    reasons
  };
}
