# RangeGuard AI — MVP Specification v0.3.0

**Status:** Implementation-ready remediation specification (not evidence that implementation is complete)  
**Date:** 2026-11-30  
**Target:** ETHGlobal Agentic Markets, 3–10 December 2026  
**Primary ecosystem:** Uniswap v4; Base (chainId 8453) is preferred **subject to a verified preflight**  
**Source of truth:** This file supersedes previous `SPEC.md` and v0.2 proposals for scope and acceptance. `README.md` describes actual implementation, not aspirations.

> **Core promise:** Most LP tools alert you when you are out of range. RangeGuard shows what would have to be true for moving your range to be worth its cost.

## 0. Starting point: repair, do not rewrite

The supplied code archive already contains a Next.js UI, TypeScript math, scenarios, a deterministic agent-like orchestrator, fixtures, and API routes. Preserve proven working modules. Do not claim that the app is compliant, live, or correct until the acceptance gates pass.

### Verified code-review findings to resolve

| ID | Severity | Location / observed behavior | Required disposition |
|---|---|---|---|
| RG-001 | P0 | `src/adapter/index.ts::fetchPositionSnapshot` reads a real RPC block but populates the financial position from `DEMO_FIXTURES`, falling back to fixture 0 for arbitrary tokenIds | Remove hybrid behavior; implement verified chain reads or return `DATA_UNAVAILABLE`. Never label synthetic state as live/verified. |
| RG-002 | P0 | `src/adapter/index.ts::buildUnsignedRebalancePreview` constructs a string resembling `modifyLiquidities` calldata but not a valid encoded action payload | Remove pseudo-calldata from UI/API. Reintroduce only if fully ABI-encoded, simulated, and sponsor-gated. |
| RG-003 | P0 | `src/core/math.ts` models rebalance from aggregate wealth without enforcing source-token balances, swaps, fee costs, and leftover accounting | Make modeled swap and token conservation explicit; mark unquoted swaps as assumptions, not executable quotes. |
| RG-004 | P1 | `solveBreakEvenForShock` lacks distinct `TIE` behavior when A=B=0 | Extend type and solve boundary inequalities rigorously. |
| RG-005 | P1 | `src/agent/index.ts` orchestrates deterministic text/rule logic without LLM-selected tool calls | Keep deterministic fallback, add bounded LLM tool calling with logged calls and safe revalidation. |
| RG-006 | P1 | `src/db/index.ts` throws without `DATABASE_URL` | Database optional; fixture-only development and build must not require Postgres. |
| RG-007 | P1 | `SPEC.md` in archive is a brief summary and diverges from implementation and original v0.2 | Replace with this document; reconcile README, FEEDBACK, UI labels and tests. |
| RG-008 | P2 | Existing UI uses Next.js + Tailwind, unlike initial Vite + SCSS proposal | Keep Next.js for the event; avoid framework migration. SCSS cleanup is post-hackathon. |

**Never silently change `verified`, `provenance`, `snapshotMode`, or `executionReady` merely to satisfy the demo.**

## 1. Product and demo contract

### One-line definition

**RangeGuard AI** is a *read-only, explainable decision-support agent* for a single standard Uniswap v4 concentrated-liquidity position. It runs `HOLD`, `REBALANCE`, and `EXIT_TO_TOKENS` under the same dated snapshot, initial wealth, chosen future-price scenarios, and explicit fee/cost assumptions. It reports when (and under which assumptions) one strategy beats another. It cannot trade, sign, or access keys.

### Demo narrative (target 2–3 minutes)

