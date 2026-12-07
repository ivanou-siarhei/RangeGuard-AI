<div align="center">

# 🛡️ RangeGuard AI

### Know when moving your liquidity range is worth the cost.

**Explainable, read-only decision support for Uniswap v4 liquidity providers.**

[**🌐 Live Demo**](https://range-guard-ai.vercel.app/) · [**💻 Source Code**](https://github.com/ivanou-siarhei/RangeGuard-AI) · [**📚 Uniswap v4 Docs**](https://docs.uniswap.org/contracts/v4/overview)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white) ![Network](https://img.shields.io/badge/Network-Base-0052FF) ![Protocol](https://img.shields.io/badge/Protocol-Uniswap%20v4-FF007A) ![Access](https://img.shields.io/badge/Access-Read--only-159B87)

*Built for ETHGlobal Agentic Markets 2026 · Continuity Track*

</div>

---

## Why RangeGuard?

A concentrated-liquidity position can approach or leave its price range. Rebalancing may restore fee-earning exposure, but it also changes token inventory and introduces gas, swap and execution costs.

**RangeGuard asks a different question:** *What would need to be true for rebalancing to be worth those costs?*

Instead of predicting prices or promising returns, RangeGuard compares three possible decisions under the **same starting position and explicit assumptions**:

| Strategy | What it models |
| --- | --- |
| **HOLD** | Keep the current Uniswap v4 liquidity position and its existing range. |
| **REBALANCE** | Remove liquidity, model an exchange, and deploy funds into a new range, accounting for assumed costs and leftover tokens. |
| **EXIT_TO_TOKENS** | Withdraw liquidity and hold the resulting tokens without future LP-fee income. |

The result is a **conditional, auditable comparison** — not a trading signal.

## ✨ Features

- **Verified live position reads.** Load a supported Uniswap v4 PositionManager `tokenId` on **Base (chain ID 8453)** without connecting a wallet. Protocol data is read at a pinned block, with provenance shown in the UI.
- **Liquidity math and token accounting.** Inspect the current range, price, principal amounts, token composition, accrued fees when verifiable, and modeled token leftovers.
- **Three-strategy scenario comparison.** Explore HOLD, REBALANCE and EXIT_TO_TOKENS under price shocks, assumed fee yield, horizon, relative fee efficiency and execution costs.
- **Break-even analysis.** Calculate the fee-yield conditions under which REBALANCE would outperform HOLD in each scenario, including no-threshold and tie cases.
- **AI-selected read-only tools.** A bounded agent can select financial tools and generate a tool-grounded run; the **financial results and final numerical explanation remain deterministic**.
- **Explicit demo and fallback modes.** Synthetic fixtures are labeled; the app does not silently substitute fixtures for missing live data. When the LLM is unavailable, the deterministic explanation remains available.
- **JSON-friendly traceability.** Calculations expose assumptions, run IDs and tool traces so users can inspect how a result was produced.

> **Safety by design:** No wallet connection, private keys, custody, transaction signing or autonomous trading. All forecasts, future fee yields and swap costs are *assumptions*, not observed future outcomes.

## 🖥️ Screenshots

**Agent analysis with tool-grounded execution**

<p align="center">
  <img src="docs/images/agent-analysis.webp" width="800" alt="RangeGuard AI showing a successful llm_tool_grounded run with three AI-selected read-only tool calls and deterministic financial explanation" />
</p>

<details>
<summary><strong>View full financial-analysis dashboard</strong></summary>
<br />
<img src="docs/images/dashboard-overview.webp" alt="RangeGuard AI break-even chart, verified live position, scenarios and strategy comparison" width="900" />
</details>

*Screenshots show a particular run and its assumptions; live prices and outputs will change.*

## 🚀 Try it

1. Open **[RangeGuard AI](https://range-guard-ai.vercel.app/)**.
2. Select **Synthetic Fixture** to explore the interface without RPC credentials, or choose **Verified Live** and enter a supported Base Uniswap v4 PositionManager **token ID**. This is **not** a wallet address or a Revert Finance position URL.
3. Inspect the snapshot: token pair, range, current price, balances, fees and block reference.
4. Change the price shocks, time horizon, assumed fee yield, relative efficiency multiplier (`k`), target range or costs.
5. Compare the strategy table and the **conditional break-even** chart.
6. Ask the read-only agent a what-if question, for example:

   > For the -10% ETH price scenario, compare HOLD and REBALANCE using the current assumptions.

7. Check the execution label: **`llm_tool_grounded`** indicates AI-selected tools; **`deterministic_templated_core`** indicates the non-LLM fallback.

**Supported live position scope:** standard static-fee Base **WETH/USDC** Uniswap v4 positions with no hooks, subject to on-chain validation. Other pairs, protocols, chains or unsupported configurations are deliberately rejected rather than approximated. Support can evolve; rely on the current application's validation messages.

## 🧠 How the analysis works

```text
User-selected Uniswap v4 position
               │
               ▼
      Verified Base RPC snapshot ──→ provenance / pinned block
               │
               ▼
    Deterministic liquidity & fee math
               │
               ▼
     Scenario / cost / inventory engine
               │
               ▼
    HOLD · REBALANCE · EXIT_TO_TOKENS
               │
               ▼
      Conditional break-even solver
               │
               ├──→ dashboard and structured report
               │
               └──→ read-only AI tool selection
                            │
                            ▼
                   grounded tool trace
                   + deterministic explanation
```

### Break-even, not a price prediction

For an assumed future fee yield `y` (in basis points per day), the model expresses the difference between REBALANCE and HOLD as:

```text
Δ(y) = W_REBALANCE(y) − W_HOLD(y) = A + y × B
```

When a finite threshold exists, `y* = -A / B`. The solver also handles cases in which one strategy dominates for all non-negative yields or the modeled outcomes are equal. A displayed **simple APR** is only an annualized scenario threshold, **not an attainable or predicted return**. Especially large thresholds indicate that the modeled change is difficult to justify by fees under those assumptions.

The scenario engine uses an explicitly simplified price path and an **idealized swap** at the modeled reference price. It is not a live swap quotation or an executable rebalance plan.

## 🧰 Technology

| Layer | Technologies / role |
| --- | --- |
| Frontend | Next.js, React, TypeScript, existing Tailwind-based styling |
| Blockchain | Base RPC, `viem`, Uniswap v4 `PositionManager` and `StateView` |
| Financial core | TypeScript, `BigInt` / Q96 fixed-point math, `decimal.js` |
| AI orchestration | Bounded read-only tool calling, Zod validation, OpenAI-compatible provider interface, deterministic fallback |
| Testing | Vitest, financial invariants and integration tests |
| Deployment | Vercel |

The project can use a compatible LLM gateway (for example **DeepSeek via TokenRouter**) when configured. API credentials are server-side only.

## 💻 Run locally

**Prerequisites:** Node.js, `pnpm`; an RPC endpoint is recommended for live-position analysis. Fixture mode does not require an API key, database or external LLM.

```bash
git clone https://github.com/ivanou-siarhei/RangeGuard-AI.git
cd RangeGuard-AI
pnpm install
pnpm dev
```

Open <http://localhost:3000>.

### Environment variables

Create `.env.local` in the project root (or configure these variables in Vercel). The example below describes the intended integration; **confirm exact variable names against the current agent code and `.env.example` before deploying**.

```dotenv
# Optional RPC for live Base reads
BASE_RPC_URL=https://mainnet.base.org

# Optional LLM; without it the app should use the deterministic fallback
OPENAI_API_KEY=your_provider_api_key
OPENAI_MODEL=your_supported_model_id
# For OpenAI-compatible gateways such as TokenRouter:
OPENAI_BASE_URL=https://api.tokenrouter.com/v1

# Optional persistence, not required for fixture mode
# DATABASE_URL=postgresql://...
```

Never commit `.env` or `.env.local`, and never expose provider keys through `NEXT_PUBLIC_*` variables. If a hosted agent is enabled, protect the paid endpoint with suitable limits.

### Checks

```bash
pnpm test
pnpm typecheck
pnpm build
```

Some live integration checks may be opt-in and require a compatible historical RPC. Do not equate passing mocked or fixture tests with verification of the deployed app against a live provider.

## 📁 Repository map

```text
src/
  app/         Next.js UI and API routes
  adapter/     Uniswap v4 RPC adapter and fixture boundaries
  core/        Deterministic liquidity math, accounting and scenarios
  agent/       Read-only tools, tool-call handling and fallback
  server/      Shared server validation and errors
  db/          Optional persistence
fixtures/      Reproducible test/demo inputs
FEEDBACK.md    Notes on Uniswap developer experience
SPEC.md        Project specification (verify the governing version)
```

## 🔎 Known limitations

- Designed for **one position at a time**, not background monitoring, wallet discovery, notifications or automatic rebalance execution.
- Live support is intentionally restricted to validated configurations; for example, a Base cbBTC/USDC NFT may be a valid Uniswap v4 position but still fall outside the supported allowlist.
- Future trading fees, future prices, gas and swap costs are hypothetical inputs or estimates. The application cannot guarantee which strategy will perform best.
- AI selection and result generation are separate: the LLM **selects tools**, while the numerical financial report is produced by deterministic code. Some requests may fall back when a model provider or validation fails.
- Contract reads, accrued-fee accounting and SDK parity should be independently checked when extending the app to new pools or deploying it for production financial use.

## 🏁 ETHGlobal Agentic Markets — Continuity Track

RangeGuard AI **was started before** the December 2026 hackathon. The project is prepared for the **Continuity Track**, rather than being presented as a from-scratch build.

The initial project already included the read-only decision-support concept, interface, Uniswap data adapter and mathematical scenario engine. Work during Agentic Markets focused on improving verified live-data analysis and fee handling, connecting scenarios to real snapshots, enabling AI-selected read-only tools, testing provider compatibility, and deploying a public demo.

For technical decisions and sponsor feedback, see [`FEEDBACK.md`](FEEDBACK.md) and the project specification. Git commit timestamps and release artifacts should be used to establish the exact boundary of pre-event versus event-time work.

## ⚠️ Disclaimer

RangeGuard AI is an **experimental research and decision-support application**, not financial advice or an investment recommendation. Its results are conditional on model inputs, simplifications and data availability. Always verify calculations and transactions independently before acting on them.

---

<div align="center">

**Don't just watch your range. Understand the trade-offs.**

[Open RangeGuard AI](https://range-guard-ai.vercel.app/) · [View the code](https://github.com/ivanou-siarhei/RangeGuard-AI) · [Uniswap v4 documentation](https://docs.uniswap.org/contracts/v4/overview)

</div>
