import { describe, expect, it } from "vitest";

import type { Participant } from "@/lib/types";

describe("scaffold", () => {
  it("exposes the shared participant type shape", () => {
    const participant = {
      name: "김민준",
      tickets: 1
    } satisfies Participant;

    expect(participant.tickets).toBe(1);
  });
});
