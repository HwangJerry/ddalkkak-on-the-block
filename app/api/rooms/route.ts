import { NextResponse } from "next/server";

import { sha256Hex } from "@/lib/hash";
import { getRoomStore } from "@/lib/room-store";

const DEFAULT_ROOM_TTL_SECONDS = 60 * 60 * 2;
const MAX_ROOM_TTL_SECONDS = 60 * 60 * 24;
const HOST_TOKEN_BYTES = 32;
const BASE64_URL_UNSAFE = /[+/=]/g;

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

function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

  return btoa(binary).replace(BASE64_URL_UNSAFE, (char) => {
    if (char === "+") return "-";
    if (char === "/") return "_";
    return "";
  });
}

function createHostToken(): string {
  const bytes = new Uint8Array(HOST_TOKEN_BYTES);
  crypto.getRandomValues(bytes);

  return toBase64Url(bytes);
}

function parseTtlSeconds(value: unknown): number {
  if (value === undefined) {
    return DEFAULT_ROOM_TTL_SECONDS;
  }

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_ROOM_TTL_SECONDS
  ) {
    throw new Error(
      `ttlSeconds must be a positive safe integer up to ${MAX_ROOM_TTL_SECONDS}`
    );
  }

  return value;
}

export async function POST(request: Request) {
  let body: unknown = {};

  try {
    const text = await request.text();
    body = text.trim().length > 0 ? JSON.parse(text) : {};
  } catch {
    return jsonError("invalid JSON body", 400);
  }

  const record = typeof body === "object" && body !== null ? body : {};

  let ttlSeconds: number;
  try {
    ttlSeconds = parseTtlSeconds((record as Record<string, unknown>).ttlSeconds);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return jsonError("invalid ttlSeconds", 400, message);
  }

  const hostToken = createHostToken();
  const hostTokenHash = await sha256Hex(hostToken);
  const room = await getRoomStore().createRoom({
    hostTokenHash,
    ttlSeconds
  });
  const encodedToken = encodeURIComponent(hostToken);
  const roomId = encodeURIComponent(room.roomId);

  return NextResponse.json({
    roomId: room.roomId,
    hostToken,
    hostUrl: `/rooms/${roomId}/host?token=${encodedToken}`,
    viewerUrl: `/rooms/${roomId}`
  });
}