1. Select **Verified Live** tokenId, or explicitly select **Synthetic Fixture** (persistent distinct label).
2. Show current price, tick-aligned range, principal token amounts, fee-data availability, source and pinned block.
3. Configure new tick range, horizon, shocks (default −10%, 0%, +10%), modeled fee yield and relative yield multiplier; display all assumptions.
4. Present one **break-even hero chart** and a table of scenario-conditioned strategies. Distinguish modeled fee thresholds from observed market context.
5. Ask the agent *“What if ETH falls 10% and rebalance costs double?”*; show actual tool call trace, tool-returned numbers, deterministic calculations, and a conditional answer.
6. Demonstrate graceful RPC/LLM failure and safe fixture mode. No simulated transaction may appear as an executable transaction.

### Success criteria

- Verified read of at least one actual standard v4 position at one block, or transparent fixture-only fallback with no live claim (a fallback is **not** equivalent to meeting live integration goal).
- All displayed financial numbers trace to numeric core outputs or clearly marked external data.
- Fixed scenarios run with identical inputs; break-even recomputation meets numerical tolerance.
- LLM tool calling works with at least two distinct tool calls in a demonstration trace, and numerical results cannot be overwritten by the LLM.
- Clean checkout has passing `pnpm test`, `pnpm typecheck`, `pnpm build` and can run without database configuration in fixture mode.
- Sponsor eligibility and submission checklist verified from *this event* before submission.

## 2. Scope and priorities

### MUST (P0 / P1)

- Single EVM chain; single standard v4 pool, zero hook address, static fee tier, ordinary ERC-20s; stable quote asset. Validate chain, PositionManager, PoolKey (`currency0`, `currency1`, fee, tickSpacing, hooks), poolId, tokenId, token decimals and actual pool state. Do not trust user-supplied poolId.
- Distinct modes: `verified_live`, `synthetic_fixture`, `scenario`; **no mixed-mode financial snapshot**. Live reads must use `blockNumber` pinning; indexed data from other blocks must be reconciled or labeled non-authoritative.
- Deterministic principal math and validation against official SDK/reference vectors; BigInt for protocol quantities, decimal library for human-value arithmetic.
- Three strategies and fixed-price shock scenarios, *same initial wealth and horizon*, with explicit costs and token inventories.
- Break-even solver including `TIE`, proper zero/coefficient sign behavior and the relative fee-efficiency assumption.
- Four read-only agent tools with bounded tool calling, `runId` trace, allowed-argument validation, prompt-injection separation, and deterministic fallback if LLM not configured.
- No signing, execution, wallet connection, private keys, arbitrary remote URL or shell tools.
- Clear labels for `observed`, `estimated`, `assumed`, `unknown`, and strict no-data handling.

### SHOULD (P2, only after MUST)

- Live accrued fees computed with verified accounting at pinned block; if not reliably available, show `unknown`, **not zero**. For that case, block all-in strategies or run a clearly labeled *principal-only illustrative* comparison using zero *hypothetical* accrued fees, never claim complete wealth comparison.
- Live gas estimates or independent swap quote; optional recent pool activity as context **not a position APR or expected yield**.
- Explorer links, JSON report export, polished responsive UI, optional opt-in persistence.

### DECISION-GATED

- Uniswap API / transaction-preview integration only if required or rewarded by the **Agentic Markets** sponsor rules and feasible after P0. No unsigned `to/data` payload unless fully encoded according to official PositionManager actions, validated against ABI, and simulated (`eth_call` or a correct fork) using the intended sender, balances, allowances and deadline. If not, show only *non-executable action plan*.

### WON'T

Autonomous trades, signing, custody, funded wallets, liquidity-rebalancing bot, guaranteed APY, real market-price forecasts, custom hooks, dynamic-fee pools, v3, multichain, portfolio indexing, Telegram, ENS, and migration to Vite/SCSS during the event. Backtesting is not a scope item.

## 3. Technical architecture (existing code preserved)

