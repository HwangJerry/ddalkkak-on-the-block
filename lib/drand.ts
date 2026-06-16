import type { DrandRound } from "@/lib/types";
import {
  fetchBeacon,
  HttpCachingChain,
  HttpChainClient,
  type ChainOptions
} from "drand-client";

export const QUICKNET_CHAIN_HASH =
  "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
export const QUICKNET_PERIOD_SECONDS = 3;
export const QUICKNET_SCHEME = "bls-unchained-g1-rfc9380";
export const QUICKNET_GENESIS_TIME_SECONDS = 1692803367;
export const QUICKNET_PUBLIC_KEY =
  "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a";

const QUICKNET_RELAY_BASE_URLS = [
  "https://api.drand.sh",
  "https://api2.drand.sh",
  "https://drand.cloudflare.com"
];

const DRAND_OPTIONS: ChainOptions = {
  disableBeaconVerification: false,
  noCache: false,
  chainVerificationParams: {
    chainHash: QUICKNET_CHAIN_HASH,
    publicKey: QUICKNET_PUBLIC_KEY
  }
};

function getQuicknetRelayUrl(baseUrl: string): string {
  return `${baseUrl}/${QUICKNET_CHAIN_HASH}`;
}

function createClient(baseUrl: string): HttpChainClient {
  const chain = new HttpCachingChain(getQuicknetRelayUrl(baseUrl), DRAND_OPTIONS);

  return new HttpChainClient(chain, DRAND_OPTIONS);
}

function toDrandRound(beacon: DrandRound): DrandRound {
  return {
    round: beacon.round,
    randomness: beacon.randomness,
    signature: beacon.signature
  };
}

async function withRelayFallback<T>(
  fetchFromRelay: (baseUrl: string) => Promise<T>
): Promise<T> {
  const errors: string[] = [];

  for (const baseUrl of QUICKNET_RELAY_BASE_URLS) {
    try {
      return await fetchFromRelay(baseUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${baseUrl}: ${message}`);
    }
  }

  throw new Error(`all drand quicknet relays failed: ${errors.join("; ")}`);
}

export async function getLatestRound(): Promise<number> {
  const latestRound = await withRelayFallback(async (baseUrl) => {
    const beacon = await fetchBeacon(createClient(baseUrl));

    return beacon.round;
  });

  return latestRound;
}

export async function getRound(round: number): Promise<DrandRound> {
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new RangeError("round must be a positive safe integer");
  }

  return withRelayFallback(async (baseUrl) => {
    const beacon = await fetchBeacon(createClient(baseUrl), round);

    return toDrandRound(beacon);
  });
}

export function getRoundTime(round: number): Date {
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new RangeError("round must be a positive safe integer");
  }

  return new Date(
    (QUICKNET_GENESIS_TIME_SECONDS + (round - 1) * QUICKNET_PERIOD_SECONDS) *
      1000
  );
}
