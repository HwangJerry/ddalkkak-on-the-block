export interface Participant {
  name: string;
  tickets: number;
}

export interface Commit {
  participantsHash: string;
  totalTickets: number;
  targetRound: number;
  drandChainHash: string;
  algoVersion: string;
  committedAt: string;
}

export interface DrandRound {
  round: number;
  randomness: string;
  signature: string;
}

export interface Proof {
  version: string;
  participants: Participant[];
  participantsHash: string;
  totalTickets: number;
  commit: {
    commitHash: string;
    committedAt: string;
    targetRound: number;
  };
  drand: {
    chainHash: string;
    round: number;
    randomness: string;
  };
  seed: string;
  selection: {
    r: string;
    rejections: number;
    winnerIndex: number;
    winner: string;
  };
  algorithm: string;
}

export type RoomPhase =
  | "created"
  | "committed"
  | "waiting"
  | "drawing"
  | "result"
  | "expired";

export interface RoomState {
  roomId: string;
  phase: RoomPhase;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
  hostTokenHash: string;
  participants?: Participant[];
  commit?: Commit;
  commitHash?: string;
  publicCommit?: {
    commitHash: string;
    participantsHash: string;
    totalTickets: number;
    targetRound: number;
    drandChainHash: string;
    committedAt: string;
  };
  draw?: {
    startedAt: string;
    durationMs: number;
    proof: Proof;
  };
  result?: {
    winnerIndex: number;
    winner: string;
    completedAt: string;
  };
}

export type RoomEvent =
  | {
      type: "room.snapshot";
      room: RoomState;
      serverNow: string;
    }
  | {
      type: "commit.published";
      roomId: string;
      publicCommit: NonNullable<RoomState["publicCommit"]>;
      serverNow: string;
    }
  | {
      type: "draw.started";
      roomId: string;
      startedAt: string;
      durationMs: number;
      proof: Proof;
      serverNow: string;
    }
  | {
      type: "draw.completed";
      roomId: string;
      result: NonNullable<RoomState["result"]>;
      serverNow: string;
    }
  | {
      type: "room.expired";
      roomId: string;
      serverNow: string;
    };