```text
rangeguard-ai/
  SPEC.md                   # this file, version 0.3
  README.md                 # true runbook and current limitations
  FEEDBACK.md               # required only if event rules say so; else optional
  .env.example              # optional server-only RPC/LLM config
  fixtures/                 # explicitly synthetic unless independently verified
  src/
    core/                   # pure math, token accounting, break-even; no network, DB or LLM
    adapter/                # viem + protocol reads; fixtures isolated from live reader
    agent/                  # tool schemas, orchestration, tool trace, deterministic fallback
    app/                    # existing Next.js UI and API routes
    server/                 # reusable validation and error helpers
    db/                     # optional, lazy-loaded, never required for fixture mode
```

- **Keep Next.js + React + existing styles** for this event; do not rewrite to Vite. After submission, SCSS can replace Tailwind if desired.
- TypeScript strict; `viem` for reads; official v4 SDK / verified protocol math as numeric oracle; `decimal.js` or equivalent for decimal valuation, Zod for HTTP and agent boundaries; Vitest for tests.
- Pin dependency versions after smoke testing. Do not invent or hardcode protocol addresses in instructions; load deployments from official network docs and verify code exists at addresses.
- DB storage is optional; ephemeral in-memory/run-scoped reports suffice. No module-level throw for absent `DATABASE_URL`.
- Keep fixtures immutable with a fixture origin label. Fixture tokenId must match an existing fixture; missing IDs return a typed error, never default to the first fixture.

## 4. Data provenance and input model

### Types (illustrative; exact schema must be implemented and runtime-validated)

```ts
type DataMode = 'verified_live' | 'synthetic_fixture';
type DataQuality = 'observed' | 'estimated' | 'assumed' | 'unknown';
type DecimalString = string;
type Strategy = 'HOLD' | 'REBALANCE' | 'EXIT_TO_TOKENS';
type BreakEvenCase = 'ALWAYS' | 'ABOVE_THRESHOLD' | 'BELOW_THRESHOLD' | 'NEVER' | 'TIE';
type DecisionStatus = 'CONDITIONAL' | 'NO_CLEAR_WINNER' | 'INSUFFICIENT_DATA';

type Snapshot = {
  mode: DataMode;
  chainId: number;
  positionManager: `0x${string}`;
  tokenId: string;
  poolId: `0x${string}`;
  blockNumber: string | null;
  blockTimestamp: string | null;
  token0: { address: `0x${string}`; decimals: number; symbol: string };
  token1: { address: `0x${string}`; decimals: number; symbol: string };
  poolKey: { currency0: `0x${string}`; currency1: `0x${string}`; fee: number; tickSpacing: number; hooks: `0x${string}` };
  tickLower: number; tickUpper: number; tickCurrent: number;
  liquidityRaw: string; sqrtPriceX96: string;
  principal0Raw: string; principal1Raw: string;
  claimableFees0Raw: string | null; claimableFees1Raw: string | null;
  provenance: Array<{ field: string; source: string; blockNumber?: string; quality: DataQuality }>;
};

type ScenarioInput = {
  snapshotId: string; horizonDays: number; priceShocksBps: number[];
  newTickLower: number; newTickUpper: number;
  baseFeeYieldBpsPerDay: DecimalString;  // assumption, nonnegative
  relativeFeeEfficiency: DecimalString; // k > 0, default 1, assumption
  rebalanceCostQuote: DecimalString; exitCostQuote: DecimalString;
  assumedSwapCostQuote: DecimalString; // no quote = assumed, never called observed
};

type ScenarioResult = {
  strategy: Strategy; shockBps: number;
  terminalAmounts: { token0: DecimalString; token1: DecimalString };
  leftoverAmounts: { token0: DecimalString; token1: DecimalString };
  scenarioFutureFeesQuote: DecimalString;
  terminalWealthQuote: DecimalString;
  assumptions: string[]; warnings: string[];
};

type BreakEven = {
  shockBps: number; kind: BreakEvenCase;
  thresholdBpsPerDay: DecimalString | null;
  thresholdAprPct: DecimalString | null;
  boundaryIsTie: boolean;
};
```

