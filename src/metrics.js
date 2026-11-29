// src/metrics.js: the numbers the shortener reports to Prometheus
const client = require("prom-client");

const registry = new client.Registry();

// How many redirects, by result: ok, fallback (from the cache), failed, not_found.
const redirects = new client.Counter({
  name: "redirects_total",
  help: "Redirect requests, by result",
  labelNames: ["result"],
  registers: [registry],
});

// How long each redirect took, sorted into time buckets (5 ms, 10 ms, 25 ms, ...).
const redirectSeconds = new client.Histogram({
  name: "redirect_duration_seconds",
  help: "How long a redirect took",
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

// 1 while the circuit breaker to links is open (or half-open), 0 while it is closed.
const breakerOpen = new client.Gauge({
  name: "breaker_open",
  help: "1 if the circuit breaker to links is open or half-open, 0 if closed",
  registers: [registry],
});

// Start every result at 0, so graphs show a flat line instead of nothing.
for (const result of ["ok", "fallback", "failed", "not_found"]) redirects.inc({ result }, 0);

module.exports = { registry, redirects, redirectSeconds, breakerOpen };
