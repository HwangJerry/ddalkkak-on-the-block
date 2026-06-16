import { sha256Bytes } from "@/lib/hash";

export interface WinnerSelection {
  index: number;
  r: bigint;
  rejections: number;
}

const DIGEST_BITS = 256n;
const MAX_DIGEST_VALUE = 1n << DIGEST_BITS;
const COUNTER_BYTES = 8;
const BYTE_BITS = 8n;

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const output = new Uint8Array(a.length + b.length);
  output.set(a, 0);
  output.set(b, a.length);

  return output;
}

function u64be(counter: number): Uint8Array {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new RangeError("counter must be a non-negative safe integer");
  }

  const bytes = new Uint8Array(COUNTER_BYTES);
  let value = BigInt(counter);

  for (let i = COUNTER_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(value & 0xffn);
    value >>= BYTE_BITS;
  }

  return bytes;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let value = 0n;

  for (const byte of bytes) {
    value = (value << BYTE_BITS) | BigInt(byte);
  }

  return value;
}

export async function selectWinner(
  seed: Uint8Array,
  weights: bigint[]
): Promise<WinnerSelection> {
  if (weights.length === 0) {
    throw new Error("weights must not be empty");
  }

  if (weights.some((weight) => weight < 0n)) {
    throw new Error("weights must be non-negative");
  }

  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);

  if (totalWeight <= 0n) {
    throw new Error("total weight must be positive");
  }

  const limit = (MAX_DIGEST_VALUE / totalWeight) * totalWeight;
  let counter = 0;

  for (;;) {
    const digest = await sha256Bytes(concatBytes(seed, u64be(counter)));
    const candidate = bytesToBigInt(digest);

    if (candidate < limit) {
      const r = candidate % totalWeight;
      let cumulativeWeight = 0n;

      for (let index = 0; index < weights.length; index++) {
        cumulativeWeight += weights[index];

        if (r < cumulativeWeight) {
          return { index, r, rejections: counter };
        }
      }
    }

    counter++;
  }
}
