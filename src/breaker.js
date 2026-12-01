// src/breaker.js: wraps a function in a circuit breaker and logs every state change
const CircuitBreaker = require("opossum");

// `config` comes from resilience-pack/circuit-breaker-config.js
function createBreaker(action, name, config) {
  const breaker = new CircuitBreaker(action, {
    timeout: false, // off here: the action already has its own timeout (config.timeoutMs)
    volumeThreshold: config.volumeThreshold,
    errorThresholdPercentage: config.errorThresholdPercentage,
    rollingCountTimeout: config.rollingCountTimeoutMs,
    resetTimeout: config.resetTimeoutMs,
  });
  const pause = config.resetTimeoutMs / 1000;

  breaker.on("open", () =>
    console.log(`[breaker] OPEN: calls to ${name} are failing, refusing calls for ${pause} s`));
  breaker.on("halfOpen", () =>
    console.log(`[breaker] HALF-OPEN: letting one test call through to ${name}`));
  breaker.on("close", () =>
    console.log(`[breaker] CLOSED: ${name} answered, calls go through again`));

  return breaker;
}

// "closed", "open" or "halfOpen", for the stats endpoint
function stateOf(breaker) {
  if (breaker.opened) return "open";
  if (breaker.halfOpen) return "halfOpen";
  return "closed";
}

module.exports = { createBreaker, stateOf };
