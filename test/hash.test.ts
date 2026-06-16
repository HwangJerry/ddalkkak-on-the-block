import { describe, expect, it } from "vitest";

import { canonicalJSON, sha256Hex } from "@/lib/hash";

describe("canonicalJSON", () => {
  it("sorts object keys recursively so key order does not affect hashes", async () => {
    const first = {
      name: "김민준",
      nested: { z: true, a: 1 },
      tickets: 3
    };
    const second = {
      tickets: 3,
      nested: { a: 1, z: true },
      name: "김민준"
    };

    expect(canonicalJSON(first)).toBe(canonicalJSON(second));
    await expect(sha256Hex(canonicalJSON(first))).resolves.toBe(
      await sha256Hex(canonicalJSON(second))
    );
  });

  it("preserves array order", () => {
    const first = canonicalJSON([{ name: "김민준" }, { name: "이서준" }]);
    const second = canonicalJSON([{ name: "이서준" }, { name: "김민준" }]);

    expect(first).not.toBe(second);
    expect(first).toBe('[{"name":"김민준"},{"name":"이서준"}]');
  });

  it("serializes nested object keys in sorted order without whitespace", () => {
    const value = {
      z: 1,
      a: {
        d: true,
        b: "고정",
        c: undefined
      },
      m: [3, { y: null, x: false }]
    };

    expect(canonicalJSON(value)).toBe(
      '{"a":{"b":"고정","d":true},"m":[3,{"x":false,"y":null}],"z":1}'
    );
  });

  it("rejects values that cannot be represented in canonical JSON", () => {
    expect(() => canonicalJSON(1n)).toThrow(
      "canonicalJSON does not support bigint values"
    );
    expect(() => canonicalJSON(undefined)).toThrow(
      "canonicalJSON requires a JSON-serializable value"
    );
  });

  it("uses canonical participant serialization for participant hashes", async () => {
    const participants = [
      { tickets: 5, name: "김민준" },
      { name: "이서준", tickets: 2 }
    ];

    await expect(sha256Hex(canonicalJSON(participants))).resolves.toMatch(
      /^[0-9a-f]{64}$/
    );
  });
});
