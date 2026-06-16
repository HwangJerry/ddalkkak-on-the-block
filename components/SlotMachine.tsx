"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { Participant } from "@/lib/types";

interface SlotMachineProps {
  participants: Participant[];
  winnerIndex: number;
  playback?: {
    startedAt: number;
    correctedNow: () => number;
    durationMs: number;
  };
  onComplete?: () => void;
}

interface ReelModel {
  strip: string[];
  target: string;
  durationMs: number;
}

const FIRST_STOP_MS = 2800;
const STOP_GAP_MS = 1800;
const REEL_DURATIONS_MS = [
  FIRST_STOP_MS,
  FIRST_STOP_MS + STOP_GAP_MS,
  FIRST_STOP_MS + STOP_GAP_MS * 2
];
export const SLOT_MACHINE_DURATION_MS =
  REEL_DURATIONS_MS[REEL_DURATIONS_MS.length - 1];
const NAME_LENGTH = 3;
const PLACEHOLDER_CHAR = "·";
const MIN_STRIP_LENGTH = 18;
const REEL_SPINS = [7, 9, 11];

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function easeOutCubic(value: number): number {
  const inverse = 1 - value;

  return 1 - inverse * inverse * inverse;
}

export function getDisplayNameChars(name: string): string[] {
  const chars = Array.from(name);

  return Array.from({ length: NAME_LENGTH }, (_, index) =>
    chars[index] ?? PLACEHOLDER_CHAR
  );
}

export function getWinnerNameChars(
  participants: Participant[],
  winnerIndex: number
): string[] {
  return getDisplayNameChars(participants[winnerIndex]?.name ?? "");
}

export function buildReelStrip(
  participants: Participant[],
  reelIndex: number,
  target: string
): string[] {
  const participantChars = participants.map(
    (participant) => getDisplayNameChars(participant.name)[reelIndex]
  );
  const fallbackChars = [
    "김",
    "이",
    "박",
    "최",
    "정",
    "한",
    "서",
    "윤",
    "오",
    "조",
    PLACEHOLDER_CHAR
  ];
  const source = [...participantChars, ...fallbackChars].filter(
    (char): char is string => typeof char === "string" && char.length > 0
  );
  const strip: string[] = [];

  for (let i = 0; strip.length < MIN_STRIP_LENGTH; i++) {
    const index = (i * (reelIndex + 2) + reelIndex) % source.length;
    strip.push(source[index]);
  }

  strip.push(target);

  return strip;
}

function buildReelModels(
  participants: Participant[],
  winnerIndex: number
): ReelModel[] {
  const targets = getWinnerNameChars(participants, winnerIndex);

  return targets.map((target, reelIndex) => ({
    target,
    durationMs: REEL_DURATIONS_MS[reelIndex],
    strip: buildReelStrip(participants, reelIndex, target)
  }));
}

function getMotionPreference(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function SlotMachine({
  participants,
  winnerIndex,
  playback,
  onComplete
}: SlotMachineProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const completedRef = useRef(false);
  const animationKey = `${participants
    .map((participant) => `${participant.name}:${participant.tickets}`)
    .join("|")}#${winnerIndex}#${playback?.startedAt ?? "local"}`;
  const reels = useMemo(
    () => buildReelModels(participants, winnerIndex),
    [participants, winnerIndex]
  );
  const totalDurationMs = playback?.durationMs ?? SLOT_MACHINE_DURATION_MS;
  const winnerName = participants[winnerIndex]?.name ?? "";

  useEffect(() => {
    completedRef.current = false;
    let frameId = 0;

    if (getMotionPreference()) {
      frameId = requestAnimationFrame(() => {
        setElapsedMs(totalDurationMs);
        completedRef.current = true;
        onComplete?.();
      });
      return () => {
        cancelAnimationFrame(frameId);
      };
    }

    const localStartedAt = performance.now();

    function tick(now: number): void {
      const rawElapsedMs = playback
        ? playback.correctedNow() - playback.startedAt
        : now - localStartedAt;
      const nextElapsedMs = clamp(rawElapsedMs, 0, totalDurationMs);
      setElapsedMs(nextElapsedMs);

      if (nextElapsedMs >= totalDurationMs) {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete?.();
        }
        return;
      }

      frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [animationKey, onComplete, playback, totalDurationMs]);

  return (
    <section className="slot-machine" aria-label="슬롯머신 추첨 연출">
      <div className="slot-machine-header">
        <div>
          <h2>슬롯머신</h2>
          <p>왼쪽부터 한 글자씩 멈추며 최종 당첨자 이름을 표시합니다.</p>
        </div>
        <span className="slot-duration">
          {(Math.min(elapsedMs, totalDurationMs) / 1000).toFixed(1)}초
        </span>
      </div>

      <div className="reel-stage" role="img" aria-label={`당첨자 ${winnerName}`}>
        {reels.map((reel, reelIndex) => {
          const progress = clamp(elapsedMs / reel.durationMs, 0, 1);
          const easedProgress = easeOutCubic(progress);
          const travel =
            REEL_SPINS[reelIndex] * reel.strip.length + reel.strip.length - 1;
          const currentIndex =
            progress >= 1
              ? reel.strip.length - 1
              : Math.floor(easedProgress * travel) % reel.strip.length;
          const translateY = `calc(${currentIndex} * var(--reel-cell) * -1)`;

          return (
            <div
              className={progress >= 1 ? "reel stopped" : "reel spinning"}
              key={`${reelIndex}-${reel.target}`}
            >
              <div
                className="reel-strip"
                style={{ transform: `translate3d(0, ${translateY}, 0)` }}
              >
                {reel.strip.map((char, charIndex) => (
                  <span className="reel-cell" key={`${char}-${charIndex}`}>
                    {char}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
