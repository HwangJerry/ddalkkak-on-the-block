"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";

import { SlotMachine } from "@/components/SlotMachine";
import type { Proof, RoomEvent, RoomState } from "@/lib/types";

interface RoomViewerPageProps {
  params: Promise<{ roomId: string }>;
}

interface SnapshotResponse {
  room: PublicRoomState;
  serverNow: string;
  subscribeUrl?: string;
}

interface ApiErrorResponse {
  error?: string;
}

type PublicRoomState = Omit<RoomState, "hostTokenHash">;

const POLLING_INTERVAL_MS = 2500;
const COUNTDOWN_TICK_MS = 250;

function buildProofFilename(proof: Proof): string {
  return `lucky-draw-proof-${proof.drand.round}.json`;
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "medium"
  }).format(new Date(value));
}

function formatMs(value: number): string {
  return `${Math.max(0, value / 1000).toFixed(1)}초`;
}

async function readError(response: Response): Promise<ApiErrorResponse> {
  try {
    return (await response.json()) as ApiErrorResponse;
  } catch {
    return { error: "알 수 없는 오류가 발생했습니다." };
  }
}

function PublicCommitPanel({
  room
}: {
  room: Pick<PublicRoomState, "publicCommit">;
}) {
  const publicCommit = room.publicCommit;

  if (!publicCommit) {
    return null;
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>커밋 공개</h2>
          <p>이 커밋은 targetRound 공개 전에 관중 화면에 공개됩니다.</p>
        </div>
      </div>
      <div className="commit-details">
        <div>
          <span>commitHash</span>
          <code>{publicCommit.commitHash}</code>
        </div>
        <div>
          <span>targetRound</span>
          <strong>{publicCommit.targetRound.toLocaleString("ko-KR")}</strong>
        </div>
        <div>
          <span>committedAt</span>
          <strong>{formatDate(publicCommit.committedAt)}</strong>
        </div>
        <div>
          <span>participantsHash</span>
          <code>{publicCommit.participantsHash}</code>
        </div>
      </div>
    </section>
  );
}

function ResultActions({ proof }: { proof: Proof }) {
  return (
    <div className="button-row">
      <button
        className="button primary"
        type="button"
        onClick={() => downloadJson(buildProofFilename(proof), proof)}
      >
        proof JSON 다운로드
      </button>
      <Link className="button secondary" href="/verify">
        검증 페이지 열기
      </Link>
    </div>
  );
}

