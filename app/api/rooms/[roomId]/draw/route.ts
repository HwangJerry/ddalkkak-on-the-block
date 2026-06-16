import { NextResponse } from "next/server";

import { getLatestRound, getRound } from "@/lib/drand";
import { canonicalJSON, sha256Hex } from "@/lib/hash";
import { buildProof } from "@/lib/proof";
import { getRealtimeBus } from "@/lib/realtime";
import { getRoomStore, RoomStoreError } from "@/lib/room-store";
import type { RoomState } from "@/lib/types";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

const START_DELAY_MS = 1500;
const SLOT_MACHINE_DURATION_MS = 6400;
const DRAW_RESULT_RETENTION_MS = 10 * 60 * 1000;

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

function getDrawExpiresAt(currentExpiresAt: string, durationMs: number): string {
  const currentExpiryMs = Date.parse(currentExpiresAt);
  const requiredExpiryMs = Date.now() + durationMs + DRAW_RESULT_RETENTION_MS;
  const expiresAt = Math.max(currentExpiryMs, requiredExpiryMs);

  return new Date(expiresAt).toISOString();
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

  if (!room.commit || !room.participants) {
    return jsonError("room has no commit", 409);
  }

  if (room.phase !== "committed" && room.phase !== "waiting") {
    return jsonError("draw already started or completed", 409);
  }

  try {
    const participantsHash = await sha256Hex(canonicalJSON(room.participants));

    if (participantsHash !== room.commit.participantsHash) {
      return jsonError("participantsHash mismatch", 409);
    }

    const totalTickets = room.participants.reduce(
      (sum, participant) => sum + participant.tickets,
      0
    );

    if (totalTickets !== room.commit.totalTickets) {
      return jsonError("totalTickets mismatch", 409);
    }

    const currentRound = await getLatestRound();

    if (currentRound < room.commit.targetRound) {
      return NextResponse.json(
        {
          error: "target round not yet available",
          currentRound
        },
        { status: 425 }
      );
    }

    const drand = await getRound(room.commit.targetRound);
    const commitHash = await sha256Hex(canonicalJSON(room.commit));
    const proof = await buildProof({
      participants: room.participants,
      commit: room.commit,
      commitHash,
      drand
    });
    const startedAt = new Date(Date.now() + START_DELAY_MS).toISOString();
    const durationMs = SLOT_MACHINE_DURATION_MS;
    const updatedRoom = await store.updateRoom(
      roomId,
      (current) => ({
        ...current,
        phase: "drawing",
        expiresAt: getDrawExpiresAt(current.expiresAt, durationMs),
        draw: {
          startedAt,
          durationMs,
          proof
        }
      }),
      { expectedPhase: ["committed", "waiting"] }
    );

    await getRealtimeBus().publish(roomId, {
      type: "draw.started",
      roomId,
      startedAt,
      durationMs,
      proof,
      serverNow: new Date().toISOString()
    });

    return NextResponse.json({
      room: toPublicRoomState(updatedRoom),
      proof,
      startedAt,
      durationMs
    });
  } catch (error) {
    if (error instanceof RoomStoreError && error.code === "phase_mismatch") {
      return jsonError("draw already started or completed", 409);
    }

    const message = error instanceof Error ? error.message : String(error);

    return jsonError("failed to draw winner", 502, message);
  }
}
