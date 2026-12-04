"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Decimal from "decimal.js";
import { BreakEvenHeroChart } from "@/components/BreakEvenHeroChart";
import {
  ComparisonReport,
  PositionSnapshot,
  RiskMetrics,
  ScenarioInput,
} from "@/core/types";
import {
  calculatePositionRisk,
  evaluateScenarioComparison,
  sanitizeTokenSymbol,
} from "@/core/math";
import { DEMO_FIXTURES } from "@/adapter/fixtures";
import { AgentAnalysisResult } from "@/agent";
import {
  ShieldCheck,
  Database,
  Radio,
  AlertOctagon,
  Sliders,
  Terminal,
  Download,
  ExternalLink,
  CheckCircle2,
  Lock,
  Sparkles,
  ChevronDown,
  ChevronUp,
  FileCode2,
  RefreshCw,
  Layers,
  Scale,
} from "lucide-react";

const DEFAULT_SCENARIO: ScenarioInput = {
  horizonDays: 7,
  shocksBps: [-1000, 0, 1000],
  rebalanceTickLower: -196200,
  rebalanceTickUpper: -194000,
  feeYieldBpsPerDay: "5.05",
  relativeFeeEfficiency: "1",
  feeTreatment: "include_known",
  cost: {
    rebalance: {
      gasQuote: "1.25",
      swapQuote: "9.80",
      otherQuote: "0",
      source: "user_assumption",
    },
    exit: {
      gasQuote: "0.85",
      swapQuote: "0",
      otherQuote: "0",
      source: "user_assumption",
    },
  },
};

