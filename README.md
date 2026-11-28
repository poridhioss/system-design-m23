# system-design-m23 — Lab 2 complete

Finished code for **Module 23, Lab 2: Chaos Drill**, as it stands at the end of the lab
(with both fixes applied: `CLICKS=background` and `LINKS_TIMEOUT_MS=100`).

Later labs start from this branch:

```bash
git clone -b lab-02-complete --single-branch https://github.com/poridhioss/system-design-m23.git
```

## What's inside

```text
├── Dockerfile               # one image, used by links, analytics and shortener
├── .env                     # the shortener's settings
├── docker-compose.yml       # shortener (port 8232) + Toxiproxy (API on port 8474) + links + analytics
├── toxiproxy/
│   └── toxiproxy.json       # proxies: links (:8666) and analytics (:8667)
├── src/
│   ├── links.js             # where each short code goes
│   ├── analytics.js         # counts clicks
│   ├── breaker.js           # opossum circuit breaker that logs its state changes
│   └── shortener.js         # PROTECTION, FALLBACK, CLICKS=wait|background, LINKS_TIMEOUT_MS
├── scripts/
│   ├── load.js              # 30 clicks per second; startLoad() is reused by drill.js
│   └── drill.js             # analytics-slow | links-down | links-slow
└── blast-radius-report.md   # the report template
```

## Run it

```bash
docker compose up -d --build
docker compose exec shortener node scripts/drill.js analytics-slow
docker compose exec shortener node scripts/drill.js links-down
docker compose exec shortener node scripts/drill.js links-slow
```
