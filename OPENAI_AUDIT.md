# OpenAI G4 verification runbook

The OpenAI integration is not yet verified by a real OpenAI request. A prior live TokenRouter/DeepSeek test is evidence for that provider only. Tests using stubbed OpenAI responses are not proof of an OpenAI request. The model selects tools; the application discards model-authored prose and builds its numeric report and explanation from deterministic results. Only sanitized summaries and IDs, not complete financial reports, are sent back to the model.

## Local OpenAI test

1. Configure a server-only OpenAI project or service-account key in `.env.local` as `OPENAI_API_KEY`, and set `OPENAI_MODEL=gpt-4.1-mini`. Never paste the key into chat, browser code, logs or Git. The opt-in test forces the direct OpenAI endpoint and disables database persistence. API requests may consume paid credits; check account billing before running it.
2. In PowerShell, run:

   ```powershell
   $env:RANGEGUARD_OPENAI_LIVE_TEST = "1"
   pnpm exec vitest run src/agent/openai.integration.test.ts
   Remove-Item Env:RANGEGUARD_OPENAI_LIVE_TEST
   ```

3. A pass requires the four model-selected tool calls with provider IDs, an independently recomputed what-if report, and matching run IDs. A 401/403/429, timeout, invalid model response or incomplete trace is a failure, even when the API returns a deterministic fallback. Availability and rate limits may vary.

## Vercel production

- In Vercel, verify the production environment has an OpenAI key and a tool-calling OpenAI model ID. Remove or unset a TokenRouter `BASE_URL` when selecting OpenAI. Keep these values server-only and do not reveal them in screenshots or logs. Do not assume a key's existence proves it works.
- Deploy the reviewed commit using the normal authorized workflow; local uncommitted changes do not change production. Check the deployed commit and URL, then run one synthetic fixture analysis using “What if ETH falls 10% and rebalance costs double?”
- The agent panel must display `llm_tool_grounded`, model-selected calls, run IDs and the inputs/outputs for `get_position`, `calculate_risk`, `compare_strategies` and `run_what_if`. Compare the displayed assumptions and report with the deterministic scenario. The free-form model answer is not used as a financial source.
- Separately test a deployment without the OpenAI key or with provider access unavailable; verify the clearly labeled deterministic fallback and no fabricated model calls. Do not expose a production key to simulate failure. The `/api/health` endpoint alone does not test the provider or verify credentials.
- Inspect browser Network and served client bundles for the actual key without publishing the search value or screenshots. Verify Vercel environment scoping and server logs separately. The offline source scan is not a full security audit.

Official references: [GPT-4.1 mini capabilities](https://developers.openai.com/api/docs/models/gpt-4.1-mini) and [function calling](https://developers.openai.com/api/docs/guides/function-calling).
