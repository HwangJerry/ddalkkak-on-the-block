import { NextResponse } from "next/server";

import {
  QUICKNET_CHAIN_HASH,
  getLatestRound
} from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import type { Commit } from "@/lib/types";
import {
  validateFutureRounds,
  validateParticipants
} from "@/lib/validation";

const ALGO_VERSION = "1.0";

function jsonError(
  error: string,
  status: number,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    details === undefined ? { error } : { error, details },
    { status }
  );
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonError("invalid JSON body", 400);
  }

  const record = typeof body === "object" && body !== null ? body : {};
  const participantsResult = validateParticipants(
    (record as Record<string, unknown>).participants
  );
  if (!participantsResult.ok) {
    return jsonError("invalid participants", 400, participantsResult.errors);
  }

  const futureRoundsResult = validateFutureRounds(
    (record as Record<string, unknown>).futureRounds
  );
  if (!futureRoundsResult.ok) {
    return jsonError("invalid futureRounds", 400, futureRoundsResult.errors);
  }

  try {
    const { participants, totalTickets, warnings } = participantsResult.value;
    const participantsHash = await sha256Hex(canonicalJSON(participants));
    const latestRound = await getLatestRound();
    const targetRound = latestRound + futureRoundsResult.value;

    if (!Number.isSafeInteger(targetRound)) {
      return jsonError("targetRound must be a safe integer", 400);
    }

    const commit: Commit = {
      participantsHash,
      totalTickets,
      targetRound,
      drandChainHash: QUICKNET_CHAIN_HASH,
      algoVersion: ALGO_VERSION,
      committedAt: new Date().toISOString()
    };
    const commitHash = await sha256Hex(canonicalJSON(commit));

    return NextResponse.json(
      warnings.length > 0 ? { commit, commitHash, warnings } : { commit, commitHash }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return jsonError("failed to create commit", 502, message);
  }
}
