import type { Commit, Participant } from "@/lib/types";

export interface ValidationWarning {
  path: string;
  message: string;
}

export interface ValidParticipants {
  participants: Participant[];
  totalTickets: number;
  warnings: ValidationWarning[];
}

export interface ValidationResult<T> {
  ok: true;
  value: T;
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
  warnings: ValidationWarning[];
}

const RECOMMENDED_NAME_LENGTH = 3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(errors: string[]): ValidationFailure {
  return { ok: false, errors, warnings: [] };
}

export function validateParticipants(
  value: unknown
): ValidationResult<ValidParticipants> | ValidationFailure {
  if (!Array.isArray(value)) {
    return fail(["participants must be an array"]);
  }

  if (value.length === 0) {
    return fail(["participants must not be empty"]);
  }

  const participants: Participant[] = [];
  const errors: string[] = [];
  const warnings: ValidationWarning[] = [];
  let totalTickets = 0;

  value.forEach((item, index) => {
    const path = `participants[${index}]`;

    if (!isRecord(item)) {
      errors.push(`${path} must be an object`);
      return;
    }

    const name = item.name;
    const tickets = item.tickets;

    if (typeof name !== "string" || name.length === 0) {
      errors.push(`${path}.name must be a non-empty string`);
      return;
    }

    if (typeof tickets !== "number" || !Number.isSafeInteger(tickets) || tickets <= 0) {
      errors.push(`${path}.tickets must be a positive safe integer`);
      return;
    }

    const nextTotalTickets = totalTickets + tickets;
    if (!Number.isSafeInteger(nextTotalTickets)) {
      errors.push("totalTickets must be a safe integer");
      return;
    }

    if (Array.from(name).length !== RECOMMENDED_NAME_LENGTH) {
      warnings.push({
        path: `${path}.name`,
        message: "name length is recommended to be 3 characters"
      });
    }

    totalTickets = nextTotalTickets;
    participants.push({
      name,
      tickets
    });
  });

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  if (totalTickets <= 0) {
    return { ok: false, errors: ["totalTickets must be positive"], warnings };
  }

  return {
    ok: true,
    value: {
      participants,
      totalTickets,
      warnings
    }
  };
}

export function validateFutureRounds(
  value: unknown
): ValidationResult<number> | ValidationFailure {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return fail(["futureRounds must be a positive safe integer"]);
  }

  return { ok: true, value };
}

export function validateCommit(
  value: unknown
): ValidationResult<Commit> | ValidationFailure {
  if (!isRecord(value)) {
    return fail(["commit must be an object"]);
  }

  const errors: string[] = [];
  const {
    participantsHash,
    totalTickets,
    targetRound,
    drandChainHash,
    algoVersion,
    committedAt
  } = value;

  if (
    typeof participantsHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(participantsHash)
  ) {
    errors.push("commit.participantsHash must be a SHA-256 hex string");
  }

  if (
    typeof totalTickets !== "number" ||
    !Number.isSafeInteger(totalTickets) ||
    totalTickets <= 0
  ) {
    errors.push("commit.totalTickets must be a positive safe integer");
  }

  if (
    typeof targetRound !== "number" ||
    !Number.isSafeInteger(targetRound) ||
    targetRound <= 0
  ) {
    errors.push("commit.targetRound must be a positive safe integer");
  }

  if (
    typeof drandChainHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(drandChainHash)
  ) {
    errors.push("commit.drandChainHash must be a SHA-256 hex string");
  }

  if (typeof algoVersion !== "string" || algoVersion.length === 0) {
    errors.push("commit.algoVersion must be a non-empty string");
  }

  if (
    typeof committedAt !== "string" ||
    Number.isNaN(Date.parse(committedAt))
  ) {
    errors.push("commit.committedAt must be an ISO8601 date string");
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings: [] };
  }

  return {
    ok: true,
    value: {
      participantsHash: participantsHash as string,
      totalTickets: totalTickets as number,
      targetRound: targetRound as number,
      drandChainHash: drandChainHash as string,
      algoVersion: algoVersion as string,
      committedAt: committedAt as string
    }
  };
}
