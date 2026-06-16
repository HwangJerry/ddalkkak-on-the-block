"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { CommitPanel } from "@/components/CommitPanel";
import {
  ParticipantEditor,
  type ParticipantRow
} from "@/components/ParticipantEditor";
import { ResultPanel } from "@/components/ResultPanel";
import { SlotMachine } from "@/components/SlotMachine";
import type { Commit, Participant, Proof } from "@/lib/types";

type DrawPhase = "editing" | "committed" | "drawing" | "result";

interface CommitResponse {
  commit: Commit;
  commitHash: string;
  warnings?: Array<{ path: string; message: string }>;
}

interface DrawResponse {
  proof: Proof;
}

interface ApiErrorResponse {
  error?: string;
  currentRound?: number;
  details?: unknown;
}

const DEFAULT_FUTURE_ROUNDS = 30;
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

export default function HomePage() {
  const [participants, setParticipants] =
    useState<ParticipantRow[]>(INITIAL_PARTICIPANTS);
  const [futureRounds, setFutureRounds] = useState(DEFAULT_FUTURE_ROUNDS);
  const [phase, setPhase] = useState<DrawPhase>("editing");
  const [commit, setCommit] = useState<Commit | null>(null);
  const [commitHash, setCommitHash] = useState<string | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [isCommitLoading, setIsCommitLoading] = useState(false);

  const committedParticipants = useMemo(
    () => toParticipants(participants),
    [participants]
  );
  const isEditingDisabled = phase !== "editing";
  const isDrawing = phase === "drawing";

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

  async function handleCreateCommit(): Promise<void> {
    setCommitError(null);
    setDrawError(null);
    setIsCommitLoading(true);

    try {
      const response = await fetch("/api/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          participants: committedParticipants,
          futureRounds
        })
      });

      if (!response.ok) {
        throw new Error(formatCommitError(await readError(response)));
      }

      const data = (await response.json()) as CommitResponse;
      setCommit(data.commit);
      setCommitHash(data.commitHash);
      setPhase("committed");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setCommitError(message);
    } finally {
      setIsCommitLoading(false);
    }
  }

  async function handleDraw(): Promise<void> {
    if (!commit) {
      setDrawError("먼저 커밋을 생성하세요.");
      return;
    }

    setPhase("drawing");
    setDrawError(null);

    try {
      const response = await fetch("/api/draw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          participants: committedParticipants,
          commit
        })
      });

      if (!response.ok) {
        throw new Error(formatDrawError(await readError(response), commit.targetRound));
      }

      const data = (await response.json()) as DrawResponse;
      setProof(data.proof);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setDrawError(message);
      setPhase("committed");
    }
  }

  function handleReset(): void {
    setPhase("editing");
    setCommit(null);
    setCommitHash(null);
    setProof(null);
    setCommitError(null);
    setDrawError(null);
  }

  function handleDownloadProof(): void {
    if (proof) {
      downloadJson(buildProofFilename(proof), proof);
    }
  }

  const handleSlotComplete = useCallback(() => {
    setPhase("result");
  }, []);

  return (
    <main className="page-shell">
      <div className="stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">검증 가능한 가중치 추첨</p>
            <h1>딸깍 추첨</h1>
            <p>
              참가자와 표 개수를 고정한 뒤 drand 라운드 공개값만으로 당첨자를
              결정합니다.
            </p>
          </div>
          <Link className="button secondary" href="/verify">
            proof 검증
          </Link>
        </header>

        <div className="phase-strip" aria-label="추첨 진행 상태">
          {[
            ["editing", "입력"],
            ["committed", "커밋 공개"],
            ["drawing", "추첨"],
            ["result", "결과"]
          ].map(([value, label]) => (
            <span
              className={phase === value ? "phase active" : "phase"}
              key={value}
            >
              {label}
            </span>
          ))}
        </div>

        <ParticipantEditor
          participants={participants}
          disabled={isEditingDisabled}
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
          disabled={isEditingDisabled || isCommitLoading}
          loading={isCommitLoading}
          error={commitError}
          onChangeFutureRounds={(value) =>
            setFutureRounds(Number.isSafeInteger(value) && value > 0 ? value : 1)
          }
          onCreateCommit={handleCreateCommit}
          onReset={handleReset}
        />

        {(isDrawing || proof) && (
          <SlotMachine
            participants={proof?.participants ?? committedParticipants}
            winnerIndex={proof?.selection.winnerIndex ?? 0}
            onComplete={proof ? handleSlotComplete : undefined}
          />
        )}

        <ResultPanel
          proof={phase === "result" ? proof : null}
          drawing={isDrawing}
          drawDisabled={!commit || phase === "result"}
          drawError={drawError}
          onDraw={handleDraw}
          onDownloadProof={handleDownloadProof}
        />
      </div>
    </main>
  );
}
