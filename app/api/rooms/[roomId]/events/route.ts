import { getRealtimeBus } from "@/lib/realtime";
import { getRoomStore } from "@/lib/room-store";
import type { RoomEvent } from "@/lib/types";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

const HEARTBEAT_INTERVAL_MS = 15_000;

function encodeSseEvent(event: RoomEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function GET(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  const room = await getRoomStore().getRoom(roomId);

  if (!room) {
    return Response.json(
      { error: "room not found or expired" },
      { status: 404 }
    );
  }

  const encoder = new TextEncoder();
  const bus = getRealtimeBus();
  let unsubscribe: (() => void) | null = null;
  let heartbeatId: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      function enqueue(text: string): void {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      }

      function close(): void {
        if (closed) {
          return;
        }

        closed = true;
        unsubscribe?.();

        if (heartbeatId) {
          clearInterval(heartbeatId);
        }

        try {
          controller.close();
        } catch {
          // The browser may already have closed the connection.
        }
      }

      unsubscribe = bus.subscribe(roomId, (event) => {
        enqueue(encodeSseEvent(event));

        if (event.type === "room.expired") {
          close();
        }
      });

      request.signal.addEventListener("abort", close, { once: true });
      enqueue("retry: 2500\n\n");
      enqueue(`: connected ${new Date().toISOString()}\n\n`);

      heartbeatId = setInterval(() => {
        void getRoomStore()
          .getRoom(roomId)
          .then((currentRoom) => {
            if (!currentRoom) {
              enqueue(
                encodeSseEvent({
                  type: "room.expired",
                  roomId,
                  serverNow: new Date().toISOString()
                })
              );
              close();
              return;
            }

            enqueue(`: heartbeat ${new Date().toISOString()}\n\n`);
          })
          .catch(() => {
            enqueue(`: heartbeat ${new Date().toISOString()}\n\n`);
          });
      }, HEARTBEAT_INTERVAL_MS);
    },
    cancel() {
      unsubscribe?.();

      if (heartbeatId) {
        clearInterval(heartbeatId);
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no"
    }
  });
}
