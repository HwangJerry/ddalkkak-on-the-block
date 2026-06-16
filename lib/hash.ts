type JsonPrimitive = string | number | boolean | null;
type CanonicalValue = JsonPrimitive | CanonicalValue[] | CanonicalObject;
type CanonicalObject = { [key: string]: CanonicalValue };

const textEncoder = new TextEncoder();

function normalizeJSONValue(value: unknown): CanonicalValue | undefined {
  if (value === null) {
    return null;
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeJSONValue(item) ?? null);
  }

  switch (typeof value) {
    case "string":
    case "boolean":
      return value;
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError("canonicalJSON only supports finite numbers");
      }
      return value;
    case "object": {
      const normalized: CanonicalObject = {};
      const record = value as Record<string, unknown>;

      for (const key of Object.keys(record).sort()) {
        const normalizedValue = normalizeJSONValue(record[key]);
        if (normalizedValue !== undefined) {
          normalized[key] = normalizedValue;
        }
      }

      return normalized;
    }
    case "undefined":
    case "function":
    case "symbol":
      return undefined;
    case "bigint":
      throw new TypeError("canonicalJSON does not support bigint values");
  }
}

export function canonicalJSON(value: unknown): string {
  const normalized = normalizeJSONValue(value);

  if (normalized === undefined) {
    throw new TypeError("canonicalJSON requires a JSON-serializable value");
  }

  return JSON.stringify(normalized);
}

export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const input = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(input).set(bytes);

  const digest = await crypto.subtle.digest("SHA-256", input);

  return new Uint8Array(digest);
}

export async function sha256Hex(
  input: string | Uint8Array
): Promise<string> {
  const bytes = typeof input === "string" ? textEncoder.encode(input) : input;
  const digest = await sha256Bytes(bytes);

  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}