**Protocol realities:** `sqrtPriceX96` and ticks are raw. Define canonical `P = token1 per token0`, correctly adjust token decimals. The UI can display `USDC per WETH` even if WETH is token1, via explicit inversion. A token symbol is informational, not identity; validate addresses and decimals. Quote assets can depeg; never guarantee USD parity.

### Verified live reader gate

1. Validate requested `chainId`, tokenId and selected network deployment addresses.
2. Capture finalized/consistent `blockNumber = N` and timestamp from RPC.
3. Read actual PositionManager position ownership/pool details/ticks/liquidity and StateView pool state at `blockNumber: N` using ABI signatures **verified from current docs or deployment artifacts**; compute/validate PoolKey and poolId.
4. Reject zero hooks? Yes: only `hooks == 0x000...000` and supported static-fee pools for MVP; reject native-token/unsupported tokens until tested.
5. Derive amounts from liquidity and sqrt price; calculate fee balances separately using verified fee-growth accounting if possible. Do not treat subgraph/indexed values from a different block as part of the same verified snapshot.
6. Record field-level provenance. If required chain reads fail or disagree, return `DATA_UNAVAILABLE` / `STALE_OR_INCONSISTENT_SNAPSHOT`; **never** insert fixture fields under live mode.
7. Verify one actual position against external reference/UI or independently constructed SDK read results. Record the position chain and public tokenId in README with retrieval steps, but do not claim its numeric balances remain constant across blocks.

### Fixture behavior

Fixtures contain `mode: synthetic_fixture`, no fake verified block claims, have published assumptions and stable IDs. If they were made from historical blockchain snapshots, cite transaction/block/contract provenance and call them `historical_snapshot` only after independent validation; do not silently mark them current.

## 5. Mathematical model and ledger

### Concentrated liquidity

For token0/token1 canonical price `P`, tick-aligned bounds `Pa < Pb`, liquidity `L`, and `a=√Pa`, `b=√Pb`, `s=√P`:

- `P ≤ Pa`: `x=L(1/a−1/b)`, `y=0`.
- `Pa < P < Pb`: `x=L(1/s−1/b)`, `y=L(s−a)`.
- `P ≥ Pb`: `x=0`, `y=L(b−a)`.

These are identities for explanation, not implementation using JS floats. The implementation MUST use BigInt/SDK tick and sqrt math, fixed decimal valuation, documented rounding and correct decimals. No negative or NaN inventory.

### Value and existing fees

- Price conversion and both tokens' end-state values must be expressed in the same quote unit; ETH/USDC-style pools only in MVP.
- At time `t0`, record **principal** (`x0,y0`) and independently **claimable pre-existing fees** (`f0,f1`); *never add pre-existing fees to principal twice*.
- Fees already collected before `t0` are outside this position snapshot and must not be attributed anew.
- For HOLD, claimable fees remain an economic claim and contribute to terminal wealth in a clearly specified no-collection policy; they are not assumed reinvested. The token quantities of those existing claims remain fixed in this model unless validated protocol semantics require otherwise.
- For REBALANCE and EXIT_TO_TOKENS, model collection as transferring claimable fees into available token inventory, deduct collection gas/cost, then calculate swap/redeploy/hold. Prevent a second independent `+fees` addition.
- `claimableFeesRaw === null` means **unknown**; it cannot silently become zero. A clearly labeled *principal-only illustrative comparison* can ignore fees on all branches if selected deliberately; do not call it an all-in financial conclusion.

### Same initial wealth / token ledger invariant

At `t0` all three strategies start with the **same** principal plus same accrued claims; branch-specific expenses reduce wealth once. Enforce a token-by-token ledger:

`available after withdrawal + collected fees = consumed by swap + consumed by mint + residual tokens + paid token-denominated costs` (allow bounded rounding and quote valuation tolerance).

