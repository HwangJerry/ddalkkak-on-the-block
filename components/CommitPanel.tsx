"use client";

import type { Commit } from "@/lib/types";

interface CommitPanelProps {
  commit: Commit | null;
  commitHash: string | null;
  futureRounds: number;
  disabled: boolean;
  loading: boolean;
  error: string | null;
  hideReset?: boolean;
  onChangeFutureRounds: (futureRounds: number) => void;
  onCreateCommit: () => void;
  onReset: () => void;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "medium"
  }).format(new Date(value));
}

export function CommitPanel({
  commit,
  commitHash,
  futureRounds,
  disabled,
  loading,
  error,
  hideReset = false,
  onChangeFutureRounds,
  onCreateCommit,
  onReset
}: CommitPanelProps) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>사전 커밋</h2>
          <p>참가자 목록과 목표 라운드를 먼저 고정한 뒤 추첨을 실행합니다.</p>
        </div>
      </div>

      <div className="form-grid">
        <label>
          <span>대기 라운드</span>
          <input
            min={1}
            step={1}
            type="number"
            value={futureRounds}
            onChange={(event) =>
              onChangeFutureRounds(event.target.valueAsNumber)
            }
            disabled={disabled}
          />
        </label>
      </div>

      {!commit && (
        <button
          className="button primary"
          type="button"
          onClick={onCreateCommit}
          disabled={disabled || loading}
        >
          {loading ? "커밋 생성 중" : "커밋 생성"}
        </button>
      )}

      {commit && commitHash && (
        <div className="commit-details">
          <div>
            <span>commitHash</span>
            <code>{commitHash}</code>
          </div>
          <div>
            <span>targetRound</span>
            <strong>{commit.targetRound.toLocaleString("ko-KR")}</strong>
          </div>
          <div>
            <span>committedAt</span>
            <strong>{formatDate(commit.committedAt)}</strong>
          </div>
          <div>
            <span>participantsHash</span>
            <code>{commit.participantsHash}</code>
          </div>
        </div>
      )}

      {commit && (
        <div className="notice">
          <strong>참가자에게 공개하세요.</strong>
          <span>
            commitHash와 targetRound를 추첨 전에 공유하면, 결과가 사후에 바뀌지
            않았는지 검증할 수 있습니다.
          </span>
        </div>
      )}

      {error && <p className="error-message">{error}</p>}

      {commit && !hideReset && (
        <button className="button secondary" type="button" onClick={onReset}>
          처음부터 다시 입력
        </button>
      )}
    </section>
  );
}
