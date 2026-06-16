import type { RoomEvent } from "@/lib/types";

type RoomEventListener = (event: RoomEvent) => void;
type Unsubscribe = () => void;

export interface RealtimeBus {
  publish(roomId: string, event: RoomEvent): Promise<void>;
  getSubscribeUrl(roomId: string): Promise<string>;
  subscribe(roomId: string, listener: RoomEventListener): Unsubscribe;
}

class InMemoryRealtimeBus implements RealtimeBus {
  private readonly listenersByRoom = new Map<string, Set<RoomEventListener>>();

  async publish(roomId: string, event: RoomEvent): Promise<void> {
    const listeners = this.listenersByRoom.get(roomId);

    if (!listeners) {
      return;
    }

    for (const listener of Array.from(listeners)) {
      listener(event);
    }

    return;
  }

  async getSubscribeUrl(roomId: string): Promise<string> {
    return `/api/rooms/${encodeURIComponent(roomId)}/events`;
  }

  subscribe(roomId: string, listener: RoomEventListener): Unsubscribe {
    const listeners = this.listenersByRoom.get(roomId) ?? new Set();
    listeners.add(listener);
    this.listenersByRoom.set(roomId, listeners);

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        this.listenersByRoom.delete(roomId);
      }
    };
  }
}

declare global {
  var __luckyDrawRealtimeBus: RealtimeBus | undefined;
}

export function getRealtimeBus(): RealtimeBus {
  const existing = globalThis.__luckyDrawRealtimeBus;

  if (existing) {
    return existing;
  }

  // In-process SSE is only a lightweight development adapter. Vercel/serverless
  // can split requests across instances and may not keep long-lived responses
  // reliable, so production should replace this with Redis/KV pub-sub, Durable
  // Objects, or a managed realtime service. Clients keep polling snapshots as
  // the default recovery path when this stream is absent or interrupted.
  const bus = new InMemoryRealtimeBus();
  globalThis.__luckyDrawRealtimeBus = bus;

  return bus;
}