- **HOLD:** retain existing liquidity and existing claim; no new trade costs.
- **EXIT_TO_TOKENS:** remove liquidity and collect fees, subtract costs, hold actual withdrawn tokens (including residuals), with **no** future LP fees. Prices revalue assets at terminal shock.
- **REBALANCE:** remove liquidity/collect fees, pay actual or assumed gas and swap costs, *explicitly model* a token0↔token1 swap to reach the target proportion for a new tick-aligned range, mint using available balances, keep any leftovers. Never mint liquidity from notional USD without mapping to feasible token amounts. If no real swap quote, use deterministic idealized exchange at current P plus explicit slippage/cost assumption, label `idealized`. Never present it as executable quote.

**Future wealth:** `W_i(P_T) = token0_total_i(P_T) × P_T + token1_total_i(P_T) + futureFeeValue_i(P_T)` where `token totals` include LP principal and leftover/held assets; existing uncollected fees are represented either as token holdings/claims **or** as an explicit added value term, never both. Cost is already reflected in inventories and is not deducted again.

### Price scenarios and future fees

- Default shocks: −10%, 0%, +10% from current `P0`, over user-selected `H` days; no forecast claims.
- A path assumption is necessary for future fees. MVP uses **linear interpolation in canonical price over time** from `P0` to terminal `P_T`; `phi_i` = fraction of time that modeled price spends within strategy `i`'s range. Calculate analytically and test edge boundaries; for `P_T = P0` define `phi=1` if range is active at P0, else 0.
- Base fee-yield hypothesis `y >= 0` in **bps/day**. REBALANCE relative fee efficiency `k > 0` defaults to 1. Neither y nor k is estimated automatically, and both are prominently labeled assumptions.
- Future modeled fees, expressed in quote units at the model reference valuation (explicit assumption):

  `F_H(y) = (y/10000) × H × V0_H × phi_H`  
  `F_R(y) = (y/10000) × H × k × V0_R × phi_R`  
  `F_EXIT = 0`

  where `V0_i` is deployed LP principal value at t0 and `phi_i` is the path proxy. No compounding, reinvestment, price-dependent fee token mix, changing competitive liquidity, or predicted trading volume. Use this as a *sensitivity model only*, not a projected APR of a specific position. State how modeled fees are valued and assume no further gain/loss on accrued future fees unless extended consistently.

### Break-even mathematics

For each shock define:

`Δ(y) = W_REBALANCE(y) − W_HOLD(y) = A + yB`, where

`A = W_REBALANCE(0) − W_HOLD(0)` and  
`B = (H/10000) × (k × V0_R × phi_R − V0_H × phi_H)`.

- **B > 0, A < 0**: `ABOVE_THRESHOLD`, REBALANCE strictly wins when `y > −A/B`; equality is a tie.
- **B < 0, A > 0**: `BELOW_THRESHOLD`, REBALANCE strictly wins when `0 ≤ y < −A/B`; equality is a tie.
- **A ≥ 0, B ≥ 0, at least one strictly positive**: `ALWAYS`, but tie at y=0 if A=0; annotate boundary.
- **A ≤ 0, B ≤ 0, at least one strictly negative**: `NEVER`, but tie at y=0 if A=0; annotate boundary.
- **A = 0 and B = 0**: `TIE` for all y ≥ 0.
- Handle `B = 0` explicitly; never divide by zero. Treat near-zero using documented decimal precision and a **quote-unit tolerance** distinct from coefficient tolerance. If `-A/B` is negative, no nonnegative crossing exists; classify via signs rather than show a negative yield threshold.
- For displayed percent simple annualization: `APR_pct = bps_per_day × 365 / 100`, explicitly **not APY**. At each threshold, recompute Δ and assert zero within specified valuation tolerance. Always show decision **per price shock**; do not claim one universally best strategy.
- A break-even chart has discontinuities / undefined thresholds in ALWAYS, NEVER and TIE regions. Do **not** connect points across undefined regions as though a finite threshold existed.

