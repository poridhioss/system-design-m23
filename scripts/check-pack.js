// scripts/check-pack.js: check the resilience pack, then prove the protections work with two live drills.
// Usage: node scripts/check-pack.js   (takes about 1 minute)
const fs = require("fs");
const path = require("path");
const { startLoad, getJson } = require("./load");

const PACK = path.join(__dirname, "..", "resilience-pack");
const TOXIPROXY = process.env.TOXIPROXY_URL || "http://localhost:8474";
const SHORTENER = process.env.SHORTENER_URL || "http://localhost:3000";
const FILES = ["circuit-breaker-config.js", "chaos-runbook.md", "postmortem.md", "reflection.md"];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

function read(file) {
  try {
    return fs.readFileSync(path.join(PACK, file), "utf8");
  } catch {
    return "";
  }
}

// The text under a "## Heading" line, up to the next "## " heading. Returns "" if the heading is missing.
function section(text, heading) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith("## ") && l.slice(3).trim().toLowerCase().startsWith(heading.toLowerCase()));
  if (start === -1) return "";
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

const hasSections = (text, headings) => headings.filter((h) => section(text, h).trim() === "");

// The rows of a markdown table as lists of cells. The header row comes first; the | --- | row is skipped.
function tableRows(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && !/^\|[\s:|-]+\|$/.test(l))
    .map((l) => l.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
}

async function toxiproxy(method, apiPath, body) {
  const res = await fetch(`${TOXIPROXY}${apiPath}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Toxiproxy ${method} ${apiPath} answered ${res.status}`);
}

// Wait until the breaker is open (or half-open) or closed. Returns the seconds waited, or null on timeout.
async function waitForBreaker(want, maxSeconds) {
  const start = Date.now();
  while (Date.now() - start < maxSeconds * 1000) {
    const stats = await getJson(`${SHORTENER}/admin/stats`);
    const state = stats ? stats.breaker : "?";
    if (want === "open" ? state === "open" || state === "halfOpen" : state === "closed") {
      return (Date.now() - start) / 1000;
    }
    await sleep(250);
  }
  return null;
}

// Share of clicks that got a redirect (from links or from the cache) in the seconds of one phase.
function redirectedShare(seconds, phase) {
  const list = seconds.filter((s) => s.phase === phase);
  const total = list.reduce((sum, s) => sum + s.ok + s.fallback + s.failed, 0);
  const redirected = list.reduce((sum, s) => sum + s.ok + s.fallback, 0);
  return total === 0 ? 0 : Math.round((100 * redirected) / total);
}

function checkFiles() {
  console.log("The pack files");

  const missing = FILES.filter((f) => !fs.existsSync(path.join(PACK, f)));
  check("all four pack files exist", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : "");

  // Every setting needs a comment right above it that explains the number.
  const configLines = read("circuit-breaker-config.js").split("\n");
  const settings = configLines
    .map((line, i) => ({ line, i }))
    .filter(({ line }) => /^\s+\w+:\s*\S/.test(line));
  const unexplained = settings.filter(({ i }) => !(configLines[i - 1] || "").trim().startsWith("//"));
  check("every breaker setting has a comment explaining it",
    settings.length >= 5 && unexplained.length === 0,
    unexplained.length ? `no comment above: ${unexplained.map(({ line }) => line.trim().split(":")[0]).join(", ")}` : "");

  const runbook = read("chaos-runbook.md");
  const runbookMissing = hasSections(runbook, ["Before You Start", "Abort Conditions", "Steps", "How to Undo"]);
  check("the runbook has Before You Start, Abort Conditions, Steps and How to Undo", runbookMissing.length === 0,
    runbookMissing.length ? `missing or empty: ${runbookMissing.join(", ")}` : "");

  const postmortem = read("postmortem.md");
  const pmMissing = hasSections(postmortem, ["Summary", "Impact", "Timeline", "Root Cause", "Action Items"]);
  check("the postmortem has Summary, Impact, Timeline, Root Cause and Action Items", pmMissing.length === 0,
    pmMissing.length ? `missing or empty: ${pmMissing.join(", ")}` : "");

  const times = section(postmortem, "Timeline").match(/\b\d{1,2}:\d{2}\b/g) || [];
  check("the postmortem timeline has at least 3 timestamps", times.length >= 3, `found ${times.length}`);

  const rows = tableRows(section(postmortem, "Action Items"));
  const header = (rows[0] || []).map((cell) => cell.toLowerCase());
  const ownerColumn = header.indexOf("owner");
  const actionColumn = header.indexOf("action");
  const owned = rows.slice(1).filter((r) => ownerColumn >= 0 && r[ownerColumn] && r[actionColumn]);
  check("the postmortem has at least 3 action items with an owner", owned.length >= 3, `found ${owned.length}`);

  check("the postmortem refers to the dashboard", /grafana|dashboard/i.test(postmortem));

  const reflection = read("reflection.md");
  const answerLines = (q) => section(reflection, q).split("\n").filter((l) => l.trim() && !l.includes("TODO"));
  const answered = ["1.", "2."].filter((q) => answerLines(q).length > 0);
  check("the reflection answers both questions", answered.length === 2, `answered ${answered.length} of 2`);

  const unfinished = FILES.filter((f) => f.endsWith(".md") && /TODO|YYYY-MM-DD|<[a-z0-9][^>\n]*>/i.test(read(f)));
  check("no unfinished placeholders (TODO, YYYY-MM-DD, <...>) left", unfinished.length === 0,
    unfinished.length ? `still in: ${unfinished.join(", ")}` : "");
}

