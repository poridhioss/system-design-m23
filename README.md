# system-design-m23 — Lab 4 complete

Finished code for **Module 23, Lab 4: Integration: Resilience Pack**, the module's graduation lab,
with an example finished `resilience-pack/` that passes every check.

```bash
git clone -b lab-04-complete --single-branch https://github.com/poridhioss/system-design-m23.git
```

## What's inside

```text
├── .env                            # PROTECTION, FALLBACK, CLICKS, LINKS_FILE
├── docker-compose.yml              # shortener (8234), Toxiproxy (8474), Prometheus (9234), Grafana (3234), links, analytics
├── observability/                  # Prometheus config, Grafana data source and dashboard
├── src/
│   ├── shortener.js                # loads resilience-pack/circuit-breaker-config.js
│   ├── breaker.js                  # opossum, configured from the pack
│   └── links.js, analytics.js, metrics.js
├── scripts/
│   ├── load.js, drill.js           # traffic and chaos drills (Lab 2)
│   ├── note.sh, incident.sh        # incident tools (Lab 3)
│   └── check-pack.js               # checks the pack and runs two live drills
└── resilience-pack/
    ├── circuit-breaker-config.js   # every setting with the reason for its value
    ├── chaos-runbook.md            # preconditions, abort conditions, steps, undo, results
    ├── postmortem.md               # the Lab 3 incident, blameless, with owned action items
    └── reflection.md
```

## Run it

```bash
docker compose up -d --build
docker compose exec shortener node scripts/check-pack.js
```
