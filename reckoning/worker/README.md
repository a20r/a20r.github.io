# Dead Reckoning interpreter Worker

This Cloudflare Worker reads a player's typed answer and returns where on Earth the words point. It holds the Anthropic API key, so the key never reaches the browser. The page sends the answer text and nothing else. The Worker is never told the target coordinates.

## What it does

- It serves one endpoint, `POST /interpret`, with the body `{"text": "<answer>"}`.
- It sends the text to Claude with a fixed system prompt and a JSON schema, and returns `{"status", "label", "lat", "lon", "radius_km", "remark"}`.
- It validates the model's output before returning it. Latitude must be within the poles, longitude is wrapped into range, the radius is clamped to 5 to 5,000 km, and the label and remark are cleaned and limited in length.
- It answers only the origins on its allowlist, and it answers within 10 seconds or returns an error.

Errors are JSON of the form `{"error": "<code>"}`.

| Status | Code | Meaning |
|---|---|---|
| 400 | `bad_request` | The body is not JSON, has the wrong shape, has an empty text or has a key other than `text`. |
| 403 | `origin_not_allowed` | The `Origin` header is missing or not on the allowlist. |
| 404 | `not_found` | The path is not `/interpret`. |
| 405 | `method_not_allowed` | The method is not `POST` or `OPTIONS`. |
| 413 | `too_large` | The body is over 2,048 bytes or the text is over 200 characters. |
| 429 | `rate_limited` | A rate limit was hit, in the Worker or at the Anthropic API. |
| 502 | `upstream_error` | The API failed, refused, ran out of tokens or returned an unusable reading. |
| 503 | `not_configured` | The `ANTHROPIC_API_KEY` secret is not set. |
| 504 | `upstream_timeout` | The model did not answer within 10 seconds. |

## Files

| File | Purpose |
|---|---|
| `src/prompt.mjs` | The model id, the request parameters, the system prompt and the output schema. |
| `src/handler.mjs` | The request handler. The Worker, the dev server, the eval and the tests all use it. |
| `src/index.mjs` | The Worker entry point. |
| `wrangler.toml` | The Worker configuration: allowed origins and rate limits. |
| `dev-server.mjs` | Runs the handler under Node for local development. |
| `mock-anthropic.mjs` | A local stand-in for the Anthropic Messages API, used by the tests and the dev server. |
| `eval.mjs`, `eval-table.json` | The reading eval from the product spec and its 36 cases. |
| `test/` | Tests for Node's built-in runner. They use the mock and never call the live API. |

## Deploy

1. Run `npm ci` in this directory. Node 22 or later is required.
2. Run `npx wrangler login`.
3. Run `npx wrangler secret put ANTHROPIC_API_KEY` and paste the key at the prompt. The key is stored by Cloudflare as a secret. It never goes in `wrangler.toml` or any other file in the repository.
4. If the page is not served from `https://a20r.github.io`, set `ALLOWED_ORIGINS` in `wrangler.toml` to a comma-separated list of the origins that serve it. Leave `ALLOW_LOCALHOST` at `"0"`.
5. Run `npx wrangler deploy` and note the URL it prints.
6. Put `<that URL>/interpret` in `reckoning/config.js` as `PROXY_URL`, then commit and push. While `PROXY_URL` is empty the game uses the offline reader and says so.
7. Run the eval against the deployed Worker as described below.

`npx wrangler tail` shows the Worker's logs. Each call logs one JSON line with the status, the duration, the answer's length and the token counts. The logs never contain the answer text, the label or the key.

## Run locally

- `npm test` runs the tests.
- `node dev-server.mjs` serves `http://localhost:8787/interpret` and allows pages on `localhost` and `127.0.0.1`. A port can be given as an argument.
  - Without `ANTHROPIC_API_KEY` in the environment, or with `--mock`, it starts the mock on port 8788 and returns canned readings whose labels begin with `Mock reading:`. No model is called. Typing `mock:refusal`, `mock:500`, `mock:429`, `mock:slow`, `mock:malformed` or `mock:max_tokens` as the answer triggers that failure.
  - With `ANTHROPIC_API_KEY` set, it calls the live API and the key is billed.
- To point the page at it, open the game with `?debug=1&proxy=http://localhost:8787/interpret`.
- `npx wrangler deploy --dry-run` bundles the Worker without an account or a deploy.