export default function RoomViewerPage({ params }: RoomViewerPageProps) {
  const { roomId } = use(params);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscribeUrl, setSubscribeUrl] = useState<string | null>(null);
  const [, setNowTick] = useState(0);
  const [localCompleted, setLocalCompleted] = useState(false);

  const correctedNow = useCallback(() => Date.now() + clockOffset, [clockOffset]);

  const fetchSnapshot = useCallback(async () => {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
      cache: "no-store"
    });

    if (!response.ok) {
      const data = await readError(response);
      throw new Error(data.error ?? "방 정보를 불러오지 못했습니다.");
    }

    const data = (await response.json()) as SnapshotResponse;
    setClockOffset(Date.parse(data.serverNow) - Date.now());
    setSubscribeUrl(data.subscribeUrl ?? null);
    setRoom(data.room);
    setLocalCompleted(data.room.phase === "result");
    setError(null);
  }, [roomId]);

  const applyRealtimeEvent = useCallback(
    (event: RoomEvent) => {
      if ("roomId" in event && event.roomId !== roomId) {
        return;
      }

      setClockOffset(Date.parse(event.serverNow) - Date.now());

      if (event.type === "commit.published") {
        setRoom((current) =>
          current
            ? {
                ...current,
                phase: current.phase === "created" ? "committed" : current.phase,
                publicCommit: event.publicCommit
              }
            : current
        );
        return;
      }

      if (event.type === "draw.started") {
        setRoom((current) =>
          current
            ? {
                ...current,
                phase: "drawing",
                draw: {
                  startedAt: event.startedAt,
                  durationMs: event.durationMs,
                  proof: event.proof
                }
              }
            : current
        );
        setLocalCompleted(false);
        return;
      }

      if (event.type === "draw.completed") {
        setRoom((current) =>
          current
            ? {
                ...current,
                phase: "result",
                result: event.result
              }
            : current
        );
        setLocalCompleted(true);
        return;
      }

      if (event.type === "room.expired") {
        setRoom((current) =>
          current
            ? {
                ...current,
                phase: "expired"
              }
            : current
        );
      }
    },
    [roomId]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadInitialSnapshot(): Promise<void> {
      try {
        await fetchSnapshot();
      } catch (loadError) {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : String(loadError);
          setError(message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadInitialSnapshot();

    return () => {
      cancelled = true;
    };
  }, [fetchSnapshot]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void fetchSnapshot().catch((pollError) => {
        const message =
          pollError instanceof Error ? pollError.message : String(pollError);
        setError(message);
      });
    }, POLLING_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [fetchSnapshot]);

  useEffect(() => {
    if (!subscribeUrl) {
      return;
    }

    const eventSource = new EventSource(subscribeUrl);
    const eventTypes: RoomEvent["type"][] = [
      "commit.published",
      "draw.started",
      "draw.completed",
      "room.expired"
    ];

    function handleEvent(message: Event): void {
      const event = JSON.parse((message as MessageEvent<string>).data) as RoomEvent;
      applyRealtimeEvent(event);
      setError(null);
    }

    eventTypes.forEach((eventType) => {
      eventSource.addEventListener(eventType, handleEvent);
    });

    eventSource.onerror = () => {
      setError("실시간 연결이 불안정해 polling snapshot으로 복원 중입니다.");
    };

    return () => {
      eventTypes.forEach((eventType) => {
        eventSource.removeEventListener(eventType, handleEvent);
      });
      eventSource.close();
    };
  }, [applyRealtimeEvent, subscribeUrl]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNowTick((current) => current + 1);
    }, COUNTDOWN_TICK_MS);

    return () => window.clearInterval(intervalId);
  }, []);

  const drawingState = (() => {
    if (!room?.draw) {
      return null;
    }

    const elapsedMs = correctedNow() - Date.parse(room.draw.startedAt);

    if (elapsedMs < 0) {
      return { status: "countdown" as const, remainingMs: -elapsedMs };
    }

    if (elapsedMs < room.draw.durationMs && !localCompleted) {
      return { status: "playing" as const, elapsedMs };
    }

    return { status: "result" as const, elapsedMs };
  })();

  const proof = room?.draw?.proof ?? null;

  return (
    <main className="page-shell">
      <div className="stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">실시간 관전</p>
            <h1>관중 화면</h1>
            <p>이 화면은 영상 스트리밍 없이 방 snapshot과 시작 시각으로 동기화됩니다.</p>
          </div>
          <Link className="button secondary" href="/verify">
            proof 검증
          </Link>
        </header>

        {loading && <section className="panel">방 정보를 불러오는 중입니다.</section>}
        {error && <p className="error-message">{error}</p>}

        {room?.phase === "expired" && (
          <section className="panel">
            <h2>방이 만료되었습니다</h2>
            <p>임시 관전 방의 보관 시간이 끝났습니다.</p>
          </section>
        )}

        {room?.phase === "created" && (
          <section className="panel">
            <h2>커밋 대기</h2>
            <p>운영자가 참가자 목록을 고정하고 커밋을 공개하면 이 화면에 표시됩니다.</p>
          </section>
        )}

        {(room?.phase === "committed" ||
          room?.phase === "waiting" ||
          room?.phase === "drawing" ||
          room?.phase === "result") && <PublicCommitPanel room={room} />}

        {room?.phase === "committed" || room?.phase === "waiting" ? (
          <section className="panel">
            <h2>추첨 대기</h2>
            <p>targetRound가 공개된 뒤 운영자가 추첨을 실행합니다.</p>
          </section>
        ) : null}

        {room?.draw && drawingState?.status === "countdown" && (
          <section className="panel">
            <h2>추첨 시작 대기</h2>
            <p>{formatMs(drawingState.remainingMs)} 후 슬롯머신이 시작됩니다.</p>
          </section>
        )}

        {room?.draw && proof && drawingState?.status === "playing" && (
          <SlotMachine
            participants={proof.participants}
            winnerIndex={proof.selection.winnerIndex}
            playback={{
              startedAt: Date.parse(room.draw.startedAt),
              correctedNow,
              durationMs: room.draw.durationMs
            }}
            onComplete={() => setLocalCompleted(true)}
          />
        )}

        {proof && drawingState?.status === "result" && (
          <section className="panel">
            <div className="result-box">
              <span>당첨자</span>
              <strong>{proof.selection.winner}</strong>
              <p>
                당첨 표 위치 {proof.selection.r} · drand 라운드{" "}
                {proof.drand.round.toLocaleString("ko-KR")}
              </p>
              <ResultActions proof={proof} />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
