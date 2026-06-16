"use client";

import Link from "next/link";

import type { Proof } from "@/lib/types";

interface ResultPanelProps {
  proof: Proof | null;
  drawing: boolean;
  drawDisabled: boolean;
  drawError: string | null;
  onDraw: () => void;
  onDownloadProof: () => void;
}

export function ResultPanel({
  proof,
  drawing,
  drawDisabled,
  drawError,
  onDraw,
  onDownloadProof
}: ResultPanelProps) {
  const winner = proof?.selection.winner;
  const winnerTickets =
    proof === null
      ? null
      : proof.participants[proof.selection.winnerIndex]?.tickets ?? null;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>추첨 결과</h2>
          <p>목표 drand 라운드가 공개된 뒤 서버에서 proof를 생성합니다.</p>
        </div>
        {!proof && (
          <button
            className="button primary"
            type="button"
            onClick={onDraw}
            disabled={drawDisabled || drawing}
          >
            {drawing ? "추첨 실행 중" : "추첨 실행"}
          </button>
        )}
      </div>

      {!proof && (
        <div className="empty-result">
          커밋을 만든 뒤 targetRound가 공개되면 추첨을 실행할 수 있습니다.
        </div>
      )}

      {proof && (
        <div className="result-box">
          <span>당첨자</span>
          <strong>{winner}</strong>
          <p>
            당첨 표 위치 {proof.selection.r} · 보유 표{" "}
            {winnerTickets?.toLocaleString("ko-KR") ?? "-"}장
          </p>
          <div className="button-row">
            <button
              className="button primary"
              type="button"
              onClick={onDownloadProof}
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
  );
}
