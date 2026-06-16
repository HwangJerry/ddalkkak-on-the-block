import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { sha256Bytes } from "@/lib/hash";
import { selectWinner } from "@/lib/weighted-draw";

const textEncoder = new TextEncoder();

async function seedFromText(text: string): Promise<Uint8Array> {
  return sha256Bytes(textEncoder.encode(text));
}

describe("selectWinner", () => {
  it("returns the same result for the same seed and weights", async () => {
    const seed = await seedFromText("deterministic seed");
    const weights = [1n, 3n, 6n];

    await expect(selectWinner(seed, weights)).resolves.toEqual(
      await selectWinner(seed, weights)
    );
  });

  it("rejects an empty or non-positive total weight", async () => {
    const seed = await seedFromText("invalid weights");

    await expect(selectWinner(seed, [])).rejects.toThrow(
      "weights must not be empty"
    );
    await expect(selectWinner(seed, [0n, 0n])).rejects.toThrow(
      "total weight must be positive"
    );
    await expect(selectWinner(seed, [-1n, 2n])).rejects.toThrow(
      "weights must be non-negative"
    );
  });

  it("maps the accepted sample into the correct cumulative weight bucket", async () => {
    const seed = await seedFromText("cumulative bucket fixture");
    const weights = [1n, 2n, 5n, 8n];
    const result = await selectWinner(seed, weights);

    let lowerBound = 0n;
    for (let i = 0; i < result.index; i++) {
      lowerBound += weights[i];
    }
    const upperBound = lowerBound + weights[result.index];

    expect(result.r).toBeGreaterThanOrEqual(lowerBound);
    expect(result.r).toBeLessThan(upperBound);
  });

  it("uses SHA-256 rejection sampling without Math.random in the selection path", async () => {
    const source = await readFile("lib/weighted-draw.ts", "utf8");

    expect(source).not.toContain("Math.random");
    expect(source).toContain("sha256Bytes");
    expect(source).toContain("% totalWeight");
  });
});
