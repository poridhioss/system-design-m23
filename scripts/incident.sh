#!/usr/bin/env bash
# scripts/incident.sh: your teammate deploys a new version of links.
# Lab 3 asks you NOT to read this file until the incident is over.
cd "$(dirname "$0")/.."

# The teammate deploys at some point in the next 30-90 seconds.
sleep $((30 + RANDOM % 61))

echo "$(date -u +%H:%M:%S) UTC  deploy started: links v2 (new: every link is checked against a blocklist)"

cat > src/links-v2.js << 'EOF'
// src/links-v2.js: links v2. New in v2: every lookup checks the long URL against a blocklist.
const express = require("express");
const { randomBytes } = require("crypto");

const app = express();
app.use(express.json());

// The links, kept in memory: code -> long URL. Seeded with 100 links, c001 ... c100.
const links = new Map();
for (let i = 1; i <= 100; i++) {
  links.set(`c${String(i).padStart(3, "0")}`, `https://example.com/articles/${i}`);
}

// The fault switch. Change it while the service runs, with POST /admin/fault.
let fault = { delayMs: 0, failRate: 0 };
let calls = 0; // how many link requests have arrived since the start

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// NEW in v2: sites we refuse to redirect to.
const BLOCKLIST = new Set(["malware.example", "phishing.example"]);

// NEW in v2: look the site up in the blocklist table.
// The table has no index, so the database reads every row, every time (about 600 ms).
// Tested by hand before the deploy: one click, felt fine.
async function isBlocked(url) {
  await sleep(600); // the slow database query
  return BLOCKLIST.has(new URL(url).hostname);
}

// Admin routes: not affected by the fault, so you can always reach them.
app.post("/admin/fault", (req, res) => {
  const { delayMs = 0, failRate = 0 } = req.body || {};
  fault = { delayMs: Number(delayMs), failRate: Number(failRate) };
  console.log(`[links] fault set: delay ${fault.delayMs} ms, fail rate ${fault.failRate}`);
  res.json(fault);
});

app.get("/admin/stats", (req, res) => res.json({ calls, fault }));

// Every /links request goes through the fault first: wait, and maybe fail.
app.use("/links", async (req, res, next) => {
  calls++;
  if (fault.delayMs > 0) await sleep(fault.delayMs);
  if (Math.random() < fault.failRate) {
    return res.status(500).json({ error: "links is failing (injected)" });
  }
  next();
});

// Where does this code go? (v2: only if the site is not blocked)
app.get("/links/:code", async (req, res) => {
  const url = links.get(req.params.code);
  if (!url) return res.status(404).json({ error: "link not found" });
  if (await isBlocked(url)) return res.status(451).json({ error: "this link is blocked" });
  res.json({ code: req.params.code, url });
});

// Save a new link under a fresh random code.
app.post("/links", (req, res) => {
  const { url } = req.body || {};
  let code;
  do {
    code = randomBytes(4).toString("base64url").slice(0, 6); // e.g. "aB3x9Q"
  } while (links.has(code));
  links.set(code, url);
  res.status(201).json({ code, url });
});

app.listen(3000, () => console.log(`[links] v2 listening on port 3000 with ${links.size} links (new: blocklist check)`));
EOF

# Switch links to the new version and restart it.
sed -i 's/^LINKS_FILE=.*/LINKS_FILE=links-v2.js/' .env
docker compose up -d links > /dev/null 2>&1

echo "$(date -u +%H:%M:%S) UTC  deploy finished: links v2 is live"
