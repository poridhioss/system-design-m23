# Postmortem: Some redirects failed and most were served from an old copy after a links deploy

**Date of incident:** 2026-11-30
**Author:** Shortener on-call
**Status:** Final

> This postmortem is **blameless**. It asks what let this happen, not who did it.

---

## Summary

For about 3.5 minutes, the `links` service answered every lookup in about 600 ms after version 2 was deployed. The shortener gives up on `links` after 100 ms, so its circuit breaker opened: about 84% of clicks were answered from the shortener's cache and about 16% failed. Rolling `links` back to version 1 fixed it.

## Impact

| | |
| --- | --- |
| Duration (first impact → back to normal) | 3 min 27 s (10:15:05 → 10:18:32 UTC) |
| Clicks during the incident | ~5,400 |
| Clicks answered from the cache (stale but working) | 4,480 |
| Clicks that failed | 870 |
| Features affected | Redirects for links that weren't cached failed; cached redirects could have pointed to an outdated address |

Numbers from the Grafana dashboard ("Answered from cache" and "Failed" panels, last 15 minutes).

## Timeline (UTC)

| Time | Event |
| --- | --- |
| 10:15:02 | `links` v2 deployed (new: blocklist check on every lookup) |
| 10:15:05 | First user impact: lookups take ~600 ms, above the 100 ms timeout |
| 10:15:31 | Detected on the dashboard: red `failed` line, yellow `fallback` line, breaker `OPEN` |
| 10:17:48 | Diagnosis: `links` answers in ~600 ms; `links` restarted recently; `deploy.log` shows the v2 deploy at 10:15:02 |
| 10:18:10 | Mitigation: rolled `links` back to v1 |
| 10:18:32 | Breaker closed at its next test call, all clicks `ok` again |

**Time to detect:** 26 seconds (first impact → detected)
**Time to mitigate:** 3 min 01 s (detected → back to normal)

## Root Cause

`links` v2 added a database query to every lookup, and nothing between writing the code and serving all users checked how fast a lookup was.

1. **Why did users get errors?** The shortener's circuit breaker opened, and clicks for links that weren't in the cache had no fallback.
2. **Why did the breaker open?** Every call to `links` took ~600 ms, above the shortener's 100 ms timeout.
3. **Why was `links` slow?** v2 checks every link against a blocklist table that has no index, so each lookup reads the whole table.
4. **Why wasn't the slowness caught before release?** There is no automated speed test for `links`; the change was tried with one manual click, which can't show that 600 ms is too slow.
5. **Why did it reach all users at once?** The deploy replaced the only `links` instance in one step, with no gradual rollout and no automatic rollback.

## What Went Well

- The breaker and the cache kept about 84% of clicks working during the whole incident.
- The dashboard made the problem obvious within half a minute.
- Asking "what changed?" found the cause without reading any code; a rollback was one setting and one restart.

## What Went Badly

- Detection depended on a person watching the dashboard. There is no alert.
- About 870 users got an error.
- The deploy went to 100% of traffic at once.

## Where We Got Lucky

- The bad deploy happened while someone was watching. At night, it could have lasted hours.
- The incident was short, so the cached copies were only minutes old.

## Action Items

| # | Action | Type | Owner | Due date |
| --- | --- | --- | --- | --- |
| 1 | Add a test that fails if a `links` lookup takes longer than 50 ms | prevent | Links team | 2026-12-08 |
| 2 | Add an index to the blocklist table before v2 is deployed again | prevent | Links team | 2026-12-05 |
| 3 | Alert the on-call person when the breaker stays open for 30 seconds | detect | On-call lead | 2026-12-04 |
| 4 | Deploy `links` to a small share of traffic first (canary), with automatic rollback if p95 rises | mitigate | Platform team | 2026-12-19 |
