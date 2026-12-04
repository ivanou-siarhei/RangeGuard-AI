# RangeGuard AI — demo and submission checklist

This is a recording plan, not a completed video or a claim of eligibility. Record 2–4 minutes, and verify the selected track and exact submission requirements in the ETHGlobal participant dashboard.

## Recording plan

1. **Problem and boundaries (0:00–0:25).** Explain that RangeGuard compares HOLD, REBALANCE and EXIT_TO_TOKENS under stated assumptions. It is read-only: no wallet connection, signing or execution.
2. **Protocol snapshot (0:25–0:55).** If live RPC works, load the public Base position `3263046`; show the pinned block, source and derived accrued fees, or the unknown-fee label if their read failed. Its position and liquidity may have changed. If unavailable, show the error and explicitly select a synthetic fixture.
3. **Scenario (0:55–1:40).** On a known-fee synthetic fixture, show price shocks, horizon, assumed fees, `k` and costs. Explain the idealized swap and show the per-shock break-even cases and token balances. This is sensitivity analysis, not a forecast.
4. **Agent (1:40–2:30).** Ask “What if ETH falls 10% and rebalance costs double?” Open the trace to show the selected tools, IDs and returned deterministic results. Only describe it as AI-selected if the interface actually reports that mode. If the provider is unavailable, show the explicitly labelled deterministic fallback instead.
5. **Limits (2:30–3:00).** Explain that live fees can be unknown if a required read fails, that scenarios use a pinned historical block and assumptions, and that there is no transaction preview. Never imply the synthetic result is live or guaranteed.

Before recording, hide secrets and unrelated windows; do not show `.env`. Use actual outputs from the run, including any errors.

## Submission checklist

- Confirm the deadline and selected track in the ETHGlobal dashboard. ETHGlobal's public event pages state **6 December 2026 at 12:00 EST** (20:00 Europe/Minsk) and require a 2–4 minute demo video: [submission details](https://ethglobal.com/events/agenticmarkets/info/details).
- Confirm eligibility and accurately distinguish work before and during the event. The existing project predates the 3 December start; do not describe it as a from-scratch project.
- Publish an open-source repository only when authorized; confirm its visibility and commit history. The current initial commit was created on 4 December and the working tree has uncommitted changes. A single initial commit does not establish when the included work was written.
- For the Uniswap Foundation prize, the [event prize brief](https://ethglobal.com/events/agenticmarkets/prizes) requires a public GitHub repository, `FEEDBACK.md`, and the [Uniswap Developer Feedback Form](https://developers.uniswap.org/hackathon-feedback) containing a link to that file. Submit the form only after the repository and link exist. Verify the exact track and any dashboard requirements.
- Record and submit the actual video and complete the dashboard submission. Neither a video nor a completed form is implied by this checklist.
