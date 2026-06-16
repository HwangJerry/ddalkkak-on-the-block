import { NextResponse } from "next/server";

import { getRealtimeBus } from "@/lib/realtime";
import { getRoomStore } from "@/lib/room-store";
import type { RoomState } from "@/lib/types";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

type PublicRoomState = Omit<RoomState, "hostTokenHash">;

function toPublicRoomState(room: RoomState): PublicRoomState {
  const publicRoom = { ...room };
  delete (publicRoom as Partial<RoomState>).hostTokenHash;

  return publicRoom as PublicRoomState;
}

export async function GET(_request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  const store = getRoomStore();
  const realtime = getRealtimeBus();
  const room = await store.getRoom(roomId);

  if (!room) {
    return NextResponse.json(
      { error: "room not found or expired" },
      { status: 404 }
    );
  }

  const completedResult =
    room.phase === "drawing" &&
    room.draw &&
    Date.now() - Date.parse(room.draw.startedAt) >= room.draw.durationMs
      ? {
          winnerIndex: room.draw.proof.selection.winnerIndex,
          winner: room.draw.proof.selection.winner,
          completedAt: new Date(
            Date.parse(room.draw.startedAt) + room.draw.durationMs
          ).toISOString()
        }
      : null;
  const roomForSnapshot =
    completedResult
      ? await store.updateRoom(room.roomId, (current) => ({
          ...current,
          phase: "result",
          result: completedResult
        }))
      : room;

  if (completedResult) {
    await realtime.publish(roomId, {
      type: "draw.completed",
      roomId,
      result: completedResult,
      serverNow: new Date().toISOString()
    });
  }

  const subscribeUrl = await realtime.getSubscribeUrl(roomForSnapshot.roomId);

  return NextResponse.json({
    room: toPublicRoomState(roomForSnapshot),
    serverNow: new Date().toISOString(),
    subscribeUrl
  });
}