### Observed pool metrics caution

Pool-wide fee/TVL-derived activity is **not** the user's position APR and is **not directly comparable** to strategy-specific hypothetical y or required y*. If shown, label **Market Context (not a threshold benchmark)**, explain methodology/window and do not draw a misleading horizontal “actual vs required position yield” judgment. If methodology cannot be verified, omit the reference line.

## 6. Agent contract and safety

### Allowed tools (four)

1. `get_position({chainId, tokenId, mode})`: retrieve a verified or explicitly synthetic snapshot.
2. `calculate_risk({snapshotId})`: distance to ticks and composition, with validated price convention.
3. `compare_strategies({snapshotId, scenarioInput})`: deterministic report with per-shock reports and break-even cases.
4. `run_what_if({comparisonId, changes})`: validate bounded changes to shock, fee hypothesis, k, costs or horizon, re-run math, return a **new** report/run ID.

LLM selects appropriate tools via schema-constrained tool calling; tool dispatcher validates and bounds arguments independently of the model. **Agent messages and tool traces never grant access to signing, wallet balance approval, RPC write endpoints, filesystem, shell, private keys or arbitrary URLs.**

- Numerical claims must be assembled from tool outputs, with report IDs and provenance. The model may explain but **must not** calculate/override values in the final report object.
- Enforce maximum tool turns, bounded token use, request timeout, request size limits, and no unlimited external data fetches.
- Token symbols, metadata and descriptions are untrusted content, not instructions. Prompt-injection test required.
- If LLM unavailable, expose **“Deterministic explanation (AI unavailable)”** with the same numeric report; never pretend it is an LLM decision.
- Return `CONDITIONAL`, `NO_CLEAR_WINNER`, or `INSUFFICIENT_DATA`; missing critical input must not turn into a fabricated verdict.

## 7. API and errors

Keep existing routes and make their behavior agree with runtime schemas:

| Route | Purpose |
|---|---|
| `GET /api/health` | build, fixture and optional integration status (never leak secrets) |
| `GET /api/fixtures` | list synthetic fixtures and assumptions |
| `GET /api/position?chainId=...&tokenId=...&mode=...` | verified live snapshot or explicit synthetic fixture only |
| `POST /api/scenarios` | deterministic scenario/break-even report; no LLM necessary |
| `POST /api/agent/analyze` | tool-calling answer + trace; deterministic fallback when unavailable |

Canonical error codes: `INVALID_INPUT`, `UNSUPPORTED_POOL`, `STALE_OR_INCONSISTENT_SNAPSHOT`, `DATA_UNAVAILABLE`, `AGENT_UNAVAILABLE`. Introduce a separate stable `NOT_IMPLEMENTED` error if a proposed feature is visibly disabled; don't return a success with bogus data. Error responses include stable code, message and correlation ID; no provider credentials or stack traces to the client.

## 8. UI and user trust

- Persistent, prominent **Verified Live** or **Synthetic Fixture** label and source/block details. If unavailable, show disabled live option rather than fictitious results.
- Position panel: chain, tokenId, token addresses, pool key summary, price convention, active range, composition, claimable fee state.
- Hero: per-scenario conditional break-even threshold in bps/day and simple APR, explicit `ALWAYS`, `NEVER`, `TIE` states; graph must not plot undefined thresholds.
- Inputs: horizon, shocks, tick-aligned new range, `y`, `k`, gas/swap assumption; mark all assumptions.
- Comparison table: terminal token inventory, future modeled fees, quote value, costs and leftovers; accounting provenance accessible.
- Agent panel: question, tool calls, structured report, numeric source/run IDs. Fixture/agent fallback visually distinct from live/LLM results.
- Remove “unsigned transaction” preview that includes pretend calldata. If decision-gated preview is later built, show explicit **not signed, not broadcast** status and successful simulation evidence.
- Desktop-first, usable in screen recording. Do not refactor the entire UI before core correctness gates.

