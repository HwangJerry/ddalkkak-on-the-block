import type { RoomPhase, RoomState } from "@/lib/types";

export interface RoomStore {
  createRoom(input: {
    hostTokenHash: string;
    ttlSeconds: number;
  }): Promise<RoomState>;
  getRoom(roomId: string): Promise<RoomState | null>;
  updateRoom(
    roomId: string,
    updater: (current: RoomState) => RoomState,
    options?: { expectedPhase?: RoomPhase | RoomPhase[] }
  ): Promise<RoomState>;
  touchRoom(roomId: string, ttlSeconds: number): Promise<void>;
  expireRoom(roomId: string): Promise<void>;
}

export class RoomStoreError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "phase_mismatch"
  ) {
    super(message);
  }
}

const ROOM_ID_BYTES = 12;
const BASE64_URL_UNSAFE = /[+/=]/g;

function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

  return btoa(binary).replace(BASE64_URL_UNSAFE, (char) => {
    if (char === "+") return "-";
    if (char === "/") return "_";
    return "";
  });
}

function createRandomId(): string {
  const bytes = new Uint8Array(ROOM_ID_BYTES);
  crypto.getRandomValues(bytes);

  return toBase64Url(bytes);
}

function getExpiresAt(ttlSeconds: number): string {
  return new Date(Date.now() + ttlSeconds * 1000).toISOString();
}

function isExpired(room: RoomState): boolean {
  return Date.parse(room.expiresAt) <= Date.now();
}

function matchesExpectedPhase(
  phase: RoomPhase,
  expectedPhase: RoomPhase | RoomPhase[] | undefined
): boolean {
  if (expectedPhase === undefined) {
    return true;
  }

  return Array.isArray(expectedPhase)
    ? expectedPhase.includes(phase)
    : expectedPhase === phase;
}

class InMemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, RoomState>();

  async createRoom(input: {
    hostTokenHash: string;
    ttlSeconds: number;
  }): Promise<RoomState> {
    const now = new Date().toISOString();
    let roomId = createRandomId();

    while (this.rooms.has(roomId)) {
      roomId = createRandomId();
    }

    const room: RoomState = {
      roomId,
      phase: "created",
      createdAt: now,
      expiresAt: getExpiresAt(input.ttlSeconds),
      updatedAt: now,
      hostTokenHash: input.hostTokenHash
    };

    this.rooms.set(roomId, room);

    return room;
  }

  async getRoom(roomId: string): Promise<RoomState | null> {
    const room = this.rooms.get(roomId);

    if (!room) {
      return null;
    }

    if (isExpired(room)) {
      this.rooms.delete(roomId);
      return null;
    }

    return room;
  }

  async updateRoom(
    roomId: string,
    updater: (current: RoomState) => RoomState,
    options?: { expectedPhase?: RoomPhase | RoomPhase[] }
  ): Promise<RoomState> {
    const current = await this.getRoom(roomId);

    if (!current) {
      throw new RoomStoreError("room not found or expired", "not_found");
    }

    if (!matchesExpectedPhase(current.phase, options?.expectedPhase)) {
      throw new RoomStoreError("room phase mismatch", "phase_mismatch");
    }

    const updated = {
      ...updater(current),
      roomId: current.roomId,
      createdAt: current.createdAt,
      hostTokenHash: current.hostTokenHash,
      updatedAt: new Date().toISOString()
    };

    this.rooms.set(roomId, updated);

    return updated;
  }

  async touchRoom(roomId: string, ttlSeconds: number): Promise<void> {
    const current = await this.getRoom(roomId);

    if (!current) {
      throw new RoomStoreError("room not found or expired", "not_found");
    }

    this.rooms.set(roomId, {
      ...current,
      expiresAt: getExpiresAt(ttlSeconds),
      updatedAt: new Date().toISOString()
    });
  }

  async expireRoom(roomId: string): Promise<void> {
    const current = this.rooms.get(roomId);

    if (!current) {
      return;
    }

    this.rooms.set(roomId, {
      ...current,
      phase: "expired",
      expiresAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }
}

declare global {
  var __luckyDrawRoomStore: RoomStore | undefined;
}

export function getRoomStore(): RoomStore {
  const existing = globalThis.__luckyDrawRoomStore;

  if (existing) {
    return existing;
  }

  // Development-only coordination store. Serverless instances do not share this
  // memory, so production should replace RoomStore with Redis/KV/Durable Object.
  const store = new InMemoryRoomStore();
  globalThis.__luckyDrawRoomStore = store;

  return store;
}
