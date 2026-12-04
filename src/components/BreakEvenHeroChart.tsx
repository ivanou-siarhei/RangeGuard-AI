"use client";

import Decimal from "decimal.js";
import { BreakEven, ComparisonReport } from "@/core/types";

interface Props {
  report: ComparisonReport;
  assumedYieldBpsPerDay: string;
  relativeFeeEfficiency: string;
  horizonDays: number;
}
const compact = (value: string) => new Decimal(value).toSignificantDigits(7).toFixed();
const finiteThreshold = (entry: BreakEven): number | null => {
  if ((entry.case !== "ABOVE_THRESHOLD" && entry.case !== "BELOW_THRESHOLD") || entry.requiredAprPct === null) return null;
  const exact = new Decimal(entry.requiredAprPct);
  const value = Number(entry.requiredAprPct);
  // Extreme or subnormal values remain visible in the table, but are not plotted inaccurately.
  return Number.isFinite(value) && value > 0 && value <= 1_000_000 && exact.isPositive() ? value : null;
};

export function BreakEvenHeroChart({ report, assumedYieldBpsPerDay, relativeFeeEfficiency, horizonDays }: Props) {
  const entries = [...report.breakEven].sort((a, b) => a.shockBps - b.shockBps);
  const aprs = entries.map(finiteThreshold);
  const scale = Math.max(1, ...aprs.filter((v): v is number => v !== null)) * 1.15;
  const x = (i: number) => entries.length === 1 ? 350 : 60 + i * 580 / (entries.length - 1);
  const y = (v: number) => 220 - (v / scale) * 180;
  const principalOnly = report.feeTreatment === "principal_only";

  return (
    <section className="rounded-lg border border-[#1E293B] bg-[#11161F] p-5" aria-label="Conditional break-even by price shock">
      <h2 className="font-display text-xl font-bold text-white">Conditional break-even by price shock</h2>
      <p className="mt-2 text-xs text-[#CBD5E1]">
        {principalOnly ? "Principal-only illustration: existing fees are excluded; this is not an all-in conclusion. " : "Known fee claims included. "}
        Assumptions: {horizonDays} days, y={assumedYieldBpsPerDay} bps/day, k={relativeFeeEfficiency}; idealized swap, fixed costs and a linear canonical-price path. No forecast or profitability guarantee.
      </p>
      <p className="mt-2 text-xs text-[#94A3B8]">Only finite thresholds are plotted; points are not connected. Threshold labels are rounded for display. Annualization is simple APR, without compounding.</p>
      <p className="mt-1 text-xs text-[#94A3B8]">Δ(y) = A + yB; B = H/10000 × (k × V0_R × φ_R − V0_H × φ_H). Future fees use the initial quote reference valuation without later revaluation.</p>
      <svg viewBox="0 0 700 270" className="mt-4 w-full" role="img" aria-label="Separate finite break-even thresholds in simple APR by canonical price shock">
        <line x1="60" y1="220" x2="640" y2="220" stroke="#64748B" />
        <line x1="60" y1="40" x2="60" y2="220" stroke="#64748B" />
        <text x="4" y="38" fill="#94A3B8" fontSize="11">simple APR</text>
        <text x="32" y="224" fill="#94A3B8" fontSize="11">0%</text>
        {entries.map((entry, index) => (
          <g key={`${entry.shockBps}-${index}`}>
            <text x={x(index)} y="245" textAnchor="middle" fill="#CBD5E1" fontSize="11">{new Decimal(entry.shockBps).div(100).toFixed()}%</text>
            {aprs[index] !== null && <circle data-testid="threshold-point" cx={x(index)} cy={y(aprs[index]!)} r="5" fill="#60A5FA" />}
          </g>
        ))}
      </svg>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {entries.map((entry, index) => (
          <div key={`${entry.shockBps}-${index}`} className="rounded border border-[#1E293B] bg-[#0A0D12] p-3 text-xs">
            <div className="font-mono-tabular font-bold text-[#60A5FA]">Shock {new Decimal(entry.shockBps).div(100).toFixed()}% · {entry.case}</div>
            {entry.requiredYieldBpsPerDay !== null && entry.requiredAprPct !== null ? (
              <p className="mt-2 text-white">Threshold ≈ {compact(entry.requiredYieldBpsPerDay)} bps/day · {compact(entry.requiredAprPct)}% simple APR{aprs[index] === null ? " (outside chart scale)" : ""}</p>
            ) : <p className="mt-2 text-[#94A3B8]">No finite threshold</p>}
            <p className="mt-2 text-[#CBD5E1]">{entry.verdictSummary}</p>
            <p className="mt-2 text-[#94A3B8]">A={compact(entry.aTermQuote)} quote; B={compact(entry.bTermPerBpsDay)} quote per bps/day.</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-[#94A3B8]">Classification treats |A| ≤ 0.000000000001 quote and |B| ≤ 0.000000000000000001 quote per bps/day as zero. Equality at a threshold is a tie.</p>
    </section>
  );
}
