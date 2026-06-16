import { describe, expect, it } from "vitest";

import {
  buildReelStrip,
  getDisplayNameChars,
  getWinnerNameChars
} from "@/components/SlotMachine";
import type { Participant } from "@/lib/types";

const participants: Participant[] = [
  { name: "김하나", tickets: 10 },
  { name: "이두", tickets: 3 },
  { name: "박세나", tickets: 1 }
];

describe("SlotMachine deterministic display helpers", () => {
  it("pads names shorter than three characters", () => {
    expect(getDisplayNameChars("이두")).toEqual(["이", "두", "·"]);
  });

  it("uses winnerIndex only to choose the final displayed name", () => {
    expect(getWinnerNameChars(participants, 2)).toEqual(["박", "세", "나"]);
  });

  it("builds deterministic reel strips ending with the target character", () => {
    const first = buildReelStrip(participants, 0, "박");
    const second = buildReelStrip(participants, 0, "박");

    expect(first).toEqual(second);
    expect(first.at(-1)).toBe("박");
  });
});
