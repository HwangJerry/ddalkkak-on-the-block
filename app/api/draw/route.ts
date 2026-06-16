import { NextResponse } from "next/server";

import { getLatestRound, getRound } from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import { buildProof } from "@/lib/proof";
import {
  validateCommit,
  validateParticipants
} from "@/lib/validation";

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
  const commitResult = validateCommit((record as Record<string, unknown>).commit);
  if (!commitResult.ok) {
    return jsonError("invalid commit", 400, commitResult.errors);
  }

  const participantsResult = validateParticipants(
    (record as Record<string, unknown>).participants
  );
  if (!participantsResult.ok) {
    return jsonError("invalid participants", 400, participantsResult.errors);
  }

  try {
    const commit = commitResult.value;
    const { participants, totalTickets } = participantsResult.value;
    const participantsHash = await sha256Hex(canonicalJSON(participants));

    if (participantsHash !== commit.participantsHash) {
      return jsonError("participantsHash mismatch", 409);
    }

    if (totalTickets !== commit.totalTickets) {
      return jsonError("totalTickets mismatch", 409);
    }

    const currentRound = await getLatestRound();

    if (currentRound < commit.targetRound) {
      return NextResponse.json(
        {
          error: "target round not yet available",
          currentRound
        },
        { status: 425 }
      );
    }

    const drand = await getRound(commit.targetRound);
    const commitHash = await sha256Hex(canonicalJSON(commit));
    const proof = await buildProof({
      participants,
      commit,
      commitHash,
      drand
    });

    return NextResponse.json({ proof });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return jsonError("failed to draw winner", 502, message);
  }
}
