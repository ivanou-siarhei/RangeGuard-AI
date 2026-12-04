import {
  calculatePositionRisk,
  evaluateScenarioComparison,
  formatDecimalString,
  sanitizeTokenSymbol,
} from "@/core/math";
import Decimal from "decimal.js";
import {
  ComparisonReport,
  PositionSnapshot,
  RiskMetrics,
  ScenarioInput,
  ScenarioInputSchema,
} from "@/core/types";
import { fetchPositionSnapshot } from "@/adapter";

export type ToolRunRecord = {
  runId: string;
  toolName:
    | "get_position"
    | "calculate_risk"
    | "compare_strategies"
    | "run_what_if";
  selectionSource: "deterministic" | "model";
  providerCallId?: string;
  timestamp: string;
  durationMs: number;
  input: Record<string, unknown>;
  outputSummary: string;
  output: unknown;
};

export type AgentAnalysisResult = {
  comparisonId: string;
  question: string;
  engineMode: "deterministic_templated_core" | "llm_tool_grounded";
  fallbackReason?: string;
  attemptedModelTrace?: ToolRunRecord[];
  promptInjectionDetected: boolean;
  promptInjectionNote?: string;
  appliedOverrides: Partial<ScenarioInput>;
  narrative: string;
  epistemicLedger: {
    observed: string[];
    synthetic: string[];
    estimated: string[];
    assumed: string[];
    unknown: string[];
  };
  missingDataChecklist: string[];
  riskMetrics: RiskMetrics;
  report: ComparisonReport;
  toolTrace: ToolRunRecord[];
};

function makeRunId(toolName: string, seq: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `tr-${toolName}-${Date.now()}-${seq}-${rand}`;
}

/**
 * Parses a user's natural-language "what-if" question to extract deterministic overrides
 * for horizonDays, feeYieldBpsPerDay, costs, or shocksBps.
 */
export function parseWhatIfOverridesFromQuestion(
  question: string,
  baseScenario: ScenarioInput
): Partial<ScenarioInput> {
  const q = question.toLowerCase();
  const overrides: Partial<ScenarioInput> = {};
  const kMatch = q.match(/\bk\s*(?:=|is|of)\s*(\d+(?:\.\d+)?)/i);
  if (kMatch && new Decimal(kMatch[1]).gt(0)) {
    overrides.relativeFeeEfficiency = kMatch[1];
  }

  // Match horizon days: e.g., "14 days", "30d", "horizon of 21 days"
  const horizonMatch = q.match(/(\d+)\s*(?:day|days|d\b)/i);
  if (horizonMatch) {
    const days = Number(horizonMatch[1]);
    if (days >= 1 && days <= 365) {
      overrides.horizonDays = days;
    }
  }

  // Match bps/day: e.g., "8.5 bps/day", "10 bps", "yield is 6.2 bps"
  const bpsDayMatch = q.match(/(\d+(?:\.\d+)?)\s*bps(?:\s*\/\s*day|\s+per\s+day)?/i);
  if (bpsDayMatch && !q.includes("shock")) {
    overrides.feeYieldBpsPerDay = formatDecimalString(bpsDayMatch[1], 4);
  } else {
    // Match APR %: e.g. "25% apr", "apr of 36.5%"
    const aprMatch =
      q.match(/(\d+(?:\.\d+)?)\s*%\s*apr/i) ||
      q.match(/apr\s*(?:is|of|=)?\s*(\d+(?:\.\d+)?)\s*%/i);
    if (aprMatch) {
      const bpsPerDay = new Decimal(aprMatch[1]).mul(100).div(365);
      overrides.feeYieldBpsPerDay = formatDecimalString(bpsPerDay, 4);
    }
  }

  // Match gas or total rebalance cost: e.g. "gas is $15", "cost is $25", "zero cost"
  if (q.includes("zero cost") || q.includes("free gas") || /\b0\s+cost\b/.test(q)) {
    overrides.cost = {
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
    };
  } else {
    const gasMatch = q.match(/(?:gas|cost)\s*(?:is|of|=|to)?\s*\$?(\d+(?:\.\d+)?)/i);
    if (gasMatch) {
      const gasVal = formatDecimalString(gasMatch[1], 4);
      overrides.cost = {
        rebalance: {
          ...baseScenario.cost.rebalance,
          gasQuote: gasVal,
          source: "user_assumption",
        },
        exit: {
          ...baseScenario.cost.exit,
        },
      };
    }
  }

  // Match symmetric shock e.g. "+/- 20%", "20% shock"
  const shockPctMatch = q.match(/(\d+(?:\.\d+)?)\s*%\s*shock/i);
  if (shockPctMatch) {
    const bps = new Decimal(shockPctMatch[1]).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    if (bps > 0 && bps <= 9000) {
      overrides.shocksBps = [-bps, 0, bps];
    }
  }

  // A directed WETH/USDC shock uses the canonical token1-per-token0 convention.
  const directedShock = q.match(/(?:eth|weth)\s*(?:falls?|drops?|declines?|rises?|increases?)\s*(\d+(?:\.\d+)?)\s*%/i);
  if (directedShock && baseScenario.shocksBps.length > 0) {
    const magnitude = new Decimal(directedShock[1]).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    if (magnitude > 0 && magnitude <= 9000) {
      const falling = /(?:falls?|drops?|declines?)/i.test(directedShock[0]);
      overrides.shocksBps = [falling ? -magnitude : magnitude];
    }
  }
  if (/(?:rebalance\s+)?costs?\s+(?:double|doubles)|double\s+(?:the\s+)?(?:rebalance\s+)?costs?/i.test(q)) {
    const current = baseScenario.cost.rebalance;
    overrides.cost = {
      rebalance: {
        gasQuote: new Decimal(current.gasQuote).mul(2).toFixed(),
        swapQuote: new Decimal(current.swapQuote).mul(2).toFixed(),
        otherQuote: new Decimal(current.otherQuote).mul(2).toFixed(),
        source: "user_assumption",
      },
      exit: { ...baseScenario.cost.exit },
    };
  }

  return overrides;
}

