// scripts/load.js: send a steady stream of clicks and report once per second.
// Run it by itself:  node scripts/load.js [clicks per second]   (stop with Ctrl+C)
// or use startLoad() from another script, like drill.js does.
const SHORTENER = process.env.SHORTENER_URL || "http://localhost:3000";
const LINKS_ADMIN = process.env.LINKS_ADMIN_URL || "http://localhost:3001";

// Like on the real web, most clicks go to a few popular links:
// 80% to c001-c010, 20% to the other 90 links (c011-c100).
function pickCode() {
  const n = Math.random() < 0.8
    ? 1 + Math.floor(Math.random() * 10)
    : 11 + Math.floor(Math.random() * 90);
  return `c${String(n).padStart(3, "0")}`;
}

// 95% of these times were at least this fast.
function p95(times) {
  if (times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

async function getJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(500) });
    return await res.json();
  } catch {
    return null;
  }
}

// Send `rate` clicks per second. Once per second, call onSecond() with that second's results.
function startLoad({ rate = 30, onSecond }) {
  let inFlight = 0;                                          // clicks sent but not answered yet
  let second = { ok: 0, fallback: 0, failed: 0, times: [] }; // results of the current second
  let lastLinksCalls = null;

  // One click: ask for the redirect, but don't follow it (we only care about the 302).
  async function click() {
    inFlight++;
    const start = Date.now();
    let result = "failed";
    try {
      const res = await fetch(`${SHORTENER}/${pickCode()}`, { redirect: "manual" });
      await res.arrayBuffer(); // read the body so the connection can be reused
      if (res.status === 302) result = res.headers.get("x-source") === "cache" ? "fallback" : "ok";
    } catch {
      // connection refused or reset: counts as failed
    }
    inFlight--;
    second[result]++;
    second.times.push(Date.now() - start);
  }

  async function report() {
    const done = second;
    second = { ok: 0, fallback: 0, failed: 0, times: [] };
    const flying = inFlight;

    const [stats, links] = await Promise.all([
      getJson(`${SHORTENER}/admin/stats`),
      getJson(`${LINKS_ADMIN}/admin/stats`),
    ]);
    const callsNow = links ? links.calls : null;
    const linksCalls = callsNow !== null && lastLinksCalls !== null ? callsNow - lastLinksCalls : null;
    if (callsNow !== null) lastLinksCalls = callsNow;

    onSecond({
      ...done,
      p95: p95(done.times),
      inFlight: flying,
      breaker: stats ? stats.breaker : "?",
      linksCalls,
    });
  }

  const timers = [setInterval(click, 1000 / rate), setInterval(report, 1000)];
  return { stop: () => timers.forEach(clearInterval) };
}

// One summary line, for example:
// t=  12s | ok  28  fallback   0  failed   2 | p95   410 ms | in flight  31 | breaker closed   | calls to links  30
function formatLine(t, r) {
  const pad = (value, width) => String(value === null ? "?" : value).padStart(width);
  return (
    `t=${pad(t, 4)}s | ok ${pad(r.ok, 3)}  fallback ${pad(r.fallback, 3)}  failed ${pad(r.failed, 3)}` +
    ` | p95 ${pad(r.p95 === null ? "-" : r.p95, 5)} ms | in flight ${pad(r.inFlight, 3)}` +
    ` | breaker ${r.breaker.padEnd(8)} | calls to links ${pad(r.linksCalls, 3)}`
  );
}

module.exports = { startLoad, formatLine, p95, getJson };

// Run by itself: print one line per second, and a summary on Ctrl+C (like in Lab 1).
if (require.main === module) {
  const rate = Number(process.argv[2] || 30);
  const startedAt = Date.now();
  const total = { ok: 0, fallback: 0, failed: 0, worstP95: 0, mostInFlight: 0 };

  console.log(`Sending ${rate} clicks per second to ${SHORTENER}. Press Ctrl+C to stop.`);
  startLoad({
    rate,
    onSecond: (r) => {
      total.ok += r.ok;
      total.fallback += r.fallback;
      total.failed += r.failed;
      if (r.p95 !== null) total.worstP95 = Math.max(total.worstP95, r.p95);
      total.mostInFlight = Math.max(total.mostInFlight, r.inFlight);
      console.log(formatLine(Math.round((Date.now() - startedAt) / 1000), r));
    },
  });

  process.on("SIGINT", () => {
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    console.log(`\n--- Summary over ${seconds} s ---`);
    console.log(`ok ${total.ok}  fallback ${total.fallback}  failed ${total.failed}`);
    console.log(`worst p95: ${total.worstP95} ms   most in flight: ${total.mostInFlight}`);
    process.exit(0);
  });
}
