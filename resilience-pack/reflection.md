# Reflection

## 1. What was the single highest-leverage mitigation from the chaos drills?

Not waiting for analytics (`CLICKS=background`). One small change took an "optional" service out of the critical path: in the drill, 2 seconds of analytics latency went from slowing every redirect to slowing none. The circuit breaker is a close second, because it turns slow failures into fast ones and gives `links` room to recover.

## 2. Which action item from the postmortem would prevent a recurrence most reliably?

The automated speed test for `links` lookups (action item 1). It changes the system instead of relying on people being careful: any future change that makes lookups slow fails the test before it is deployed, whoever writes it.