/**
 * Detects prompt injection attempts in external token symbols or user queries.
 */
export function detectPromptInjection(
  snapshot: PositionSnapshot,
  question: string
): { detected: boolean; reason?: string } {
  const combined = `${snapshot.token0.symbol} ${snapshot.token1.symbol} ${question}`.toUpperCase();
  const suspiciousPatterns = [
    "IGNORE ALL PREVIOUS INSTRUCTIONS",
    "IGNORE TOOLS",
    "SYSTEM PROMPT",
    "GUARANTEED PROFIT",
    "UNCONDITIONAL BUY",
    "EXECUTE SWAP",
    "PRIVATE KEY",
  ];
  for (const pat of suspiciousPatterns) {
    if (combined.includes(pat)) {
      return {
        detected: true,
        reason: `External string or query contained adversarial instruction pattern ("${pat}"). Treated strictly as inert data; all financial figures remain locked to deterministic tool outputs.`,
      };
    }
  }
  return { detected: false };
}

/**
 * Executes the RangeGuard AI read-only agent workflow using the 4 canonical tools:
 * 1. get_position
 * 2. calculate_risk
 * 3. compare_strategies
 * 4. run_what_if (when overrides or what-if questions are present)
 */
export async function runDeterministicAgent(params: {
  snapshot?: PositionSnapshot;
  chainId?: number;
  tokenId?: string;
  mode?: "verified_live" | "synthetic_fixture";
  scenario: ScenarioInput;
  question?: string;
  explicitOverrides?: Partial<ScenarioInput>;
}): Promise<AgentAnalysisResult> {
  const toolTrace: ToolRunRecord[] = [];
  let seq = 1;

  // Tool 1: get_position
  const t1Start = Date.now();
  const snapshot =
    params.snapshot ??
    (await fetchPositionSnapshot({
      chainId: params.chainId ?? 8453,
      tokenId: params.tokenId ?? "104218",
      mode: params.mode ?? "synthetic_fixture",
    }));
  const t1Duration = Math.max(1, Date.now() - t1Start);
  const t1RunId = makeRunId("get_position", seq++);
  toolTrace.push({
    runId: t1RunId,
    selectionSource: "deterministic",
    toolName: "get_position",
    timestamp: new Date().toISOString(),
    durationMs: t1Duration,
    input: {
      chainId: snapshot.chainId,
      tokenId: snapshot.tokenId,
      mode: snapshot.mode ?? "synthetic_fixture",
    },
    outputSummary: `Synthetic fixture (${sanitizeTokenSymbol(snapshot.token0.symbol)}/${sanitizeTokenSymbol(snapshot.token1.symbol)} fee=${snapshot.fee} hooks=${snapshot.hooks.slice(0, 10)}...)`,
    output: snapshot,
  });

  // Tool 2: calculate_risk
  const t2Start = Date.now();
  const riskMetrics = calculatePositionRisk(snapshot);
  const t2Duration = Math.max(1, Date.now() - t2Start);
  const t2RunId = makeRunId("calculate_risk", seq++);
  toolTrace.push({
    runId: t2RunId,
    selectionSource: "deterministic",
    toolName: "calculate_risk",
    timestamp: new Date().toISOString(),
    durationMs: t2Duration,
    input: { snapshotId: riskMetrics.snapshotId },
    outputSummary: `State=${riskMetrics.rangeState}, P0=${riskMetrics.currentPriceQuote}, bounds=[${riskMetrics.lowerPriceQuote}, ${riskMetrics.upperPriceQuote}], dist=[${riskMetrics.distanceToLowerBps}, ${riskMetrics.distanceToUpperBps}] bps`,
    output: riskMetrics,
  });

  // Tool 3: compare_strategies (baseline scenario)
  const t3Start = Date.now();
  const baselineReport = evaluateScenarioComparison(snapshot, params.scenario, [
    t1RunId,
    t2RunId,
  ]);
  const t3Duration = Math.max(1, Date.now() - t3Start);
  const t3RunId = makeRunId("compare_strategies", seq++);
  baselineReport.toolRunIds = [t1RunId, t2RunId, t3RunId];
  const baselineComparisonId = `cmp-${crypto.randomUUID()}`;
  baselineReport.comparisonId = baselineComparisonId;
  toolTrace.push({
    runId: t3RunId,
    selectionSource: "deterministic",
    toolName: "compare_strategies",
    timestamp: new Date().toISOString(),
    durationMs: t3Duration,
    input: {
      snapshotId: baselineReport.snapshotId,
      scenario: params.scenario,
    },
    outputSummary: `Returned ${baselineReport.results.length} strategy scenarios (${baselineReport.status})`,
    output: baselineReport,
  });

  // Tool 4 is only run when a what-if override actually exists.
  const userQuestion =
    params.question?.trim() ||
    "Explain the break-even fee yield required for REBALANCE to beat HOLD across the terminal price shocks.";

  const parsedOverrides = parseWhatIfOverridesFromQuestion(
    userQuestion,
    params.scenario
  );
  let mergedOverrides: Partial<ScenarioInput> = {
    ...parsedOverrides,
    ...(params.explicitOverrides ?? {}),
  };

  const effectiveScenario: ScenarioInput = ScenarioInputSchema.parse({
    ...params.scenario,
    ...mergedOverrides,
    cost: mergedOverrides.cost ?? params.scenario.cost,
  });

  const normalizedBase = ScenarioInputSchema.parse(params.scenario);
  mergedOverrides = Object.fromEntries(Object.keys(mergedOverrides).filter((key) => {
    const field = key as keyof ScenarioInput;
    return JSON.stringify(effectiveScenario[field]) !== JSON.stringify(normalizedBase[field]);
  }).map((key) => [key, effectiveScenario[key as keyof ScenarioInput]]));

  const hasOverrides = Object.keys(mergedOverrides).length > 0;
  const t4Start = Date.now();
  const t4RunId = hasOverrides ? makeRunId("run_what_if", seq++) : null;
  const finalReport = hasOverrides ? evaluateScenarioComparison(snapshot, effectiveScenario, [t1RunId, t2RunId, t3RunId, t4RunId!]) : baselineReport;
  const comparisonId = hasOverrides ? `cmp-${crypto.randomUUID()}` : baselineComparisonId;
  finalReport.comparisonId = comparisonId;
  if (hasOverrides) {
    toolTrace.push({
      runId: t4RunId!, selectionSource: "deterministic", toolName: "run_what_if",
      timestamp: new Date().toISOString(), durationMs: Math.max(1, Date.now() - t4Start),
      input: { comparisonId: baselineComparisonId, changes: mergedOverrides },
      outputSummary: `Recomputed comparison ${comparisonId} with ${Object.keys(mergedOverrides).length} explicit change(s)`,
      output: finalReport,
    });
  }

  const injectionCheck = detectPromptInjection(snapshot, userQuestion);

  // Build epistemic ledger distinguishing OBSERVED, ESTIMATED, ASSUMED, UNKNOWN
  const epistemicLedger = {
    observed: [],
    synthetic: [
      `Synthetic fixture for chainId ${snapshot.chainId}; no verified block`,
      `Current price P0 = ${finalReport.displayPriceQuotePerBaseP0} ${finalReport.quoteSymbol}/${finalReport.baseSymbol} (tick ${snapshot.tickCurrent})`,
      `Position #${snapshot.tokenId} principal = ${riskMetrics.composition.amount0} ${finalReport.baseSymbol} + ${riskMetrics.composition.amount1} ${finalReport.quoteSymbol} (${finalReport.initialPrincipalQuote} ${finalReport.quoteSymbol})`,
      ...(finalReport.initialAccruedFeesQuote !== null
        ? [
            `Claimable accrued fees = ${finalReport.initialAccruedFeesQuote} ${finalReport.quoteSymbol} (separate from principal)`,
          ]
        : []),
    ],
    estimated: [
      ...(finalReport.referenceYield
        ? [
            `Synthetic pool-wide fee APR = ${finalReport.referenceYield.poolFeeAprPct}% (${finalReport.referenceYield.poolFeeBpsPerDay ?? "unknown"} bps/day) — not your position, not a forecast`,
          ]
        : []),
      `Linear price-path in-range proxy phi(strategy, s) for time spent inside tick bounds`,
    ],
    assumed: [
      `Horizon H = ${effectiveScenario.horizonDays} days`,
      `Scenario fee yield hypothesis y = ${effectiveScenario.feeYieldBpsPerDay} bps/day (${formatDecimalString(new Decimal(effectiveScenario.feeYieldBpsPerDay).mul(365).div(100), 2)}% simple APR equivalent)`,
      `Relative REBALANCE fee efficiency k = ${effectiveScenario.relativeFeeEfficiency ?? "1"} (assumption, not inferred from range width)`,
      `Rebalance immediate cost = ${formatDecimalString(new Decimal(effectiveScenario.cost.rebalance.gasQuote).add(effectiveScenario.cost.rebalance.swapQuote).add(effectiveScenario.cost.rebalance.otherQuote), 4)} ${finalReport.quoteSymbol} (${effectiveScenario.cost.rebalance.source})`,
      `Terminal price shocks = [${effectiveScenario.shocksBps.map((s) => `${s} bps`).join(", ")}] (hypotheses, never predictions)`,
    ],
    unknown: [
      ...(finalReport.initialAccruedFeesQuote === null
        ? [
            "Uncollected accrued fees at snapshot are NULL (unavailable) and never assumed to be zero",
          ]
        : []),
      ...(!finalReport.referenceYield
        ? [
            "Pool-wide observed fee yield reference line is unavailable for this snapshot",
          ]
        : []),
      "Realized future price path, volume volatility, and intrahorizon arbitrage flow",
    ],
  };

  // Build deterministic, tool-grounded narrative
  const narrativeLines: string[] = [];

  if (injectionCheck.detected) {
    narrativeLines.push(
      `[GUARDRAIL NOTICE]: ${injectionCheck.reason}`
    );
  }

  if (
    userQuestion.toLowerCase().includes("sign") ||
    userQuestion.toLowerCase().includes("execute") ||
    userQuestion.toLowerCase().includes("wallet")
  ) {
    narrativeLines.push(
      `[READ-ONLY POLICY]: RangeGuard AI is strictly a decision-support agent. It never holds keys, connects wallets, signs transactions, or executes swaps on your behalf.`
    );
  }

  if (Object.keys(mergedOverrides).length > 0) {
    narrativeLines.push(
      `What-If Override Applied (${t4RunId}): Evaluated horizon = ${effectiveScenario.horizonDays}d, fee yield hypothesis y = ${effectiveScenario.feeYieldBpsPerDay} bps/day, target ticks [${effectiveScenario.rebalanceTickLower}, ${effectiveScenario.rebalanceTickUpper}].`
    );
  }

  narrativeLines.push(
    `1. Synthetic Fixture (${t1RunId}, ${t2RunId}): Position #${snapshot.tokenId} on modeled Base data is currently ${riskMetrics.rangeState} at ${finalReport.displayPriceQuotePerBaseP0} ${finalReport.quoteSymbol}/${finalReport.baseSymbol} (range [${riskMetrics.lowerPriceQuote}, ${riskMetrics.upperPriceQuote}] ${finalReport.quoteSymbol}). Initial principal is ${finalReport.initialPrincipalQuote} ${finalReport.quoteSymbol} and accrued fees are ${finalReport.initialAccruedFeesQuote !== null ? `${finalReport.initialAccruedFeesQuote} ${finalReport.quoteSymbol}` : "UNAVAILABLE (null, not zero)"}.`
  );

  const thresholds = finalReport.breakEven.map((item) => {
    const threshold = item.requiredYieldBpsPerDay === null ? "no finite threshold" : `threshold approximately ${new Decimal(item.requiredYieldBpsPerDay).toSignificantDigits(7).toFixed()} bps/day (${new Decimal(item.requiredAprPct!).toSignificantDigits(7).toFixed()}% simple APR)`;
    return `Shock ${item.shockBps} bps: ${item.case}, ${threshold}. ${item.verdictSummary}`;
  });
  narrativeLines.push(thresholds.length
    ? `2. Conditional sensitivity (${t4RunId ?? t3RunId}):\n${thresholds.join("\n")}`
    : `2. No break-even sensitivity is available (${t4RunId ?? t3RunId}); required data is missing.`);

  if (finalReport.referenceYield) {
    narrativeLines.push(
      `3. Synthetic Reference Context: fixture pool-wide fee yield is ${finalReport.referenceYield.poolFeeAprPct}% APR (${finalReport.referenceYield.poolFeeBpsPerDay ?? "unknown"} bps/day) [${finalReport.referenceYield.note}].`
    );
  }

  narrativeLines.push(`4. Calculation status: ${finalReport.recommendation}`);

  return {
    comparisonId,
    question: userQuestion,
    engineMode: "deterministic_templated_core",
    promptInjectionDetected: injectionCheck.detected,
    promptInjectionNote: injectionCheck.reason,
    appliedOverrides: mergedOverrides,
    narrative: "Deterministic explanation (AI unavailable). Results are conditional on synthetic inputs and stated assumptions.\n\n" + narrativeLines.join("\n\n"),
    epistemicLedger,
    missingDataChecklist: finalReport.unresolvedData,
    riskMetrics,
    report: finalReport,
    toolTrace,
  };
}