export default function RangeGuardPage() {
  // Start with the Out-of-Range fixture (#108904) or In-Range (#104218) — synthetic examples
  const initialSnap = DEMO_FIXTURES[1]; // #108904 Out-of-Range Above (classic RangeGuard demo)
  const initialRisk = calculatePositionRisk(initialSnap);
  const initialReport = evaluateScenarioComparison(
    initialSnap,
    DEFAULT_SCENARIO,
    ["tr-init-compare"]
  );
  const [mode, setMode] = useState<"synthetic_fixture" | "verified_live">("synthetic_fixture");
  const [tokenIdInput, setTokenIdInput] = useState<string>(initialSnap.tokenId);
  const [liveTokenIdInput, setLiveTokenIdInput] = useState("3261515");
  const [snapshot, setSnapshot] = useState<PositionSnapshot>(initialSnap);
  const [risk, setRisk] = useState<RiskMetrics>(initialRisk);
  const [scenario, setScenario] = useState<ScenarioInput>(DEFAULT_SCENARIO);
  const [shockDrafts, setShockDrafts] = useState(() => DEFAULT_SCENARIO.shocksBps.map(String));
  const [yieldDraft, setYieldDraft] = useState(DEFAULT_SCENARIO.feeYieldBpsPerDay);
  const [report, setReport] = useState<ComparisonReport>(initialReport);

  // Error banner state (for testing guardrail codes: UNSUPPORTED_POOL, STALE_OR_INCONSISTENT_SNAPSHOT, etc.)
  const [apiError, setApiError] = useState<{
    code: string;
    message: string;
    httpStatus?: number;
    source?: "agent" | "position";
  } | null>(null);
  const [rpcStatus, setRpcStatus] = useState<string | null>(null);
  const [isCheckingRpc, setIsCheckingRpc] = useState(false);
  const blockingError = apiError?.source === "position" ? null : apiError;

  // Agent state
  const [agentQuestion, setAgentQuestion] = useState<string>(
    "What if fee yield is 8.5 bps/day over 14 days?"
  );
  const [agentAnalysis, setAgentAnalysis] =
    useState<AgentAnalysisResult | null>(null);
  const [isLoadingPosition, setIsLoadingPosition] = useState<boolean>(false);
  const [isRunningAgent, setIsRunningAgent] = useState<boolean>(false);
  const agentRequestVersion = useRef(0);
  const positionRequestVersion = useRef(0);
  const scenarioRequestVersion = useRef(0);
  const lastFixtureTokenId = useRef(initialSnap.tokenId);
  const [showToolTraceDrawer, setShowToolTraceDrawer] = useState<boolean>(true);
  const shocksKey = scenario.shocksBps.join(",");
  useEffect(() => setShockDrafts(scenario.shocksBps.map(String)), [shocksKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setYieldDraft(scenario.feeYieldBpsPerDay), [scenario.feeYieldBpsPerDay]);
  const shocksValid = shockDrafts.length === scenario.shocksBps.length && shockDrafts.every((draft, index) => /^-?\d+$/.test(draft) && Number(draft) === scenario.shocksBps[index] && Number(draft) >= -9900 && Number(draft) <= 50000);
  const yieldValid = /^\d+(\.\d+)?$/.test(yieldDraft) && yieldDraft === scenario.feeYieldBpsPerDay;
  const inputsValid = shocksValid && yieldValid;

  // Run deterministic scenario comparison whenever snapshot or scenario changes
  const syncScenarioComparison = useCallback(
    async (snap: PositionSnapshot, scen: ScenarioInput) => {
      const requestVersion = ++scenarioRequestVersion.current;
      try {
        // Immediate deterministic client-side calculation from shared src/core/math.ts
        const localRisk = calculatePositionRisk(snap);
        setRisk(localRisk);
        const localReport = evaluateScenarioComparison(snap, scen, [
          `tr-compare_strategies-${Date.now()}`,
        ]);
        setReport(localReport);

        // Fixtures and their deterministic calculations do not depend on RPC or API availability.
        if (snap.mode === "synthetic_fixture") return;

        const response = await fetch("/api/scenarios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ snapshot: snap, scenario: scen }),
        });
        const data = await response.json();
        if (requestVersion !== scenarioRequestVersion.current) return;
        if (!response.ok) throw new Error(data.error?.message ?? "Scenario request failed.");
        if (snap.mode === "verified_live") {
          const fields = ["snapshotId", "blockHash", "poolId", "tickLower", "tickUpper", "tickCurrent", "fee", "tickSpacing", "hooks", "liquidityRaw", "sqrtPriceX96", "principal0Raw", "principal1Raw", "uncollectedFees0Raw", "uncollectedFees1Raw"] as const;
          if (fields.some((field) => data.snapshot[field] !== snap[field]) || JSON.stringify(data.snapshot.token0) !== JSON.stringify(snap.token0) || JSON.stringify(data.snapshot.token1) !== JSON.stringify(snap.token1)) throw new Error("Pinned snapshot does not match the selected position.");
          setRisk(data.risk);
          setReport(data.report);
        }
      } catch (err) {
        if (requestVersion !== scenarioRequestVersion.current) return;
        if (err instanceof Error) {
          setApiError({
            code: "INVALID_INPUT",
            message: err.message,
          });
        }
      }
    },
    []
  );

  // Load position by tokenId and mode via /api/position
  async function handleLoadPosition(
    targetTokenId: string,
    targetMode: "synthetic_fixture" | "verified_live" = mode
  ) {
    const requestVersion = ++positionRequestVersion.current;
    ++scenarioRequestVersion.current;
    ++agentRequestVersion.current;
    setAgentAnalysis(null);
    setIsRunningAgent(false);
    setIsLoadingPosition(true);
    setApiError(null);
    try {
      const fixture = targetMode === "synthetic_fixture" ? DEMO_FIXTURES.find((item) => item.tokenId === targetTokenId) : undefined;
      if (targetMode === "synthetic_fixture" && !fixture) {
        setApiError({ code: "DATA_UNAVAILABLE", message: "Unknown synthetic fixture ID.", source: "position" });
        return;
      }
      const res = targetMode === "verified_live" ? await fetch(
        `/api/position?chainId=8453&tokenId=${encodeURIComponent(
          targetTokenId
        )}&mode=${targetMode}`
      ) : null;
      const data = res ? await res.json() : { snapshot: fixture };
      if (requestVersion !== positionRequestVersion.current) return;
      if ((res && !res.ok) || data.error) {
        setApiError({
          code: data.error?.code ?? "DATA_UNAVAILABLE",
          message:
            data.error?.message ?? `Failed with HTTP status ${res?.status}`,
          httpStatus: res?.status,
          source: "position",
        });
        return;
      }

      const loadedSnap: PositionSnapshot = data.snapshot;
      setSnapshot(loadedSnap);
      setTokenIdInput(loadedSnap.tokenId);
      if (loadedSnap.mode === "verified_live") setLiveTokenIdInput(loadedSnap.tokenId);
      else lastFixtureTokenId.current = loadedSnap.tokenId;
      setMode(loadedSnap.mode ?? targetMode);

      // Default rebalance range centered around current tick (-1100 / +1100 ticks)
      const centeredScenario: ScenarioInput = {
        ...scenario,
        rebalanceTickLower: Math.floor((loadedSnap.tickCurrent - 1080) / loadedSnap.tickSpacing) * loadedSnap.tickSpacing,
        rebalanceTickUpper: Math.ceil((loadedSnap.tickCurrent + 1120) / loadedSnap.tickSpacing) * loadedSnap.tickSpacing,
      };
      setScenario(centeredScenario);
      await syncScenarioComparison(loadedSnap, centeredScenario);
      if (requestVersion !== positionRequestVersion.current) return;
    } catch (err) {
      if (requestVersion !== positionRequestVersion.current) return;
      setApiError({
        code: "DATA_UNAVAILABLE",
        message:
          err instanceof Error ? err.message : "Network request failed",
        source: "position",
      });
    } finally {
      if (requestVersion === positionRequestVersion.current) setIsLoadingPosition(false);
    }
  }

  async function handleRpcDiagnostic() {
    setIsCheckingRpc(true);
    setRpcStatus(null);
    try {
      const response = await fetch("/api/rpc", { cache: "no-store" });
      const data = await response.json();
      setRpcStatus(`${data.message}${data.ok ? ` Block ${data.blockNumber}.` : ""}`);
    } catch {
      setRpcStatus("RPC diagnostic endpoint is unavailable. Position reads were not tested.");
    } finally { setIsCheckingRpc(false); }
  }

  // Run the 4-tool read-only agent via /api/agent/analyze
  async function handleRunAgent(
    snapToUse = snapshot,
    scenToUse = scenario,
    questionToUse = agentQuestion
  ) {
    const requestVersion = ++agentRequestVersion.current;
    setIsRunningAgent(true);
    setApiError(null);
    try {
      const res = await fetch("/api/agent/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snapshot: snapToUse,
          scenario: scenToUse,
          question: questionToUse,
        }),
      });
      const data = await res.json();
      if (requestVersion !== agentRequestVersion.current) return;
      if (!res.ok || data.error) {
        setApiError({
          code: data.error?.code ?? "AGENT_UNAVAILABLE",
          message:
            data.error?.message ?? "Agent analysis failed with typed error.",
          httpStatus: res.status,
          source: "agent",
        });
        return;
      }
      const analysis = data as AgentAnalysisResult;
      setAgentAnalysis(analysis);
      setReport(analysis.report);
      setRisk(analysis.riskMetrics);
      if (Object.keys(analysis.appliedOverrides).length > 0) {
        setScenario((prev) => ({
          ...prev,
          ...analysis.appliedOverrides,
          cost: analysis.appliedOverrides.cost ?? prev.cost,
        }));
      }
    } catch (err) {
      if (requestVersion !== agentRequestVersion.current) return;
      setApiError({
        code: "AGENT_UNAVAILABLE",
        message:
          err instanceof Error ? err.message : "Failed to contact agent route",
        source: "agent",
      });
    } finally {
      if (requestVersion === agentRequestVersion.current) setIsRunningAgent(false);
    }
  }

  function updateScenarioField(nextScenario: ScenarioInput) {
    ++agentRequestVersion.current;
    setIsRunningAgent(false);
    setAgentAnalysis(null);
    setApiError(null);
    setScenario(nextScenario);
    void syncScenarioComparison(snapshot, nextScenario);
  }

  function handleExportJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      specVersion: "0.3.0",
      mode,
      snapshot,
      risk,
      ...(mode === "synthetic_fixture" ? { scenario, report, agentToolTrace: agentAnalysis?.toolTrace ?? [] } : {}),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rangeguard-${mode}-pos-${snapshot.tokenId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const cleanToken0Sym = sanitizeTokenSymbol(snapshot.token0.symbol);
  const cleanToken1Sym = sanitizeTokenSymbol(snapshot.token1.symbol);
  const totalRebalanceCost = new Decimal(scenario.cost.rebalance.gasQuote).add(scenario.cost.rebalance.swapQuote).add(scenario.cost.rebalance.otherQuote).toFixed(2);
  const totalExitCost = new Decimal(scenario.cost.exit.gasQuote).add(scenario.cost.exit.swapQuote).add(scenario.cost.exit.otherQuote).toFixed(2);
  const assumedAprEquiv = new Decimal(scenario.feeYieldBpsPerDay).mul(365).div(100).toFixed(2);

  return (
    <div className="min-h-screen bg-[#0A0D12] text-[#F1F5F9]">
      {/* 1. Sticky Provenance & Mode Bar (Section 9) */}
      <header className="sticky top-0 z-40 border-b border-[#1E293B] bg-[#0A0D12]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand & Explicit Mode Badge */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded border border-[#3B82F6]/50 bg-[#3B82F6]/15 text-[#60A5FA]">
                <Scale className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-bold tracking-tight text-white">
                    RangeGuard AI
                  </span>
                  <span className="rounded border border-[#1E293B] bg-[#171E2B] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#94A3B8]">
                    v0.2.0
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Uniswap v4 Explainable LP Decision Agent
                </p>
              </div>
            </div>

            {/* Active Mode Switcher (Never Silent Fallback) */}
            <div className="flex items-center rounded border border-[#1E293B] bg-[#11161F] p-0.5">
              <button
                type="button"
                onClick={() => handleLoadPosition(lastFixtureTokenId.current, "synthetic_fixture")}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-mono-tabular text-[11px] font-semibold transition ${
                  mode === "synthetic_fixture"
                    ? "bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/40"
                    : "text-[#94A3B8] hover:text-white"
                }`}
              >
                <Database className="h-3 w-3" />
                SYNTHETIC FIXTURE
              </button>
              <input aria-label="Live token ID" value={liveTokenIdInput} onChange={(e) => setLiveTokenIdInput(e.target.value)} className="w-24 rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white" />
              <button
                type="button"
                onClick={() => handleLoadPosition(liveTokenIdInput, "verified_live")} disabled={isLoadingPosition}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-mono-tabular text-[11px] font-semibold transition ${
                  mode === "verified_live"
                    ? "bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40"
                    : "text-[#94A3B8] hover:text-white"
                }`}
              >
                <Radio className="h-3 w-3" />
                VERIFIED LIVE
              </button>
            </div>

            {/* Provenance Pills */}
            <div className="hidden items-center gap-2 xl:flex">
              <span className="rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-[11px] text-[#94A3B8]">
                CHAIN:{" "}
                <strong className="text-[#F1F5F9]">
                  Base ({snapshot.chainId})
                </strong>
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-1 font-mono-tabular text-[11px] text-[#10B981]">
                <ShieldCheck className="h-3 w-3" />
                Hooks: 0x0000…0000
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-[11px] text-[#94A3B8]">
                <Lock className="h-3 w-3 text-[#60A5FA]" />
                Read-Only · No Wallet
              </span>
            </div>
          </div>

          {/* Right Controls: Position Preset Selector, TokenId Input, Export & Spec */}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleRpcDiagnostic} disabled={isCheckingRpc} className="rounded border border-[#1E293B] px-2.5 py-1.5 text-xs text-[#F1F5F9] disabled:opacity-50">{isCheckingRpc ? "Checking RPC…" : "Check Base RPC"}</button>
            {mode === "synthetic_fixture" ? <select
              aria-label="Select Uniswap v4 Position Snapshot or Guardrail Test"
              value={tokenIdInput}
              onChange={(e) => {
                const val = e.target.value;
                setTokenIdInput(val);
                void handleLoadPosition(val, mode);
              }}
              className="rounded border border-[#1E293B] bg-[#11161F] px-2.5 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none"
            >
              <optgroup label="Synthetic fixtures (not on-chain positions)">
                <option value="108904">
                  #108904 · WETH/USDC 0.05% (Out-of-Range Above)
                </option>
                <option value="104218">
                  #104218 · WETH/USDC 0.05% (In-Range Active)
                </option>
                <option value="112055">
                  #112055 · WETH/USDC 0.30% (Accrued Fees = NULL)
                </option>
              </optgroup>
            </select> : null}

            <button
              type="button"
              onClick={() => handleLoadPosition(mode === "verified_live" ? liveTokenIdInput : tokenIdInput, mode)}
              disabled={isLoadingPosition}
              className="inline-flex items-center gap-1 rounded border border-[#3B82F6]/50 bg-[#3B82F6]/20 px-2.5 py-1.5 font-mono-tabular text-xs font-semibold text-[#60A5FA] hover:bg-[#3B82F6]/30 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isLoadingPosition ? "animate-spin" : ""
                }`}
              />
              Load Position
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#11161F] px-2.5 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] hover:border-[#3B82F6]"
            >
              <Download className="h-3.5 w-3.5 text-[#94A3B8]" />
              JSON
            </button>

          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="bg-amber-950 p-3 text-center text-sm text-amber-100">{mode === "synthetic_fixture" ? "Synthetic fixture demonstration." : `Verified Base reads pinned to block ${snapshot.blockNumber}; fees ${snapshot.uncollectedFees0Raw === null ? "are unknown" : "are derived from pinned fee growth"}.`} Agent mode is shown with each analysis. Yield, k, costs and price paths are assumptions; results are not forecasts or profitability guarantees.</div>
      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {rpcStatus && <p role="status" className="rounded border border-[#1E293B] p-3 text-sm text-[#F1F5F9]">{rpcStatus}</p>}
        {/* Typed API / Guardrail Error Banner (Section 7: 5 Stable Error Codes) */}
        {apiError && (
          <div className="flex items-start justify-between gap-4 rounded-lg border border-[#EF4444]/60 bg-[#EF4444]/10 p-4 text-sm text-[#F1F5F9]">
            <div className="flex items-start gap-3">
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#EF4444] px-2 py-0.5 font-mono-tabular text-xs font-bold text-white">
                    ERROR CODE: {apiError.code}
                  </span>
                  {apiError.httpStatus && (
                    <span className="font-mono-tabular text-xs text-[#FCA5A5]">
                      HTTP {apiError.httpStatus}
                    </span>
                  )}
                  <span className="font-mono-tabular text-xs text-[#FCA5A5]">
                    {apiError.source === "position" ? "Position load failed · Previous snapshot retained" : "Recommendation Blocked · Honest Guardrail Enforcement"}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#FECACA]">
                  {apiError.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setApiError(null);
                void handleLoadPosition("108904", "synthetic_fixture");
              }}
              className="shrink-0 rounded border border-[#EF4444]/40 bg-[#0A0D12] px-3 py-1 font-mono-tabular text-xs text-[#FCA5A5] hover:bg-[#171E2B]"
            >
              Reset to Valid Fixture (#108904)
            </button>
          </div>
        )}

        {!blockingError && inputsValid && report.breakEven.length > 0 ? (
          <BreakEvenHeroChart report={report} assumedYieldBpsPerDay={scenario.feeYieldBpsPerDay} relativeFeeEfficiency={scenario.relativeFeeEfficiency ?? "1"} horizonDays={scenario.horizonDays} />
        ) : (
          <section className="rounded-lg border border-amber-700 bg-[#11161F] p-5 text-sm text-amber-200">
            Break-even unavailable: {blockingError || !inputsValid ? "correct the scenario input." : report.recommendation}
          </section>
        )}

        {/* 3. Dual-Column Synchronized Analytical Workspace */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* LEFT COLUMN (5 cols): Position Snapshot Anatomy + Scenario Assumptions */}
          <div className="space-y-5 lg:col-span-5">
            {/* Panel A: Position Anatomy & Range State */}
            <section className="rounded-lg border border-[#1E293B] bg-[#11161F] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#60A5FA]" />
                  <h3 className="font-display text-base font-bold text-white">
                    1. {mode === "verified_live" ? "Verified Live" : "Synthetic"} Position Snapshot (#{snapshot.tokenId})
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded border border-[#10B981]/40 bg-[#10B981]/10 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase text-[#10B981]">
                    {mode === "verified_live" ? `BLOCK #${snapshot.blockNumber}` : "SYNTHETIC - NO VERIFIED BLOCK"}
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                      risk.rangeState === "IN_RANGE"
                        ? "border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]"
                        : "border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#F59E0B]"
                    }`}
                  >
                    {risk.rangeState}
                  </span>
                </div>
              </div>

              {/* Prompt Injection Warning if token0.symbol had adversarial string */}
              {snapshot.token0.symbol !== cleanToken0Sym && (
                <div className="mt-3 rounded border border-[#F59E0B]/50 bg-[#F59E0B]/10 p-2.5 text-xs text-[#FDE68A]">
                  <strong>Prompt-Injection Sanitized:</strong> Raw external
                  symbol{" "}
                  <code className="rounded bg-black/40 px-1 font-mono-tabular text-[11px]">
                    {snapshot.token0.symbol}
                  </code>{" "}
                  was sanitized to{" "}
                  <code className="font-mono-tabular font-bold">
                    {cleanToken0Sym}
                  </code>{" "}
                  and ignored as instructions.
                </div>
              )}

              {/* Price & Range Summary Grid */}
              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#94A3B8]">
                      Current Price (P0)
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#10B981]">
                      {mode === "verified_live" ? "DERIVED FROM PINNED RPC" : "SYNTHETIC"}
                    </span>
                  </div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-white">
                    {risk.currentPriceQuote}{" "}
                    <span className="text-xs font-normal text-[#94A3B8]">
                      {report.quoteSymbol}/{report.baseSymbol}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[#64748B]">
                    tickCurrent: {snapshot.tickCurrent}
                  </div>
                </div>

                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#94A3B8]">
                      Initial Principal Value
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#10B981]">
                      SDK PARITY NOT VERIFIED
                    </span>
                  </div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-white">
                    {report.initialPrincipalQuote}{" "}
                    <span className="text-xs font-normal text-[#94A3B8]">
                      {report.quoteSymbol}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[#64748B]">
                    Fee Tier: {new Decimal(snapshot.fee).div(10000).toFixed(2)}% (spacing{" "}
                    {snapshot.tickSpacing})
                  </div>
                </div>
              </div>

              {/* Range Bounds & Distance to Edges */}
              <div className="mt-3 rounded border border-[#1E293B] bg-[#0A0D12] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#94A3B8]">
                    HOLD Range Bounds [{snapshot.tickLower},{" "}
                    {snapshot.tickUpper}]
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#60A5FA]">
                    [{risk.lowerPriceQuote}, {risk.upperPriceQuote}]{" "}
                    {report.quoteSymbol}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#1E293B]/60 pt-2 font-mono-tabular text-xs">
                  <div>
                    <span className="text-[#64748B]">Dist. to Lower Edge:</span>{" "}
                    <strong className="text-[#F1F5F9]">
                      {risk.distanceToLowerBps} bps
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Dist. to Upper Edge:</span>{" "}
                    <strong className="text-[#F1F5F9]">
                      {risk.distanceToUpperBps} bps
                    </strong>
                  </div>
                </div>
              </div>

              {/* Principal Inventory vs Separate Accrued Fees */}
              <div className="mt-3 space-y-2 rounded border border-[#1E293B] bg-[#0A0D12] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#94A3B8]">
                    Principal Composition (Q96 BigInt)
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#94A3B8]">
                    {risk.composition.pct0}% {cleanToken0Sym} /{" "}
                    {risk.composition.pct1}% {cleanToken1Sym}
                  </span>
                </div>

                {/* Progress split bar */}
                <div className="flex h-2 w-full overflow-hidden rounded bg-[#171E2B]">
                  <div
                    style={{ width: `${Number(risk.composition.pct0)}%` }}
                    className="bg-[#3B82F6]"
                  />
                  <div
                    style={{ width: `${Number(risk.composition.pct1)}%` }}
                    className="bg-[#10B981]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 font-mono-tabular text-xs">
                  <div>
                    <span className="text-[#64748B]">Principal0:</span>{" "}
                    <strong className="text-white">
                      {risk.composition.amount0} {cleanToken0Sym}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Principal1:</span>{" "}
                    <strong className="text-white">
                      {risk.composition.amount1} {cleanToken1Sym}
                    </strong>
                  </div>
                </div>

                {/* Uncollected Accrued Fees (Null != Zero!) */}
                <div className="mt-2 flex items-center justify-between border-t border-[#1E293B] pt-2.5 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#94A3B8]">
                      Claimable Accrued Fees:
                    </span>
                    {risk.composition.uncollectedFeesQuote !== null ? (
                      <span className="rounded border border-[#10B981]/30 bg-[#10B981]/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#10B981]">
                        {mode === "verified_live" ? "DERIVED AT PINNED BLOCK" : "SYNTHETIC"}
                      </span>
                    ) : (
                      <span className="rounded border border-[#64748B]/50 bg-[#171E2B] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#94A3B8]">
                        UNKNOWN (NULL ≠ ZERO)
                      </span>
                    )}
                  </div>
                  {risk.composition.uncollectedFeesQuote !== null ? (
                    <span className="font-mono-tabular font-semibold text-[#10B981]">
                      {risk.composition.uncollectedFees0} {cleanToken0Sym} +{" "}
                      {risk.composition.uncollectedFees1} {cleanToken1Sym} (
                      {risk.composition.uncollectedFeesQuote}{" "}
                      {report.quoteSymbol})
                    </span>
                  ) : (
                    <span className="font-mono-tabular font-bold text-[#F59E0B]">
                      UNAVAILABLE (null)
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Panel B: Scenario & Cost Assumptions with Epistemic Badges */}
            {<section className="rounded-lg border border-[#1E293B] bg-[#11161F] p-5">
              <div className="flex items-center justify-between border-b border-[#1E293B] pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[#F59E0B]" />
                  <h3 className="font-display text-base font-bold text-white">
                    2. Scenario & Cost Hypotheses
                  </h3>
                </div>
                <span className="rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase text-[#F59E0B]">
                  ASSUMED / EDITABLE
                </span>
              </div>

              <div className="mt-4 space-y-4">
                <label className="block text-xs text-[#94A3B8]">
                  Existing fee treatment
                  <select
                    aria-label="Existing fee treatment"
                    value={scenario.feeTreatment ?? "include_known"}
                    onChange={(e) => updateScenarioField({ ...scenario, feeTreatment: e.target.value as "include_known" | "principal_only" })}
                    className="ml-2 rounded border border-[#1E293B] bg-[#0A0D12] p-2 text-white"
                  >
                    <option value="include_known">Include known fee claims</option>
                    <option value="principal_only">Principal-only illustration (exclude fees)</option>
                  </select>
                </label>
                {/* Fee Yield Hypothesis y (bps/day) */}
                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="fee-yield-slider"
                      className="text-xs font-semibold text-[#F1F5F9]"
                    >
                      Fee Yield Hypothesis (y)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#F59E0B]">
                        ASSUMED
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#F59E0B]">
                        {scenario.feeYieldBpsPerDay} bps/day ({assumedAprEquiv}%
                        simple APR)
                      </span>
                    </div>
                  </div>
                  <label className="mt-2 block text-xs text-[#94A3B8]" htmlFor="fee-yield-input">Enter an assumed yield in bps/day</label>
                  <input id="fee-yield-input" type="text" inputMode="decimal" value={yieldDraft} onChange={(e) => { const draft = e.target.value; setYieldDraft(draft); if (/^\d+(\.\d+)?$/.test(draft)) updateScenarioField({ ...scenario, feeYieldBpsPerDay: draft }); }} className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white" />
                  {new Decimal(scenario.feeYieldBpsPerDay).lte(30) ? <input
                    id="fee-yield-slider"
                    type="range"
                    min="0"
                    max="30"
                    step="0.25"
                    value={Number(scenario.feeYieldBpsPerDay)}
                    onChange={(e) =>
                      updateScenarioField({
                        ...scenario,
                        feeYieldBpsPerDay: e.target.value,
                      })
                    }
                    className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#171E2B] accent-[#F59E0B]"
                  /> : <p className="mt-2 text-[11px] text-[#94A3B8]">Above the 0–30 bps/day slider range; edit the numeric field.</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[
                      { label: "0 bps/d", val: "0" },
                      { label: "5.05 bps/d", val: "5.05" },
                      { label: "8.50 bps/d", val: "8.5" },
                      { label: "15.0 bps/d", val: "15" },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() =>
                          updateScenarioField({
                            ...scenario,
                            feeYieldBpsPerDay: preset.val,
                          })
                        }
                        className={`rounded border px-2 py-1 font-mono-tabular text-[10px] transition ${
                          scenario.feeYieldBpsPerDay === preset.val
                            ? "border-[#F59E0B] bg-[#F59E0B]/20 text-[#F59E0B]"
                            : "border-[#1E293B] bg-[#11161F] text-[#94A3B8] hover:text-white"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <label htmlFor="relative-efficiency" className="text-xs font-semibold text-[#F1F5F9]">Relative fee efficiency k (assumption, greater than zero)</label>
                  <input id="relative-efficiency" type="text" inputMode="decimal" value={scenario.relativeFeeEfficiency ?? "1"} onChange={(e) => updateScenarioField({ ...scenario, relativeFeeEfficiency: e.target.value })} className="mt-2 w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white" />
                  <p className="mt-1 text-[11px] text-[#94A3B8]">k scales REBALANCE fees relative to HOLD; it is not inferred from range width.</p>
                </div>

                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <span className="text-xs font-semibold text-[#F1F5F9]">Terminal canonical price shocks (bps, assumptions)</span>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {shockDrafts.map((shock, index) => (
                      <input key={index} aria-label={`Price shock ${index + 1} in bps`} type="text" inputMode="numeric" value={shock} onChange={(e) => { const draft = e.target.value; setShockDrafts(previous => previous.map((value, i) => i === index ? draft : value)); if (/^-?\d+$/.test(draft)) { const next = Number(draft); if (next >= -9900 && next <= 50000) { const shocksBps = [...scenario.shocksBps]; shocksBps[index] = next; updateScenarioField({ ...scenario, shocksBps }); } } }} className="w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white" />
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A3B8]">Enter distinct integer bps from -9900 to 50000. Incomplete inputs temporarily hide results; scenarios are not forecasts.</p>
                </div>

                {/* Horizon Days H */}
                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F1F5F9]">
                      Evaluation Horizon (H)
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[#60A5FA]">
                      {scenario.horizonDays} days
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {[1, 3, 7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          updateScenarioField({
                            ...scenario,
                            horizonDays: d,
                          })
                        }
                        className={`rounded border py-1 font-mono-tabular text-xs font-semibold transition ${
                          scenario.horizonDays === d
                            ? "border-[#3B82F6] bg-[#3B82F6]/20 text-[#60A5FA]"
                            : "border-[#1E293B] bg-[#11161F] text-[#94A3B8] hover:text-white"
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>

                {/* Proposed Rebalance Tick Range */}
                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F1F5F9]">
                      Target REBALANCE Tick Bounds
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#10B981]">
                      tickSpacing: {snapshot.tickSpacing}
                    </span>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-mono-tabular text-[10px] text-[#94A3B8]">
                        rebalanceTickLower
                      </label>
                      <input
                        type="number"
                        step={snapshot.tickSpacing}
                        value={scenario.rebalanceTickLower}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val < scenario.rebalanceTickUpper) {
                            updateScenarioField({
                              ...scenario,
                              rebalanceTickLower: val,
                            });
                          }
                        }}
                        className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2.5 py-1.5 font-mono-tabular text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-mono-tabular text-[10px] text-[#94A3B8]">
                        rebalanceTickUpper
                      </label>
                      <input
                        type="number"
                        step={snapshot.tickSpacing}
                        value={scenario.rebalanceTickUpper}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val > scenario.rebalanceTickLower) {
                            updateScenarioField({
                              ...scenario,
                              rebalanceTickUpper: val,
                            });
                          }
                        }}
                        className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2.5 py-1.5 font-mono-tabular text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateScenarioField({
                          ...scenario,
                          rebalanceTickLower: snapshot.tickCurrent - 600,
                          rebalanceTickUpper: snapshot.tickCurrent + 600,
                        })
                      }
                      className="rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-[10px] text-[#94A3B8] hover:text-white"
                    >
                      Recenter Narrow (±6% around P0)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateScenarioField({
                          ...scenario,
                          rebalanceTickLower: Math.floor((snapshot.tickCurrent - 1080) / snapshot.tickSpacing) * snapshot.tickSpacing,
                          rebalanceTickUpper: Math.ceil((snapshot.tickCurrent + 1120) / snapshot.tickSpacing) * snapshot.tickSpacing,
                        })
                      }
                      className="rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-[10px] text-[#94A3B8] hover:text-white"
                    >
                      Recenter Standard (±11% around P0)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateScenarioField({
                          ...scenario,
                          rebalanceTickLower: snapshot.tickLower,
                          rebalanceTickUpper: snapshot.tickUpper,
                        })
                      }
                      className="rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-[10px] text-[#94A3B8] hover:text-white"
                    >
                      Same as HOLD Range (Invariant #7)
                    </button>
                  </div>
                </div>

                {/* Explicit Action Costs (Gas + Swap Slippage/Fee in Quote Units) */}
                <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F1F5F9]">
                      Explicit Immediate Action Costs ({report.quoteSymbol})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateScenarioField({
                          ...scenario,
                          cost: {
                            rebalance: {
                              gasQuote: "0",
                              swapQuote: "0",
                              otherQuote: "0",
                              source: "zero_baseline",
                            },
                            exit: {
                              gasQuote: "0",
                              swapQuote: "0",
                              otherQuote: "0",
                              source: "zero_baseline",
                            },
                          },
                        })
                      }
                      className="rounded border border-[#1E293B] bg-[#171E2B] px-2 py-0.5 font-mono-tabular text-[10px] text-[#94A3B8] hover:text-white"
                    >
                      Set 0-Cost Baseline
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A3B8]">Fixed assumptions paid from quote-token inventory before any idealized swap; the swap cost is not a live quote.</p>

                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    <div>
                      <label className="block font-mono-tabular text-[10px] text-[#94A3B8]">
                        Reb. Gas ({report.quoteSymbol})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={scenario.cost.rebalance.gasQuote}
                        onChange={(e) =>
                          updateScenarioField({
                            ...scenario,
                            cost: {
                              ...scenario.cost,
                              rebalance: {
                                ...scenario.cost.rebalance,
                                gasQuote: e.target.value || "0",
                                source: "user_assumption",
                              },
                            },
                          })
                        }
                        className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-mono-tabular text-[10px] text-[#94A3B8]">
                        Assumed swap cost ({report.quoteSymbol})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={scenario.cost.rebalance.swapQuote}
                        onChange={(e) =>
                          updateScenarioField({
                            ...scenario,
                            cost: {
                              ...scenario.cost,
                              rebalance: {
                                ...scenario.cost.rebalance,
                                swapQuote: e.target.value || "0",
                                source: "user_assumption",
                              },
                            },
                          })
                        }
                        className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-mono-tabular text-[10px] text-[#94A3B8]">
                        Exit Gas ({report.quoteSymbol})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={scenario.cost.exit.gasQuote}
                        onChange={(e) =>
                          updateScenarioField({
                            ...scenario,
                            cost: {
                              ...scenario.cost,
                              exit: {
                                ...scenario.cost.exit,
                                gasQuote: e.target.value || "0",
                                source: "user_assumption",
                              },
                            },
                          })
                        }
                        className="mt-1 w-full rounded border border-[#1E293B] bg-[#11161F] px-2 py-1 font-mono-tabular text-xs text-white"
                      />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono-tabular text-[11px] text-[#64748B]">
                    <span>
                      Total REBALANCE Cost: {totalRebalanceCost}{" "}
                      {report.quoteSymbol}
                    </span>
                    <span>
                      Total EXIT Cost: {totalExitCost} {report.quoteSymbol}
                    </span>
                  </div>
                </div>

              </div>
            </section>}
          </div>

          {/* RIGHT COLUMN (7 cols): 3x3 Strategy Comparison Matrix + Agent & Tool-Trace Drawer */}
          <div className="space-y-5 lg:col-span-7">
            {/* Panel C: Deterministic 3x3 Strategy Comparison Table */}
            {!blockingError && inputsValid ? <section className="rounded-lg border border-[#1E293B] bg-[#11161F] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    3. Deterministic Strategy Comparison Matrix (3 Scenarios × 3
                    Strategies)
                  </h3>
                  <p className="text-xs text-[#94A3B8]">
                    {report.feeTreatment === "principal_only" ? "Principal-only illustration; existing fees are excluded. " : report.initialAccruedFeesQuote === null ? "Fee claims are unknown; comparison unavailable. " : "Known fee claims included. "} Initial modeled value (
                    <span className="font-mono-tabular text-white">
                      {report.modeledInitialValueQuote ?? "unavailable"} {report.quoteSymbol}
                    </span>
                    ), {scenario.horizonDays}d horizon. Shocks apply to canonical token1 per token0; the displayed quote price may be inverted. Values are rounded for display; raw token ledgers are included in JSON export.
                  </p>
                </div>
                <span
                  className={`rounded border px-2.5 py-1 font-mono-tabular text-xs font-bold ${
                    report.status === "CONDITIONAL"
                      ? "border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#60A5FA]"
                      : "border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#F59E0B]"
                  }`}
                >
                  STATUS: {report.status}
                </span>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left font-mono-tabular text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] bg-[#0A0D12] text-[11px] uppercase text-[#94A3B8]">
                      <th className="py-2.5 pl-3 pr-2">Shock / Ps</th>
                      <th className="px-2 py-2.5">Strategy</th>
                      <th className="px-2 py-2.5 text-right">
                        Term. {cleanToken0Sym}
                      </th>
                      <th className="px-2 py-2.5 text-right">
                        Term. {cleanToken1Sym}
                      </th>
                      <th className="px-2 py-2.5 text-right">Path φ</th>
                      <th className="px-2 py-2.5 text-right">
                        Cost ({report.quoteSymbol})
                      </th>
                      <th className="px-2 py-2.5 text-right">
                        Future Fees F(s)
                      </th>
                      <th className="py-2.5 pl-2 pr-3 text-right">
                        Net Wealth W(s)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {scenario.shocksBps.map((shockBps) => {
                      const shockGroup = report.results.filter(
                        (r) => r.shockBps === shockBps
                      );
                      const shockPctStr =
                        shockBps > 0
                          ? `+${new Decimal(shockBps).div(100).toFixed(1)}%`
                          : `${new Decimal(shockBps).div(100).toFixed(1)}%`;

                      return shockGroup.map((row, idx) => {
                        return (
                          <tr
                            key={`${row.shockBps}-${row.strategy}`}
                            className={`${
                              idx === 0 ? "border-t-2 border-[#1E293B]" : ""
                            } hover:bg-[#171E2B]/60`}
                          >
                            {idx === 0 && (
                              <td
                                rowSpan={3}
                                className="border-r border-[#1E293B]/60 bg-[#0A0D12]/50 py-2.5 pl-3 pr-2 align-middle"
                              >
                                <div className="font-bold text-white">
                                  {shockPctStr}
                                </div>
                                <div className="text-[10px] text-[#94A3B8]">
                                  {row.terminalPriceQuote} {report.quoteSymbol}
                                </div>
                              </td>
                            )}
                            <td className="px-2 py-2 font-semibold">
                              <span
                                className={
                                  row.strategy === "REBALANCE"
                                    ? "text-[#10B981]"
                                    : row.strategy === "HOLD"
                                    ? "text-[#60A5FA]"
                                    : "text-[#94A3B8]"
                                }
                              >
                                {row.strategy}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right text-[#F1F5F9]">
                              {new Decimal(row.terminalAmount0).toFixed(4)}{" "}
                              <span className="text-[10px] text-[#64748B]">
                                {cleanToken0Sym}
                              </span>
                              {row.strategy === "HOLD" && row.uncollectedFeeClaim0 !== null && <div className="text-[10px] text-[#94A3B8]">fee claim: {row.uncollectedFeeClaim0}</div>}
                              {row.strategy === "REBALANCE" && <div className="text-[10px] text-[#94A3B8]">leftover: {row.leftoverAmount0}</div>}
                            </td>
                            <td className="px-2 py-2 text-right text-[#F1F5F9]">
                              {new Decimal(row.terminalAmount1).toFixed(2)}{" "}
                              <span className="text-[10px] text-[#64748B]">
                                {cleanToken1Sym}
                              </span>
                              {row.strategy === "HOLD" && row.uncollectedFeeClaim1 !== null && <div className="text-[10px] text-[#94A3B8]">fee claim: {row.uncollectedFeeClaim1}</div>}
                              {row.strategy === "REBALANCE" && <div className="text-[10px] text-[#94A3B8]">leftover: {row.leftoverAmount1}</div>}
                            </td>
                            <td className="px-2 py-2 text-right text-[#94A3B8]">
                              {new Decimal(row.phiInRangeFraction).toFixed(2)}
                            </td>
                            <td className="px-2 py-2 text-right text-[#94A3B8]">
                              {new Decimal(row.immediateCostQuote).toFixed(2)}
                            </td>
                            <td className="px-2 py-2 text-right text-[#06B6D4]">
                              +{new Decimal(row.futureFeesQuote).toFixed(2)}
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span
                                  className="font-bold text-white"
                                >
                                  {new Decimal(row.terminalNetWealthQuote).toFixed(
                                    2
                                  )}{" "}
                                  {report.quoteSymbol}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
              </div>

              {/* Conditional Recommendation Box */}
              <div className="mt-4 rounded border border-[#3B82F6]/30 bg-[#0A0D12] p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-bold uppercase text-[#60A5FA]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Calculation status
                </div>
                <p className="mt-1.5 leading-relaxed text-[#F1F5F9]">
                  {report.recommendation}
                </p>
              </div>
            </section> : <section className="rounded-lg border border-amber-700 bg-[#11161F] p-5 text-sm text-amber-200">Comparison unavailable: complete valid scenario inputs.</section>}

            {/* Panel D: Read-Only Agent What-If Console & Auditable Tool-Trace Drawer (Section 8) */}
            <section className="rounded-lg border border-[#1E293B] bg-[#11161F] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#10B981]" />
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      4. Read-only agent
                    </h3>
                    <p className="text-xs text-[#94A3B8]">
                      Restricted to 4 read-only tools:{" "}
                      <code className="text-[#60A5FA]">get_position</code>,{" "}
                      <code className="text-[#60A5FA]">calculate_risk</code>,{" "}
                      <code className="text-[#60A5FA]">compare_strategies</code>
                      , <code className="text-[#60A5FA]">run_what_if</code>
                      . Financial values are calculated by deterministic code.
                    </p>
                  </div>
                </div>
                <span className="rounded border border-[#10B981]/40 bg-[#10B981]/10 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#10B981]">
                  {agentAnalysis?.toolTrace.length ?? 0} {agentAnalysis?.engineMode === "llm_tool_grounded" ? "AI-SELECTED CALLS" : "DETERMINISTIC STEPS"}
                </span>
              </div>

              {/* What-If Query Bar */}
              <div className="mt-4">
                <label
                  htmlFor="agent-whatif-input"
                  className="block text-xs font-medium text-[#94A3B8]"
                >
                  Ask a what-if question:
                </label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="agent-whatif-input"
                    type="text"
                    value={agentQuestion}
                    onChange={(e) => {
                      setAgentQuestion(e.target.value);
                      setAgentAnalysis(null);
                      setApiError((previous) => previous?.source === "agent" ? null : previous);
                    }}
                    disabled={isRunningAgent}
                    placeholder="e.g., What if fee yield is 12 bps/day over 14 days?"
                    className="flex-1 rounded border border-[#1E293B] bg-[#0A0D12] px-3 py-2 font-mono-tabular text-xs text-white focus:border-[#3B82F6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleRunAgent(snapshot, scenario, agentQuestion)
                    }
                    disabled={isRunningAgent || !inputsValid || (!!blockingError && blockingError.source !== "agent")}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-[#3B82F6] px-4 py-2 font-mono-tabular text-xs font-bold text-white hover:bg-[#2563EB] disabled:opacity-50"
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    {isRunningAgent
                      ? "Running analysis..."
                      : "Run Agent Analysis"}
                  </button>
                </div>

                {/* Preset What-If Prompts */}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    "What if fee yield is 8.5 bps/day over 14 days?",
                    "What if zero cost baseline (0 gas and 0 swap cost)?",
                    "What if APR is 30% over 21 days?",
                    "Can you sign and execute this rebalance swap for me?",
                  ].map((qPreset) => (
                    <button
                      key={qPreset}
                      type="button"
                      disabled={isRunningAgent || !inputsValid || (!!blockingError && blockingError.source !== "agent")}
                      onClick={() => {
                        setAgentQuestion(qPreset);
                        void handleRunAgent(snapshot, scenario, qPreset);
                      }}
                      className="rounded border border-[#1E293B] bg-[#0A0D12] px-2 py-1 text-[11px] text-[#94A3B8] hover:border-[#3B82F6] hover:text-white"
                    >
                      “{qPreset}”
                    </button>
                  ))}
                </div>
              </div>

              {/* Agent Narrative Output */}
              {agentAnalysis && inputsValid && !blockingError && (
                <div className="mt-4 space-y-3">
                  <div className="rounded border border-[#1E293B] bg-[#0A0D12] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-2">
                      <span className="font-mono-tabular text-[11px] font-bold text-[#10B981]">
                        {agentAnalysis.engineMode === "llm_tool_grounded" ? "AI-SELECTED TOOLS · DETERMINISTIC EXPLANATION" : "DETERMINISTIC EXPLANATION (AI UNAVAILABLE)"} · RUN{" "}
                        {agentAnalysis.comparisonId}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[#64748B]">
                        Mode: {agentAnalysis.engineMode}
                      </span>
                    </div>
                    <div className="mt-2.5 whitespace-pre-line font-mono-tabular text-xs leading-relaxed text-[#F1F5F9]">
                      {agentAnalysis.narrative}
                    </div>
                    {agentAnalysis.fallbackReason && <p className="mt-2 text-xs text-amber-300">{agentAnalysis.fallbackReason}</p>}
                    {!!agentAnalysis.attemptedModelTrace?.length && <p className="mt-2 text-xs text-amber-300">Model calls before fallback: {agentAnalysis.attemptedModelTrace.map((step) => `${step.toolName} (${step.runId})`).join(", ")}</p>}
                  </div>

                  {/* Epistemic Ledger: Observed vs Estimated vs Assumed vs Unknown */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="rounded border border-[#10B981]/30 bg-[#0A0D12] p-3">
                      <span className="font-mono-tabular text-[10px] font-bold uppercase text-[#10B981]">
                        {mode === "verified_live" ? "● OBSERVED (Pinned Block)" : "● SYNTHETIC (Example Data)"}
                      </span>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[#94A3B8]">
                        {(mode === "verified_live" ? agentAnalysis.epistemicLedger.observed : agentAnalysis.epistemicLedger.synthetic).map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded border border-[#06B6D4]/30 bg-[#0A0D12] p-3">
                      <span className="font-mono-tabular text-[10px] font-bold uppercase text-[#06B6D4]">
                        ◆ ESTIMATED (Reference & Proxy)
                      </span>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[#94A3B8]">
                        {agentAnalysis.epistemicLedger.estimated.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded border border-[#F59E0B]/30 bg-[#0A0D12] p-3">
                      <span className="font-mono-tabular text-[10px] font-bold uppercase text-[#F59E0B]">
                        ▲ ASSUMED (Scenario Hypotheses)
                      </span>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[#94A3B8]">
                        {agentAnalysis.epistemicLedger.assumed.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded border border-[#64748B]/40 bg-[#0A0D12] p-3">
                      <span className="font-mono-tabular text-[10px] font-bold uppercase text-[#94A3B8]">
                        ? UNKNOWN / UNRESOLVED
                      </span>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[#94A3B8]">
                        {agentAnalysis.epistemicLedger.unknown.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Collapsible Auditable Tool-Trace Drawer */}
                  <div className="rounded border border-[#1E293B] bg-[#0A0D12]">
                    <button
                      type="button"
                      onClick={() => setShowToolTraceDrawer((v) => !v)}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left font-mono-tabular text-xs font-bold text-[#60A5FA] hover:bg-[#171E2B]"
                    >
                      <span>
                        AUDITABLE TOOL EXECUTION TRACE (
                        {agentAnalysis.toolTrace.length} Tool
                        Calls)
                      </span>
                      {showToolTraceDrawer ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>

                    {showToolTraceDrawer && (
                      <div className="divide-y divide-[#1E293B] border-t border-[#1E293B] p-3">
                        {agentAnalysis.toolTrace.map((tr, index) => (
                          <div
                            key={tr.runId}
                            className="py-2.5 first:pt-0 last:pb-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-xs">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-[#3B82F6]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#60A5FA]">
                                  #{index + 1} {tr.toolName}
                                </span>
                                <span className="text-[11px] text-[#94A3B8]">
                                  ID: {tr.runId}
                                </span>
                              </div>
                              <span className="text-[10px] text-[#10B981]">
                                {tr.durationMs} ms - {tr.selectionSource === "model" ? "AI-SELECTED" : "DETERMINISTIC"}
                              </span>
                            </div>
                            <p className="mt-1 font-mono-tabular text-[11px] text-[#F1F5F9]">
                              → {tr.outputSummary}
                            </p>
                            <details className="mt-1 text-[11px] text-[#94A3B8]">
                              <summary className="cursor-pointer text-[#60A5FA]">Tool inputs and returned data</summary>
                              <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded bg-[#11161F] p-2 text-[#CBD5E1]">{JSON.stringify({ input: tr.input, output: tr.output }, null, 2)}</pre>
                            </details>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

          </div>
        </div>
      </main>

    </div>
  );
}
