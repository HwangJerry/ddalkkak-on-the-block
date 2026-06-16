import { NextResponse } from "next/server";

import { QUICKNET_CHAIN_HASH, getLatestRound } from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import { getRealtimeBus } from "@/lib/realtime";
import { getRoomStore, RoomStoreError } from "@/lib/room-store";
import type { Commit, RoomState } from "@/lib/types";
import {
  validateFutureRounds,
  validateParticipants
} from "@/lib/validation";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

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

function toPublicRoomState(room: RoomState): Omit<RoomState, "hostTokenHash"> {
  const publicRoom = { ...room };
  delete (publicRoom as Partial<RoomState>).hostTokenHash;

  return publicRoom as Omit<RoomState, "hostTokenHash">;
}

async function isValidHostToken(
  room: RoomState,
  hostToken: unknown
): Promise<boolean> {
  if (typeof hostToken !== "string" || hostToken.length === 0) {
    return false;
  }

  return (await sha256Hex(hostToken)) === room.hostTokenHash;
}

export async function POST(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonError("invalid JSON body", 400);
  }

  const record = typeof body === "object" && body !== null ? body : {};
  const store = getRoomStore();
  const room = await store.getRoom(roomId);

  if (!room) {
    return jsonError("room not found or expired", 404);
  }

  if (!(await isValidHostToken(room, (record as Record<string, unknown>).hostToken))) {
    return jsonError("invalid host token", 401);
  }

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
    const publicCommit = {
      commitHash,
      participantsHash,
      totalTickets,
      targetRound,
      drandChainHash: QUICKNET_CHAIN_HASH,
      committedAt: commit.committedAt
    };
    const updatedRoom = await store.updateRoom(
      roomId,
      (current) => ({
        ...current,
        phase: "committed",
        participants,
        commit,
        commitHash,
        publicCommit
      }),
      { expectedPhase: "created" }
    );

    await getRealtimeBus().publish(roomId, {
      type: "commit.published",
      roomId,
      publicCommit,
      serverNow: new Date().toISOString()
    });

    return NextResponse.json(
      warnings.length > 0
        ? {
            room: toPublicRoomState(updatedRoom),
            commit,
            commitHash,
            warnings
          }
        : { room: toPublicRoomState(updatedRoom), commit, commitHash }
    );
  } catch (error) {
    if (error instanceof RoomStoreError && error.code === "phase_mismatch") {
      return jsonError("room is not in created phase", 409);
    }

    const message = error instanceof Error ? error.message : String(error);

    return jsonError("failed to create commit", 502, message);
  }
}