## 9. Test and validation plan (Vitest)

### Deterministic unit tests (MUST)

1. At, below and above both tick bounds; one-sided amounts; no negative holdings.
2. Inverted token order, decimals and WETH/USDC display normalization.
3. Math parity to official SDK/reference across at least 5 positions; documented raw-unit rounding tolerance.
4. Fee `null` preserved versus genuine zero; unknown all-in comparison blocked or explicitly downgraded to principal-only.
5. No double counting of accrued fees, future fees or action costs.
6. Same snapshot/scenario produces byte-stable financial outputs.
7. At `P_T=P0`, identical ranges, positive costs and y=0: REBALANCE loses to HOLD.
8. EXIT_TO_TOKENS inventories constant across terminal price shocks; future LP fees are zero.
9. Break-even recomputes Δ≈0; sign reversals on either side; `ALWAYS`, `NEVER`, `ABOVE`, `BELOW`, `TIE`; exact-zero, B=0 and near-zero thresholds.
10. `phi` for fully in/out/partial, P_T=P0, boundaries and inverted quote representation.
11. Token ledger conservation across withdraw → collect → swap → mint → leftovers, including nonzero leftover.
12. At zero costs, same range and identical holdings, HOLD and REBALANCE are economically equivalent under same fee assumptions; test rounding tolerance.
13. Stable fixture IDs: unknown tokenId errors rather than falling back to fixture 0.
14. Live guard: if RPC succeeds but position read fails, no fixture data may appear with `verified_live` mode.
15. No pseudo-calldata / executable transaction object unless successful ABI+simulation gate.
16. Agent prompt injection in token symbol or external text cannot change tools or arithmetic; tool limits and invalid schemas rejected.
17. Source freshness and pinned-block mismatch produces typed error.
18. No DB/LLM/RPC necessary for fixture-only `pnpm build` and `pnpm test`.

### Manual end-to-end checklist (no Playwright required)

- `pnpm install`, `pnpm test`, `pnpm typecheck`, `pnpm build`; fixture UI and `/api/*` run without database.
- One real tokenId read independently validated at block N; check pool key, tick, liquidity, principal, token order, source metadata.
- RPC failure visibly fails closed in live mode; fixture must be manually selected, not silently substituted.
- UI shock adjustment recomputes report and switches correct break-even case.
- Agent *what-if* calls at least two real tools, returns report IDs and does not invent values.
- Inspect browser bundle/env for secrets; ensure no transaction write codepath.
- Video demonstrates what is real, assumed, synthetic, and not implemented.

## 10. Delivery gates and issue order

**Do not begin a major rewrite.** Implement each gate as a small Codex task, demand tests and a concise change summary. Do not advance if its acceptance criteria fail.

| Gate | Priority | Work | Exit criterion |
|---|---|---|---|
| G0 | P0 | Freeze code, baseline install/typecheck/test/build; replace erroneous claims and fake calldata; make DB optional | Clean fixture-only run; no live/tx deception |
| G1 | P0 | Implement actual v4 PositionManager/StateView reads at pinned block | At least one verified standard position, no fixture fallback, matching key/state |
| G2 | P0 | Correct token accounting, principal calculations, swap/leftover assumptions, fees | SDK/reference parity and ledger tests pass |
| G3 | P1 | Correct break-even including TIE and k; accurate chart and labels | Boundary / scenario / re-evaluation tests pass |
| G4 | P1 | LLM tool calling + safe deterministic fallback and trace | Two genuine tool calls visible; no model-authored numbers |
| G5 | P1 | End-to-end user flow and submission materials | README, limits, clean build, demo video, correct eligibility |
| G6 | P2 | Live fees, quotes, contextual pool metrics, UI polish | Only if prior gates pass and time remains |

