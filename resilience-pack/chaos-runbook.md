# Chaos Runbook: URL Shortener

**Owner:** Shortener on-call
**Last run:** 2026-12-01 10:40 UTC

## Purpose

Check, regularly and safely, that the shortener survives its dependencies failing: `links` slow, `links` down, `analytics` slow. Run it after every change to timeouts, the breaker or the cache.

## Before You Start

- [ ] The stack is running: `docker compose ps` shows 6 services `Up`.
- [ ] The dashboard is open (Grafana, port `3234`) and normal: green `ok` line, `Failed` not rising, breaker `CLOSED`.
- [ ] No fault is left over from an earlier drill:
      `curl -s http://localhost:8474/proxies | jq 'map_values({enabled, toxics: (.toxics | length)})'`
      shows every proxy `enabled: true` with `toxics: 0`.
- [ ] The team knows a drill is starting (say so in the team chat).

## Abort Conditions

Stop the drill **at once** with **Ctrl+C** if any of these happens. Ctrl+C removes the fault.

| Signal | Where to see it | Abort if |
| --- | --- | --- |
| Clicks redirected (`ok` + `fallback`) | drill output, every second | below 70% for 5 seconds in a row |
| Failed clicks | dashboard, red line | above 10 per second |
| p95 redirect time | drill output | above 500 ms for 5 seconds in a row |
| Breaker | dashboard, breaker bar | still `OPEN` 30 seconds after the fault was removed |

## Steps

Run the experiments one at a time. For each one: write the hypothesis in the table **before** running it, run the command, then compare the drill result with "Expected".

| # | Experiment | Command | Hypothesis (write first) | Expected (from Lab 2) |
| --- | --- | --- | --- | --- |
| 1 | `analytics` 2 s slow | `docker compose exec shortener node scripts/drill.js analytics-slow` | Redirects don't notice; only analytics calls time out | 100% redirected, p95 unchanged |
| 2 | `links` down | `docker compose exec shortener node scripts/drill.js links-down` | Popular links keep working from the cache; the breaker opens and closes by itself | ~80% redirected from the cache, breaker opens within ~5 s, back to normal within ~10 s |
| 3 | `links` 400 ms slow | `docker compose exec shortener node scripts/drill.js links-slow` | The 100 ms timeout counts it as failing; the breaker opens | ~80% redirected from the cache, breaker opens, `links` gets almost no calls |

## How to Undo

1. **Ctrl+C** in the drill removes the fault automatically.
2. If the drill crashed or the terminal closed, remove every fault by hand:
   `curl -s -X POST http://localhost:8474/reset`
3. Check that nothing is left: run the `curl ... /proxies` command from **Before You Start** again.
4. If the breaker is still `OPEN` 30 seconds after the fault was removed: `docker compose restart shortener`.

## Results

| Date and time (UTC) | Experiment | Hypothesis held? | Notes |
| --- | --- | --- | --- |
| 2026-12-01 10:41 | analytics-slow | Yes | p95 15 ms before and during; ~900 analytics calls given up on |
| 2026-12-01 10:43 | links-down | Yes | 83% redirected, breaker open after ~5 s, normal again 6 s after the fault |
| 2026-12-01 10:45 | links-slow | Yes | 84% redirected from the cache, ~5 calls/s to links during the fault |
