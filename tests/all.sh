#!/bin/bash
# Every suite, side by side: each has its own server, browser and temp folder. Prints failures and totals; full logs in tests/out/.
cd "$(dirname "$0")/.." && mkdir -p tests/out; pids=(); rc=0
run() { local n=$1; shift; node "$@" > "tests/out/$n.log" 2>&1 & pids+=($!); }
run core tests/core.mjs; run receiver tests/receiver.mjs; run shell tests/shell.mjs; run webkit tests/e2e.mjs webkit; run msedge tests/e2e.mjs msedge
run twoway-webkit tests/twoway.mjs webkit; run twoway-msedge tests/twoway.mjs msedge
for p in "${pids[@]}"; do wait "$p" || rc=1; done
for n in core receiver shell webkit msedge twoway-webkit twoway-msedge; do grep -A6 "✗" "tests/out/$n.log"; tail -1 "tests/out/$n.log"; done; exit $rc