## Run the eval

The eval sends the 36 answers of PRD section 4.3 through the interpreter and prints one row per answer: the expected and actual status, the label for a person to judge, the distance from the expected centre, the radius and the latency. The last line reports `PASS` or `FAIL` against acceptance criterion 27, and the exit code is non-zero on `FAIL`. Criterion 27 requires a correct status on at least 33 of 36 answers, including all four numeric-coordinate answers and both injection answers, and a centre and radius within tolerance on at least 17 of the 21 `ok` answers.

- `node eval.mjs https://<worker host>/interpret` runs it against the deployed Worker. This needs no local credential and tests what players will use. Add `--origin <origin>` if `https://a20r.github.io` is not on the Worker's allowlist.
- `node eval.mjs --sdk-credentials` runs the handler in this process against the live API, using the sign-in from `ant auth login`. If Claude Code warns that its own `/login` is expiring or has ended, run `/login` first, because Claude Code can otherwise switch to this sign-in and bill the Console organisation.
- `ANTHROPIC_API_KEY=... node eval.mjs` does the same with an API key.
- `node eval.mjs --mock` checks the harness against the mock. It prints `NOT EVALUATED` and is never a result.

A run makes 36 calls, four at a time, and costs about as much as seven games. The model's answers vary slightly from run to run. The prompt deliberately does not quote the eval's answers or their numbers, apart from a few phrases that define a rule, so the eval measures reading and not recall.

This eval has not been run against the live model in the build session, because no key was available there. The first real run is yours.

## Cost

- The model is `claude-opus-5-5` at low effort. The list price used below is $4 per million input tokens, $0.20 per million cached input tokens and $20 per million output tokens. Check the current price list before relying on these figures.
- The system prompt is about 2,500 tokens. This is an estimate from its length (about 10,300 characters), not a measured count. Each call also sends the schema and an answer of at most 200 characters.
- The prompt is marked for caching. The first call in any five-minute window pays about 1.25 times the input price for it, and later calls in the window pay the cached price.
- Output is capped at 2,048 tokens per call. The model's thinking counts towards the cap, and the JSON itself is about 100 tokens. A reply cut off by the cap is returned as `502 upstream_error`, so the cap is set well above what a reading should need.
- Estimated cost per call: about $0.015 to $0.055 for an uncached call, and about $0.003 to $0.04 for a cached one, depending on how much the model thinks. The upper figures are a call that uses the whole output cap, which low effort should rarely do. A five-round game is therefore roughly $0.03 to $0.22. These are estimates. The `reading` log lines give the real token counts once the Worker is live.
- Server-side fallbacks are on. If the model declines an answer for policy reasons, the API retries it on a fallback model inside the same call, at that model's price.
- To change the model, edit the `MODEL` constant in `src/prompt.mjs` and deploy again. `EFFORT` and `MAX_TOKENS` are in the same file. Run the eval after any change to that file.

## Abuse and rate limiting

The endpoint is public and every call spends API credit. The origin allowlist stops other websites from calling it from a browser. It does not stop a script, because a script can send any `Origin` header. These limits are in place:

- The text is capped at 200 characters and the output at 2,048 tokens, so a single call has a fixed maximum cost.
- `wrangler.toml` declares two Workers rate limiting bindings. `RATE_LIMIT_CLIENT` allows 20 calls per minute per client address, and `RATE_LIMIT_GLOBAL` allows 120 calls per minute in total. A call over either limit gets `429 rate_limited` and does not reach the API. Edit `limit` in `wrangler.toml` to change them. Each `namespace_id` must be unique within your Cloudflare account, so change the two ids if they collide with another Worker of yours.
- Cloudflare counts these limits separately in each of its locations and describes them as approximate. Players behind one shared address share the per-client limit. Treat the bindings as a brake on casual abuse, not as a budget.
- Set a spend limit for the API key in the Anthropic Console, ideally on a workspace used only by this Worker. That is the only hard ceiling on cost.
- A Cloudflare WAF rate limiting rule on `/interpret` can be added in the dashboard as a further layer. See Cloudflare's documentation for where such rules apply.

If the handler finds no rate limiting binding, as in local runs and tests, it applies no limit.
