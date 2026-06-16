"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";

import { CommitPanel } from "@/components/CommitPanel";
import {
  ParticipantEditor,
  type ParticipantRow
} from "@/components/ParticipantEditor";
import { SlotMachine } from "@/components/SlotMachine";
import type {
  Commit,
  Participant,
  Proof,
  RoomEvent,
  RoomState
} from "@/lib/types";

interface RoomHostPageProps {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ token?: string }>;
}

interface SnapshotResponse {
  room: PublicRoomState;
  serverNow: string;
  subscribeUrl?: string;
}

interface CommitResponse {
  room: PublicRoomState;
  commit: Commit;
  commitHash: string;
}

interface DrawResponse {
  room: PublicRoomState;
  proof: Proof;
}

interface ApiErrorResponse {
  error?: string;
  currentRound?: number;
  details?: unknown;
}

type PublicRoomState = Omit<RoomState, "hostTokenHash">;

const DEFAULT_FUTURE_ROUNDS = 30;
const POLLING_INTERVAL_MS = 2500;
const COUNTDOWN_TICK_MS = 250;
const INITIAL_PARTICIPANTS: ParticipantRow[] = [
  { id: 1, name: "김하나", tickets: 1 },
  { id: 2, name: "이두리", tickets: 1 },
  { id: 3, name: "박세나", tickets: 1 }
];

function toParticipants(rows: ParticipantRow[]): Participant[] {
  return rows.map(({ name, tickets }) => ({
    name: name.trim(),
    tickets
  }));
}

function toParticipantRows(participants: Participant[]): ParticipantRow[] {
  return participants.map((participant, index) => ({
    ...participant,
    id: index + 1
  }));
}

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

async function readError(response: Response): Promise<ApiErrorResponse> {
  try {
    return (await response.json()) as ApiErrorResponse;
  } catch {
    return { error: "알 수 없는 오류가 발생했습니다." };
  }
}

function formatCommitError(error: ApiErrorResponse): string {
  if (Array.isArray(error.details)) {
    return `커밋 생성 실패: ${error.details.join(", ")}`;
  }

  return `커밋 생성 실패: ${error.error ?? "요청을 처리하지 못했습니다."}`;
}

function formatDrawError(error: ApiErrorResponse, targetRound?: number): string {
  if (error.error === "target round not yet available") {
    const currentRound = error.currentRound?.toLocaleString("ko-KR") ?? "-";
    const target = targetRound?.toLocaleString("ko-KR") ?? "-";

    return `아직 targetRound에 도달하지 않았습니다. 현재 라운드 ${currentRound}, 목표 라운드 ${target}입니다.`;
  }

  return `추첨 실행 실패: ${error.error ?? "요청을 처리하지 못했습니다."}`;
}

function formatMs(value: number): string {
  return `${Math.max(0, value / 1000).toFixed(1)}초`;
}