async function checkLive() {
  const stats = await getJson(`${SHORTENER}/admin/stats`);
  const config = require(path.join(PACK, "circuit-breaker-config.js"));
  check("the shortener runs with the pack's breaker config",
    stats && JSON.stringify(stats.breakerConfig) === JSON.stringify(config),
    stats ? "" : "could not reach the shortener");

  await toxiproxy("POST", "/reset"); // start clean
  const seconds = [];
  let phase = "warm-up";
  const load = startLoad({ onSecond: (r) => seconds.push({ ...r, phase }) });
  await sleep(5000); // normal traffic first, so popular links are in the cache

  console.log("\nLive drill 1: links goes down for 15 s");
  const downAt = Date.now();
  await toxiproxy("POST", "/proxies/links", { enabled: false });
  phase = "links-down";
  const openedAfter = await waitForBreaker("open", 15);
  await sleep(Math.max(0, 15000 - (Date.now() - downAt)));
  await toxiproxy("POST", "/reset");
  phase = "links-back";
  const closedAfter = await waitForBreaker("closed", 35);
  const linksDownShare = redirectedShare(seconds, "links-down");

  check("the breaker opens within 10 s of links going down", openedAfter !== null && openedAfter <= 10,
    openedAfter === null ? "never opened" : `opened after ${openedAfter.toFixed(1)} s`);
  check("at least 70% of clicks still redirect while links is down", linksDownShare >= 70, `${linksDownShare}% redirected`);
  check("the breaker closes within 30 s of links coming back", closedAfter !== null && closedAfter <= 30,
    closedAfter === null ? "still open after 35 s" : `closed after ${closedAfter.toFixed(1)} s`);

  phase = "settle";
  await sleep(3000); // a few normal seconds, so drill 1's last failures aren't counted in drill 2

  console.log("\nLive drill 2: analytics goes down for 10 s");
  await toxiproxy("POST", "/proxies/analytics", { enabled: false });
  phase = "analytics-down";
  await sleep(10000);
  await toxiproxy("POST", "/reset");
  phase = "done";
  load.stop();
  const analyticsDownShare = redirectedShare(seconds, "analytics-down");
  check("analytics going down doesn't affect redirects (99%+ redirected)", analyticsDownShare >= 99,
    `${analyticsDownShare}% redirected`);
}

async function main() {
  console.log("Resilience pack check (takes about 1 minute)\n");
  process.on("SIGINT", async () => {
    await toxiproxy("POST", "/reset").catch(() => {});
    console.log("\nstopped early; faults removed");
    process.exit(1);
  });

  checkFiles();
  console.log("");
  await checkLive();

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch(async (err) => {
  console.error(`check-pack: ${err.message}`);
  await toxiproxy("POST", "/reset").catch(() => {});
  process.exit(1);
});
