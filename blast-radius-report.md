# Blast-Radius Report

**System:** URL shortener: `shortener` → Toxiproxy → `links` (critical) and `analytics` (optional)
**Traffic:** 30 clicks per second, 80% of them to 10 popular links
**Drill timeline:** 10 s normal, 30 s with the fault, 20 s to recover

Write each hypothesis **before** you run the experiment. Fill in the rest from the drill result.

---

## Experiment 1: `analytics-slow` (analytics answers 2 seconds late)

**Hypothesis:**

| | Before the fix | After the fix |
| --- | --- | --- |
| Settings | `CLICKS=wait` | `CLICKS=background` |
| Clicks redirected during the fault | | |
| p95 redirect latency during the fault | | |
| Analytics calls that failed or were skipped | | |
| Back to normal after the fault ended | | |

**What actually broke:**

**Fix applied:**

---

## Experiment 2: `links-down` (links can't be reached at all)

**Hypothesis:**

| | Result |
| --- | --- |
| Settings | `CLICKS=background`, `LINKS_TIMEOUT_MS=500` |
| Clicks redirected during the fault | |
| Of them from the cache | |
| p95 redirect latency during the fault | |
| Calls to links per second during the fault | |
| Back to normal after the fault ended | |

**What actually broke:**

---

## Experiment 3: `links-slow` (links answers 400 ms late)

**Hypothesis:**

| | Before the fix | After the fix |
| --- | --- | --- |
| Settings | `LINKS_TIMEOUT_MS=500` | `LINKS_TIMEOUT_MS=100` |
| Clicks redirected during the fault | | |
| Of them from the cache | | |
| p95 redirect latency during the fault | | |
| Calls to links per second during the fault | | |
| Back to normal after the fault ended | | |

**What actually broke:**

**Fix applied:**

---

## What I Learned

-
