// resilience-pack/circuit-breaker-config.js: how the shortener protects itself from a slow or broken links service.
// The shortener loads this file at startup, so these are the settings that actually run.
module.exports = {
  // Give up on a links call after 100 ms. A healthy redirect takes 10-20 ms, so 100 ms leaves room for
  // normal hiccups. At 500 ms, Lab 2's 400 ms gray failure slipped under the timeout and nothing noticed.
  timeoutMs: 100,

  // Judge links only after at least 10 calls in the window, so one or two unlucky calls can't open the breaker.
  volumeThreshold: 10,

  // Open when more than half of the recent calls failed. Lower would open on small blips;
  // higher would keep sending traffic to a service that is clearly sick.
  errorThresholdPercentage: 50,

  // "Recent calls" means the last 10 seconds. With 30 clicks per second, the drills showed the breaker
  // opening about 5 seconds after links broke: fast enough, without reacting to a single bad second.
  rollingCountTimeoutMs: 10000,

  // Once open, wait 10 seconds before one test call (half-open). The drills recovered within 10 s of the fault
  // ending; a shorter wait would test a sick links service more often while it is trying to recover.
  resetTimeoutMs: 10000,
};
