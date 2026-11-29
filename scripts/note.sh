#!/usr/bin/env bash
# scripts/note.sh: add a line to the incident log, stamped with the current UTC time.
# Usage: ./scripts/note.sh "what you saw or did"
cd "$(dirname "$0")/.."
echo "| $(date -u +%H:%M:%S) | $* |" >> incident-log.md
tail -1 incident-log.md