export default function RoomHostPage({
  params,
  searchParams
}: RoomHostPageProps) {
  const { roomId } = use(params);
  const { token: hostToken = "" } = use(searchParams);
  const [participants, setParticipants] =
    useState<ParticipantRow[]>(INITIAL_PARTICIPANTS);
  const [futureRounds, setFutureRounds] = useState(DEFAULT_FUTURE_ROUNDS);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [subscribeUrl, setSubscribeUrl] = useState<string | null>(null);
  const [isCommitLoading, setIsCommitLoading] = useState(false);
  const [isDrawLoading, setIsDrawLoading] = useState(false);
  const [localCompleted, setLocalCompleted] = useState(false);
  const [, setNowTick] = useState(0);

  const correctedNow = useCallback(() => Date.now() + clockOffset, [clockOffset]);
  const committedParticipants = useMemo(
    () => toParticipants(participants),
    [participants]
  );
  const commit = room?.commit ?? null;
  const commitHash = room?.commitHash ?? null;
  const proof = room?.draw?.proof ?? null;
  const viewerPath = `/rooms/${encodeURIComponent(roomId)}`;
  const drawStartedAt = room?.draw ? Date.parse(room.draw.startedAt) : null;
  const drawElapsedMs =
    drawStartedAt === null ? null : correctedNow() - drawStartedAt;
  const isDrawing =
    room?.phase === "drawing" &&
    room.draw !== undefined &&
    drawElapsedMs !== null &&
    drawElapsedMs >= 0 &&
    drawElapsedMs < room.draw.durationMs &&
    !localCompleted;
  const isCountdown =
    room?.phase === "drawing" &&
    drawElapsedMs !== null &&
    drawElapsedMs < 0;
  const isResult =
    room?.phase === "result" ||
    (room?.phase === "drawing" &&
      room.draw !== undefined &&
      drawElapsedMs !== null &&
      drawElapsedMs >= room.draw.durationMs) ||
    localCompleted;
  const canEdit = room?.phase === "created";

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

    if (data.room.participants && data.room.phase !== "created") {
      setParticipants(toParticipantRows(data.room.participants));
    }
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
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error);
          setStatusMessage(message);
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
      void fetchSnapshot().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        setStatusMessage(message);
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
      setStatusMessage((current) =>
        current === "실시간 연결이 불안정해 polling snapshot으로 복원 중입니다."
          ? null
          : current
      );
    }

    eventTypes.forEach((eventType) => {
      eventSource.addEventListener(eventType, handleEvent);
    });

    eventSource.onerror = () => {
      setStatusMessage("실시간 연결이 불안정해 polling snapshot으로 복원 중입니다.");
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

  function updateParticipant(
    id: number,
    updater: (participant: ParticipantRow) => ParticipantRow
  ): void {
    setParticipants((current) =>
      current.map((participant) =>
        participant.id === id ? updater(participant) : participant
      )
    );
  }

  function handleAddParticipant(): void {
    setParticipants((current) => {
      const nextId = Math.max(...current.map((participant) => participant.id)) + 1;

      return [...current, { id: nextId, name: "", tickets: 1 }];
    });
  }

  function handleRemoveParticipant(id: number): void {
    setParticipants((current) =>
      current.length <= 1
        ? current
        : current.filter((participant) => participant.id !== id)
    );
  }

  async function handleCopyViewerLink(): Promise<void> {
    const viewerUrl = `${window.location.origin}${viewerPath}`;

    await navigator.clipboard.writeText(viewerUrl);
    setStatusMessage("관전 링크를 복사했습니다.");
  }

  async function handleCreateCommit(): Promise<void> {
    setCommitError(null);
    setDrawError(null);
    setIsCommitLoading(true);

    try {
      const response = await fetch(
        `/api/rooms/${encodeURIComponent(roomId)}/commit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            hostToken,
            participants: committedParticipants,
            futureRounds
          })
        }
      );

      if (!response.ok) {
        throw new Error(formatCommitError(await readError(response)));
      }

      const data = (await response.json()) as CommitResponse;
      setRoom(data.room);
      setStatusMessage("커밋이 공개되었습니다.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setCommitError(message);
    } finally {
      setIsCommitLoading(false);
    }
  }

  async function handleDraw(): Promise<void> {
    if (!hostToken) {
      setDrawError("운영자 토큰이 없습니다.");
      return;
    }

    setDrawError(null);
    setIsDrawLoading(true);

    try {
      const response = await fetch(
        `/api/rooms/${encodeURIComponent(roomId)}/draw`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hostToken })
        }
      );

      if (!response.ok) {
        throw new Error(formatDrawError(await readError(response), commit?.targetRound));
      }

      const data = (await response.json()) as DrawResponse;
      setRoom(data.room);
      setLocalCompleted(false);
      setStatusMessage("추첨을 시작했습니다.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setDrawError(message);
    } finally {
      setIsDrawLoading(false);
    }
  }

  function handleDownloadProof(): void {
    if (proof) {
      downloadJson(buildProofFilename(proof), proof);
    }
  }

  return (
    <main className="page-shell">
      <div className="stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">운영자 화면</p>
            <h1>방 추첨 관리</h1>
            <p>관중은 방 snapshot과 시작 시각만 받아 각자 같은 연출을 재생합니다.</p>
          </div>
          <div className="button-row">
            <button
              className="button secondary"
              type="button"
              onClick={handleCopyViewerLink}
            >
              관전 링크 복사
            </button>
            <Link className="button secondary" href={viewerPath}>
              관중 화면
            </Link>
          </div>
        </header>

        <div className="phase-strip" aria-label="방 진행 상태">
          {[
            ["created", "커밋 대기"],
            ["committed", "커밋 공개"],
            ["drawing", "추첨"],
            ["result", "결과"]
          ].map(([value, label]) => (
            <span
              className={
                room?.phase === value ||
                (value === "committed" && room?.phase === "waiting")
                  ? "phase active"
                  : "phase"
              }
              key={value}
            >
              {label}
            </span>
          ))}
        </div>

        {loading && <section className="panel">방 정보를 불러오는 중입니다.</section>}
        {statusMessage && <p className="summary-line">{statusMessage}</p>}
        {!hostToken && (
          <p className="error-message">
            운영자 토큰이 없습니다. 방 생성 시 받은 hostUrl로 접속하세요.
          </p>
        )}

        <ParticipantEditor
          participants={participants}
          disabled={!canEdit || isCommitLoading}
          onChangeName={(id, name) =>
            updateParticipant(id, (participant) => ({ ...participant, name }))
          }
          onChangeTickets={(id, tickets) =>
            updateParticipant(id, (participant) => ({
              ...participant,
              tickets: Number.isSafeInteger(tickets) && tickets > 0 ? tickets : 1
            }))
          }
          onAddParticipant={handleAddParticipant}
          onRemoveParticipant={handleRemoveParticipant}
        />

        <CommitPanel
          commit={commit}
          commitHash={commitHash}
          futureRounds={futureRounds}
          disabled={!canEdit || isCommitLoading || !hostToken}
          loading={isCommitLoading}
          error={commitError}
          hideReset
          onChangeFutureRounds={(value) =>
            setFutureRounds(Number.isSafeInteger(value) && value > 0 ? value : 1)
          }
          onCreateCommit={handleCreateCommit}
          onReset={() => undefined}
        />

        {isCountdown && drawElapsedMs !== null && (
          <section className="panel">
            <h2>추첨 시작 대기</h2>
            <p>{formatMs(-drawElapsedMs)} 후 슬롯머신이 시작됩니다.</p>
          </section>
        )}

        {room?.draw && proof && isDrawing && (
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

        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>추첨 실행</h2>
              <p>targetRound 공개 뒤 서버에서 proof를 만들고 관중에게 시작 시각을 공개합니다.</p>
            </div>
            {!proof && (
              <button
                className="button primary"
                type="button"
                onClick={handleDraw}
                disabled={
                  !hostToken ||
                  !commit ||
                  isDrawLoading ||
                  room?.phase === "drawing" ||
                  room?.phase === "result"
                }
              >
                {isDrawLoading ? "추첨 실행 중" : "추첨 실행"}
              </button>
            )}
          </div>

          {!proof && (
            <div className="empty-result">
              커밋을 만든 뒤 targetRound가 공개되면 추첨을 실행할 수 있습니다.
            </div>
          )}

          {proof && isResult && (
            <div className="result-box">
              <span>당첨자</span>
              <strong>{proof.selection.winner}</strong>
              <p>
                당첨 표 위치 {proof.selection.r} · drand 라운드{" "}
                {proof.drand.round.toLocaleString("ko-KR")}
              </p>
              <div className="button-row">
                <button
                  className="button primary"
                  type="button"
                  onClick={handleDownloadProof}
                >
                  proof JSON 다운로드
                </button>
                <Link className="button secondary" href="/verify">
                  검증 페이지 열기
                </Link>
              </div>
            </div>
          )}

          {drawError && <p className="error-message">{drawError}</p>}
        </section>
      </div>
    </main>
  );
}
