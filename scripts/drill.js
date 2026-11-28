// scripts/drill.js: run one chaos experiment from start to finish.
// Usage: node scripts/drill.js <experiment>
// Timeline: 10 s normal traffic, 30 s with the fault, 20 s to recover.
const { startLoad, formatLine, p95, getJson } = require("./load");

const TOXIPROXY = process.env.TOXIPROXY_URL || "http://localhost:8474";
const SHORTENER = process.env.SHORTENER_URL || "http://localhost:3000";
const BEFORE_S = 10;
const FAULT_S = 30;
const AFTER_S = 20;

// Send one command to Toxiproxy's control API.
async function toxiproxy(method, path, body) {
  const res = await fetch(`${TOXIPROXY}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Toxiproxy ${method} ${path} answered ${res.status}: ${await res.text()}`);
}

// Add delay to everything a service sends back.
const addLatency = (proxy, ms) =>
  toxiproxy("POST", `/proxies/${proxy}/toxics`, {
    name: `${proxy}-slow`,
    type: "latency",
    stream: "downstream",
    attributes: { latency: ms },
  });

// The experiments. Each one has a description and a way to start the fault.
const EXPERIMENTS = {
  "analytics-slow": {
    fault: "analytics answers 2 seconds late",
    start: () => addLatency("analytics", 2000),
  },
  "links-down": {
    fault: "links can't be reached at all",
    start: () => toxiproxy("POST", "/proxies/links", { enabled: false }),
  },
  "links-slow": {
    fault: "links answers 400 ms late",
    start: () => addLatency("links", 400),
  },
};

// The stop button: remove every toxic and turn every proxy back on.
const removeFault = () => toxiproxy("POST", "/reset");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percent = (part, whole) => (whole === 0 ? "-" : `${Math.round((100 * part) / whole)}%`);

function summarize(seconds) {
  const sum = (list, key) => list.reduce((total, s) => total + s[key], 0);
  const phase = (name) => seconds.filter((s) => s.phase === name);
  const before = phase("before");
  const during = phase("during");
  const after = phase("after");

  const describe = (list) => {
    const clicks = sum(list, "ok") + sum(list, "fallback") + sum(list, "failed");
    const linksCalls = list.filter((s) => s.linksCalls !== null);
    return {
      redirected: percent(sum(list, "ok") + sum(list, "fallback"), clicks),
      fromCache: percent(sum(list, "fallback"), clicks),
      p95: p95(list.flatMap((s) => s.times)),
      linksCalls: linksCalls.length ? Math.round(sum(linksCalls, "linksCalls") / linksCalls.length) : "?",
    };
  };

  // Back to normal = the first second after the fault with no failures, no cache answers,
  // and a p95 close to what it was before the fault.
  const normalP95 = Math.max(50, 3 * (p95(before.flatMap((s) => s.times)) || 0));
  const recovered = after.findIndex((s) => s.failed === 0 && s.fallback === 0 && s.p95 !== null && s.p95 <= normalP95);

  return { before: describe(before), during: describe(during), recoveredAfter: recovered === -1 ? null : recovered + 1 };
}

async function main() {
  const name = process.argv[2];
  const experiment = EXPERIMENTS[name];
  if (!experiment) {
    console.log(`Usage: node scripts/drill.js <${Object.keys(EXPERIMENTS).join(" | ")}>`);
    process.exit(1);
  }

  await removeFault(); // start clean, even if an earlier drill was interrupted
  const settingsBefore = await getJson(`${SHORTENER}/admin/stats`);
  console.log(`Drill "${name}": ${experiment.fault}`);
  console.log(`Settings: protection=${settingsBefore.protection} fallback=${settingsBefore.fallback} ` +
    `clicks=${settingsBefore.clicks} linksTimeoutMs=${settingsBefore.linksTimeoutMs}`);
  console.log(`Timeline: ${BEFORE_S} s normal, ${FAULT_S} s fault, ${AFTER_S} s recovery. Ctrl+C stops the drill and removes the fault.\n`);

  // The stop button also works halfway through: Ctrl+C always removes the fault.
  process.on("SIGINT", async () => {
    console.log("\n[drill] stopped early, removing the fault");
    await removeFault().catch((err) => console.log(`[drill] could not remove the fault: ${err.message}`));
    process.exit(1);
  });

  const seconds = [];
  let currentPhase = "before";
  const load = startLoad({
    onSecond: (r) => {
      seconds.push({ ...r, phase: currentPhase });
      console.log(formatLine(seconds.length, r));
    },
  });

  await sleep(BEFORE_S * 1000);
  await experiment.start();
  currentPhase = "during";
  console.log(`[drill] FAULT ON: ${experiment.fault}`);

  await sleep(FAULT_S * 1000);
  await removeFault();
  currentPhase = "after";
  console.log("[drill] FAULT OFF: Toxiproxy reset");

  await sleep(AFTER_S * 1000);
  load.stop();

  const settingsAfter = await getJson(`${SHORTENER}/admin/stats`);
  const result = summarize(seconds);
  const row = (label, a, b) => console.log(`${label.padEnd(28)}${String(a).padStart(10)}${String(b).padStart(18)}`);

  console.log(`\n=== Drill result: ${name} (${experiment.fault}) ===`);
  row("", "before", "during the fault");
  row("clicks redirected", result.before.redirected, result.during.redirected);
  row("  of them from the cache", result.before.fromCache, result.during.fromCache);
  row("p95 redirect latency (ms)", result.before.p95, result.during.p95);
  row("calls to links per second", result.before.linksCalls, result.during.linksCalls);
  console.log(`analytics calls that failed or were skipped: ${settingsAfter.analyticsErrors - settingsBefore.analyticsErrors}`);
  console.log(result.recoveredAfter === null
    ? `back to normal: not within ${AFTER_S} s of removing the fault`
    : `back to normal: ${result.recoveredAfter} s after the fault was removed`);
  process.exit(0);
}

main().catch(async (err) => {
  console.error(`[drill] ${err.message}`);
  await removeFault().catch(() => {});
  process.exit(1);
});
