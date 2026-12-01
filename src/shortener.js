// src/shortener.js: the only service users talk to. Creates short links and redirects.
const express = require("express");
const { createBreaker, stateOf } = require("./breaker");
const { registry, redirects, redirectSeconds, breakerOpen } = require("./metrics");

const LINKS_URL = process.env.LINKS_URL || "http://localhost:3001";
const ANALYTICS_URL = process.env.ANALYTICS_URL || "http://localhost:3002";
const PUBLIC_URL = process.env.PUBLIC_URL || "http://localhost:3000";
const PROTECTION = process.env.PROTECTION || "none"; // none | timeout | breaker
const FALLBACK = process.env.FALLBACK || "none";     // none | cache
const CLICKS = process.env.CLICKS || "wait";         // wait | background

const breakerConfig = require("../resilience-pack/circuit-breaker-config");
const LINKS_TIMEOUT_MS = breakerConfig.timeoutMs; // how long we wait for links
const CACHE_SIZE = 20;              // how many recently used links we keep a copy of
const ANALYTICS_TIMEOUT_MS = 300;   // CLICKS=background: give up on analytics after 300 ms
const ANALYTICS_MAX_IN_FLIGHT = 20; // CLICKS=background: at most 20 analytics calls at once

const app = express();
app.use(express.json());

// ---- 1. Ask the links service where a code goes ---------------------------------

async function askLinks(code) {
  // With PROTECTION=none we wait as long as links takes. Otherwise we give up after LINKS_TIMEOUT_MS.
  const options = PROTECTION === "none" ? {} : { signal: AbortSignal.timeout(LINKS_TIMEOUT_MS) };
  const res = await fetch(`${LINKS_URL}/links/${encodeURIComponent(code)}`, options);
  if (res.status === 404) return null; // a correct answer ("no such link"), not a failure
  if (!res.ok) throw new Error(`links answered ${res.status}`);
  return (await res.json()).url;
}

const breaker = createBreaker(askLinks, "links", breakerConfig);

function lookup(code) {
  if (PROTECTION === "breaker") return breaker.fire(code); // goes through the breaker
  return askLinks(code);                                   // calls links directly
}

// ---- 2. The fallback cache: copies of recently used links ------------------------

const cache = new Map(); // code -> long URL, oldest first

function remember(code, url) {
  cache.delete(code); // remove and add again, so this code becomes the newest
  cache.set(code, url);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value); // forget the oldest
}

// ---- 3. Tell analytics about the click -------------------------------------------

let analyticsInFlight = 0; // analytics calls running right now
let analyticsErrors = 0;   // analytics calls that failed, timed out, or were skipped

function sendClick(code, options = {}) {
  return fetch(`${ANALYTICS_URL}/clicks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    ...options,
  });
}

// CLICKS=wait (Lab 1's way): the redirect waits until analytics has answered.
async function recordClickAndWait(code) {
  try {
    await sendClick(code);
  } catch (err) {
    analyticsErrors++; // a lost click count is not a reason to fail the redirect
  }
}

// CLICKS=background: the redirect doesn't wait. A short timeout and a cap on calls
// running at once (the bulkhead) stop slow analytics calls from piling up.
async function recordClickInBackground(code) {
  if (analyticsInFlight >= ANALYTICS_MAX_IN_FLIGHT) {
    analyticsErrors++; // the bulkhead is full: skip this click count
    return;
  }
  analyticsInFlight++;
  try {
    await sendClick(code, { signal: AbortSignal.timeout(ANALYTICS_TIMEOUT_MS) });
  } catch (err) {
    analyticsErrors++;
  } finally {
    analyticsInFlight--;
  }
}

// ---- 4. Routes ---------------------------------------------------------------------

app.get("/health", (req, res) => res.json({ status: "ok" }));

// The current settings and breaker state, read by scripts/load.js every second.
app.get("/admin/stats", (req, res) => {
  res.json({
    protection: PROTECTION,
    fallback: FALLBACK,
    clicks: CLICKS,
    linksTimeoutMs: LINKS_TIMEOUT_MS,
    breaker: PROTECTION === "breaker" ? stateOf(breaker) : "off",
    cached: cache.size,
    analyticsInFlight,
    analyticsErrors,
    breakerConfig, // the settings loaded from the resilience pack
  });
});

// The numbers for Prometheus. It reads this page every 5 seconds.
app.get("/metrics", async (req, res) => {
  breakerOpen.set(PROTECTION === "breaker" && stateOf(breaker) !== "closed" ? 1 : 0);
  res.type(registry.contentType).send(await registry.metrics());
});

// Create a short link.
app.post("/links", async (req, res) => {
  const { url } = req.body || {};
  try {
    new URL(url);
  } catch {
    return res.status(400).json({ error: "a valid url is required" });
  }
  const answer = await fetch(`${LINKS_URL}/links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!answer.ok) return res.status(503).json({ error: "could not save the link, try again soon" });
  const { code } = await answer.json();
  res.status(201).json({ code, shortUrl: `${PUBLIC_URL}/${code}`, url });
});

// Follow a short link.
app.get("/:code", async (req, res) => {
  const { code } = req.params;
  const stopTimer = redirectSeconds.startTimer();
  const measure = (result) => { // count this redirect and record how long it took
    redirects.inc({ result });
    stopTimer();
  };
  let url;
  let source = "links";

  try {
    url = await lookup(code);
  } catch (err) {
    // links was too slow, failed, or the breaker refused the call
    if (FALLBACK !== "cache" || !cache.has(code)) {
      measure("failed");
      return res.status(503).json({ error: "links is unavailable, try again soon" });
    }
    url = cache.get(code);
    source = "cache";
  }

  if (!url) {
    measure("not_found");
    return res.status(404).json({ error: "link not found" });
  }
  if (source === "links") remember(code, url);

  if (CLICKS === "background") {
    recordClickInBackground(code); // no await: the user doesn't wait for analytics
  } else {
    await recordClickAndWait(code);
  }
  measure(source === "cache" ? "fallback" : "ok");
  res.set("X-Source", source).redirect(302, url);
});

// Warm-up: the very first call to links is slow (new connection, code loading for the
// first time) and can take longer than the 100 ms timeout. Make that call ourselves,
// with no timeout, so no user's click pays for it. If links isn't up yet, try again.
async function warmUp() {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await fetch(`${LINKS_URL}/links/c001`);
      console.log("[shortener] warm-up call to links done");
      return;
    } catch (err) {
      await new Promise((resolve) => setTimeout(resolve, 1000)); // not up yet: wait 1 s
    }
  }
  console.log("[shortener] warm-up gave up: links did not answer within 30 s");
}

app.listen(3000, () => {
  console.log(`[shortener] listening on port 3000 (protection: ${PROTECTION}, fallback: ${FALLBACK}, ` +
    `clicks: ${CLICKS}, links timeout: ${LINKS_TIMEOUT_MS} ms)`);
  warmUp();
});