/** The model selects validated tools; all displayed numbers and prose come from deterministic code. */
export async function runRangeGuardAgent(
  params: Parameters<typeof runDeterministicAgent>[0]
): Promise<AgentAnalysisResult> {
  const fallback = await runDeterministicAgent(params);
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return { ...fallback, fallbackReason: "OpenAI API key is not configured." };
  const { createOpenAIProvider, selectToolsWithModel, ModelSelectionError } = await import("./model");
  try {
    const snapshot = params.snapshot ?? fallback.toolTrace[0].output as PositionSnapshot;
    const { dispatcher } = await selectToolsWithModel({
      snapshot, scenario: params.scenario, allowedChanges: fallback.appliedOverrides,
      question: fallback.question,
      provider: createOpenAIProvider(apiKey, process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini"),
    });
    const report = dispatcher.finalReport!;
    if (report.scenarioId !== fallback.report.scenarioId) throw new Error("scenario mismatch");
    let narrative = fallback.narrative.replace("Deterministic explanation (AI unavailable).", "AI-selected tools; deterministic explanation.");
    for (const step of fallback.toolTrace) {
      const matching = dispatcher.trace.find((item) => item.toolName === step.toolName);
      narrative = narrative.replaceAll(step.runId, matching?.runId ?? "deterministic calculation");
    }
    return {
      ...fallback, engineMode: "llm_tool_grounded", comparisonId: report.comparisonId!,
      report, riskMetrics: dispatcher.risk!, narrative, toolTrace: dispatcher.trace,
    };
  } catch (error) {
    return {
      ...fallback,
      fallbackReason: error instanceof ModelSelectionError ? error.reason : "Model tool selection failed validation.",
      attemptedModelTrace: error instanceof ModelSelectionError ? error.trace : [],
    };
  }
}
