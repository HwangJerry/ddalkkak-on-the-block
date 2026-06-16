"use client";

import type { Participant } from "@/lib/types";

export interface ParticipantRow extends Participant {
  id: number;
}

interface ParticipantEditorProps {
  participants: ParticipantRow[];
  disabled: boolean;
  onChangeName: (id: number, name: string) => void;
  onChangeTickets: (id: number, tickets: number) => void;
  onAddParticipant: () => void;
  onRemoveParticipant: (id: number) => void;
}

export function ParticipantEditor({
  participants,
  disabled,
  onChangeName,
  onChangeTickets,
  onAddParticipant,
  onRemoveParticipant
}: ParticipantEditorProps) {
  const totalTickets = participants.reduce(
    (sum, participant) => sum + participant.tickets,
    0
  );

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>참가자</h2>
          <p>이름과 표 개수를 입력하세요. 표 개수에 비례해 당첨 확률이 정해집니다.</p>
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={onAddParticipant}
          disabled={disabled}
        >
          행 추가
        </button>
      </div>

      <div className="participant-table" aria-label="참가자 목록">
        <div className="participant-head">
          <span>이름</span>
          <span>표 개수</span>
          <span>삭제</span>
        </div>
        {participants.map((participant) => (
          <div className="participant-row" key={participant.id}>
            <input
              aria-label="참가자 이름"
              value={participant.name}
              onChange={(event) =>
                onChangeName(participant.id, event.target.value)
              }
              placeholder="김하나"
              disabled={disabled}
            />
            <input
              aria-label="표 개수"
              min={1}
              step={1}
              type="number"
              value={participant.tickets}
              onChange={(event) =>
                onChangeTickets(participant.id, event.target.valueAsNumber)
              }
              disabled={disabled}
            />
            <button
              className="icon-button"
              type="button"
              onClick={() => onRemoveParticipant(participant.id)}
              disabled={disabled || participants.length <= 1}
              aria-label={`${participant.name || "참가자"} 삭제`}
              title="삭제"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="summary-line">
        <span>총 참가자 {participants.length}명</span>
        <span>총 표 {totalTickets.toLocaleString("ko-KR")}장</span>
      </div>
    </section>
  );
}