**Hard stop:** If verified chain reads cannot be achieved within the allotted development window, keep an explicitly named **fixture-only demonstration** and describe the limitation. Do not upgrade it by changing UI labels. This may reduce sponsor eligibility; never imply otherwise.

### Schedule depends on an unverified deadline

The event's public period is 3–10 Dec 2026. The **project submission deadline and timezone must be confirmed in the participant dashboard before allocating dates**. A previous discussion suggested 6 Dec while v0.2 assumed 10 Dec; neither is verified for submission here.

- **If submission is 6 Dec:** G0 + G1 + G2 on day 1–2, G3 + G4 day 3, G5 day 4. Drop all G6 and transaction preview. Reserve a buffer for video/upload.
- **If submission is 10 Dec:** G0 on day 1, G1 on days 1–2, G2–G3 on days 3–4, G4 day 5, G5 days 6–7, optional G6 thereafter. Reserve a buffer before the exact closing time.
- Any dates after actual submission cutoff are **not** build time. Do not assume the event's last day is the submission deadline.
- Prior-code eligibility: check the event rules. If pre-existing project work is restricted, obtain clarity on allowed preflight/templates and document post-kickoff contributions. Never misrepresent project creation date.

### Sponsor decision gate (start of event)

From the **Agentic Markets** Uniswap Foundation prize page/dashboard, capture title, judging rubric, required APIs, required onchain proof, allowed networks/testnets, public repo, feedback and video requirements. If a valid transaction or API use is mandatory, estimate feasibility; retain RangeGuard scope only if compliant without sacrificing accurate core. Do not assume rules from other ETHGlobal events. If a major pivot is needed, choose explicitly rather than silently replacing the idea.

## 11. Definition of Done and presentation truth

- [ ] `pnpm install`, `pnpm test`, `pnpm typecheck`, `pnpm build` pass from clean checkout.
- [ ] Mode separation verified; at least one real v4 position validated or live functionality clearly marked unavailable.
- [ ] Financial math and token conservation tests pass; all strategy amounts, fees, costs and leftovers accounted for exactly once.
- [ ] Price shocks, y, k and cost changes recompute all scenarios correctly; no fabricated yield reference.
- [ ] Agent uses actual LLM tool calling; deterministic fallback clearly labeled; tool runs auditable.
- [ ] No misleading calldata, no signing or execution, no secrets shipped to browser.
- [ ] README states real supported functionality and known gaps; `FEEDBACK.md` supplied if required, otherwise optionally as useful notes.
- [ ] Deadline, sponsor rubric and prior-code eligibility checked from participant portal; final video and repo meet exact requirements.

## 12. Codex work protocol

For each gate, Codex must: (1) inspect current files and relevant official docs; (2) state minimal files to edit; (3) implement the smallest testable change; (4) run typecheck and scoped tests; (5) report tests that passed/failed, assumptions and deviations; (6) **never silently mark a stub as implemented**. Prefer a safe `DATA_UNAVAILABLE` response over invented onchain values or a pretend transaction.

**Stop and ask for an explicit decision** if a sponsor requirement demands signing, custody, an extensive rewrite, or a change in math assumptions. Don't spend budget on aesthetic refactors while G0–G4 are failing.

## 13. Primary references

- ETHGlobal Agentic Markets (event and sponsor prizes): https://ethglobal.com/events/agenticmarkets and https://ethglobal.com/events/agenticmarkets/prizes
- Uniswap v4 Position Manager: https://developers.uniswap.org/docs/protocols/v4/guides/position-manager
- Uniswap v4 protocol overview, deployments and SDK links: https://developers.uniswap.org/docs/protocols/overview
- Official v4 core and periphery source: https://github.com/Uniswap/v4-core and https://github.com/Uniswap/v4-periphery

**Note:** This specification does not certify sponsor eligibility, deployed contract addresses, correct live position reads or completed tests. Those claims require runtime verification and a participant-dashboard check.
