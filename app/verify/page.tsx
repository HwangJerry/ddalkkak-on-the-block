"use client";

import Link from "next/link";
import { useState } from "react";

import { verifyProof, type ProofVerificationResult } from "@/lib/proof";
import type { DrandRound, Proof } from "@/lib/types";

const DRAND_RELAY_BASE_URLS = [
  "https://api.drand.sh",
  "https://api2.drand.sh",
  "https://drand.cloudflare.com"
];

async function fetchDrandRoundFromBrowser(
  chainHash: string,
  round: number
): Promise<DrandRound> {
  const errors: string[] = [];

  for (const baseUrl of DRAND_RELAY_BASE_URLS) {
    try {
      const response = await fetch(`${baseUrl}/${chainHash}/public/${round}`);

      if (!response.ok) {
        errors.push(`${baseUrl}: HTTP ${response.status}`);
        continue;
      }

      const body = (await response.json()) as Partial<DrandRound>;

      if (
        typeof body.round !== "number" ||
        typeof body.randomness !== "string" ||
        typeof body.signature !== "string"
      ) {
        errors.push(`${baseUrl}: 응답 형식이 올바르지 않습니다.`);
        continue;
      }

      return {
        round: body.round,
        randomness: body.randomness,
        signature: body.signature
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${baseUrl}: ${message}`);
    }
  }

  throw new Error(`drand 라운드를 가져오지 못했습니다. ${errors.join(" / ")}`);
}

function parseProofJson(value: string): Proof {
  const parsed = JSON.parse(value) as Proof;

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("proof JSON은 객체여야 합니다.");
  }

  return parsed;
}

export default function VerifyPage() {
  const [proofText, setProofText] = useState("");
  const [result, setResult] = useState<ProofVerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);

  async function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    setInputError(null);
    setResult(null);
    setProofText(await file.text());
  }

  async function handleVerify(): Promise<void> {
    setInputError(null);
    setResult(null);
    setIsVerifying(true);

    try {
      const proof = parseProofJson(proofText);
      const verification = await verifyProof(proof, (round) =>
        fetchDrandRoundFromBrowser(proof.drand.chainHash, round)
      );

      setResult(verification);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setInputError(`검증 실패: ${message}`);
    } finally {
      setIsVerifying(false);
    }
  }

  return (
    <main className="page-shell">
      <div className="stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">독립 검증</p>
            <h1>proof 검증</h1>
            <p>
              proof JSON은 이 브라우저에서만 읽습니다. 서비스 서버로 업로드하지
              않고 drand 공개 라운드와 대조합니다.
            </p>
          </div>
          <Link className="button secondary" href="/">
            추첨 화면
          </Link>
        </header>

        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>proof JSON 입력</h2>
              <p>다운로드한 파일을 올리거나 JSON 내용을 붙여넣으세요.</p>
            </div>
          </div>

          <label className="file-input">
            <span>파일 업로드</span>
            <input
              accept="application/json,.json"
              type="file"
              onChange={handleFileChange}
            />
          </label>

          <textarea
            className="proof-textarea"
            value={proofText}
            onChange={(event) => {
              setProofText(event.target.value);
              setResult(null);
              setInputError(null);
            }}
            placeholder="proof JSON을 붙여넣으세요."
          />

          <button
            className="button primary"
            type="button"
            onClick={handleVerify}
            disabled={proofText.trim().length === 0 || isVerifying}
          >
            {isVerifying ? "검증 중" : "검증 실행"}
          </button>
        </section>

        {(result || inputError) && (
          <section className={result?.ok ? "panel success" : "panel danger"}>
            <h2>{result?.ok ? "검증 성공" : "검증 실패"}</h2>
            {result?.ok && (
              <p>
                참가자 해시, drand 라운드, 시드, 가중치 선택 결과가 proof와
                일치합니다.
              </p>
            )}
            {inputError && <p className="error-message">{inputError}</p>}
            {result && !result.ok && (
              <ul className="reason-list">
                {result.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
