# system-design-m23 — Lab 3 complete

Finished code for **Module 23, Lab 3: Postmortem Write-Up**, as it stands at the end of the lab
(after the rollback: `links` runs v1 again).

Later labs start from this branch:

```bash
git clone -b lab-03-complete --single-branch https://github.com/poridhioss/system-design-m23.git
```

## What's inside

```text
├── .env                        # shortener settings + LINKS_FILE (which version of links runs)
├── docker-compose.yml          # shortener (8233), Toxiproxy (8474), Prometheus (9233), Grafana (3233), links, analytics
├── observability/
│   ├── prometheus.yml          # scrape shortener:3000/metrics every 5 s
│   └── grafana/                # data source, dashboard provider, ready-made dashboard
├── src/
│   ├── metrics.js              # redirects_total, redirect_duration_seconds, breaker_open
│   ├── shortener.js            # measures every redirect, serves /metrics
│   └── links.js, analytics.js, breaker.js
├── scripts/
│   ├── load.js, drill.js       # from Lab 2
│   ├── note.sh                 # adds a UTC-stamped line to incident-log.md
│   └── incident.sh             # the teammate's deploy of links v2 (the incident)
├── incident-log.md             # incident log template
└── postmortem.md               # postmortem template
```

## Run it

```bash
docker compose up -d --build
docker compose exec -d shortener node scripts/load.js     # background traffic
# Grafana: http://<vm-ip>:3233 (no login)
./scripts/incident.sh > deploy.log 2>&1 &                 # start the incident
```
