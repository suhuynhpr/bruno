# Perf Test — Gap Analysis & Roadmap

Compares Bruno's perf-test feature against the current generation of load-testing tools
(k6 2.x standalone, Grafana Cloud k6, JMeter 5.6, Gatling 3.15, Locust 2.44, Artillery 2.0)
and lists what is missing, ordered by value per unit of work.

Baseline for this document: local k6 **v2.2.0**, feature state as of the flow-editor +
run-log work.

## What already holds up

These are not gaps — they are at or above what the comparable tools give you:

| Capability | Notes |
|---|---|
| Load models | `ramping-vus` **and** `ramping-arrival-rate`. Artillery and Locust make arrival-rate awkward; having both is the right call. |
| Custom stage shapes | `stageMode: custom` expresses spike/step profiles. JMeter needs a plugin for this. |
| Multi-flow weighting | Largest-remainder VU split with a guaranteed floor of 1 VU per weighted flow. Gatling/k6 make you hand-write this. |
| Correlation | Extract vars from body path / header / status / regex, validated at build time. This is the feature most GUI tools do worst. |
| Data-driven load | CSV/JSON row pool through `SharedArray`, sequential/random per-VU binding. |
| Failure attribution | Failures folded by `status`/`error` with human-readable reasons — better than k6's own stderr summary. |
| Unbounded accumulators | `durationStats` + failure accumulators mean reported numbers describe the whole run, not the tail of a capped buffer. |
| CI entry point | `bru perf` with threshold-driven exit code and `--reporter-json`. |

## Shipped

These have landed. The numbered sections further down still describe each as it stood before the
fix — kept deliberately, because every one documents a way the tool could report a confidently wrong
number, and that is worth not reintroducing.

| Was | Now |
|---|---|
| Endpoints grouped by k6's URL-derived `name` tag | Each request is tagged `name: <step name>` — one group per step, whatever the URL carries |
| `dropped_iterations` discarded by both stream filters | Collected, summed into the summary, and surfaced as a warning that the run under-delivered |
| No throughput anywhere | Requests/second on the run strip, per flow, in the summary table, and in `bru perf` |
| Bucket histogram computed but never drawn | `LatencyHistogram` renders the distribution, trimmed to the occupied range |
| Only total latency collected, so "slow" was unexplained | The six phase metrics are collected and shown as a share of the average request, with the connection cost named |
| One global p95 for every endpoint | A step can carry its own p95 and error-rate limit, scoped to its `name` tag, with a per-endpoint results table naming whichever breached |
| Credentials frozen into the script at generation time | A setup phase runs requests once before the load and hands their captured values to every flow, so a token is obtained by the run rather than saved |
| One hardcoded check per step, and the `checks` metric uncollected | A step declares assertions on status, a body path, or its own duration; each is emitted as an endpoint-tagged k6 check, collected, reported per assertion, and enforced against the run's error budget |
| The built-in check passed when no response arrived at all | It now requires a response: k6 reports a failed transport as `status: 0`, which `status < 500` accepted |
| Nothing to hand to someone without Bruno open | A run can export k6's own dashboard as one self-contained HTML file — a switch in either panel, and `bru perf --reporter-html` for CI |
| History recorded how hard a run pushed but not what it tested | Each run keeps its environment, the hosts it reached, and the commit it ran at — and the history table refuses to show a delta between two runs that measured different systems |
| Every run compared only against the one before it | A run can be pinned as the baseline every later run is measured against, stored whole so it outlives the capped history; `bru perf --baseline` gates a pipeline on it |
| Results readable only as Bruno's own JSON | `bru perf --reporter-junit` emits JUnit XML: every limit, endpoint limit, assertion and baseline check as a named test case, with the run's environment and commit as suite properties |

Verified against k6 v2.2.0 rather than by reasoning: a saturating arrival-rate run reported
`droppedIterations: 13` alongside 38.4 req/s, an 11-bin histogram summing exactly to the request
count, and failures grouped as `106 GET Delayed endpoint` / `106 GET Bad gateway` instead of one
row per URL variant.

Three incidental fixes came with them. `METRICS_OF_INTEREST` had been duplicated in the electron and
CLI stream parsers, so a metric added to one was silently absent from the other — it now lives in
`@usebruno/perf`. The failure record's `url` field, which had always held k6's `name` tag, was renamed
to `endpoint` once that tag stopped being a URL. And `readPerfFlowFile` never returned the `setup` key
it was destructured for, so `bru perf` ran a test's flows without its setup phase and resolved any
`{{token}}` naming a setup capture from the environment instead — usually to nothing, sending
unauthenticated requests where the app sent authenticated ones.

## P0 — verified defects

### 1. Endpoint grouping fragments by URL

`failures.js` groups endpoints on `point.tags.name`. Neither script builder sets that tag, so
k6 falls back to defaulting `name` to the **full request URL**. Verified against k6 v2.2.0:

```
name = https://httpbin.org/status/502?id=75223 | status = 502
name = https://httpbin.org/status/502?id=5896  | status = 502
name = https://httpbin.org/status/502?id=28434 | status = 502
```

Any step with a path/query id — or any data-file column in the URL — produces one distinct
"endpoint" per iteration. `MAX_ENDPOINTS_PER_REASON = 5` then shows five arbitrary URL variants
with `count: 1` each, instead of `GET /status → 300 failures`.

Fix: emit an explicit `tags: { name: <step name> }` in `buildHttpStepLines` and
`buildK6Script`. This is also the precondition for per-endpoint thresholds (#7).

### 2. `dropped_iterations` is never collected

`METRICS_OF_INTEREST` is `http_req_duration`, `http_req_failed`, `http_reqs`, `vus`.

Under `arrival-rate`, `load-profile.js` pre-allocates `peakRate × 1` VUs with
`MAX_VUS_HEADROOM = 4`. If the target gets more than 4× slower than the 1-req/s-per-VU
assumption, k6 cannot allocate a VU for a scheduled iteration and **drops** it. Nothing in the
UI reports that, so a capacity run says "we sustained 50 rps" when it delivered 30 — the exact
failure mode that invalidates a capacity conclusion.

Fix: add `dropped_iterations` to `METRICS_OF_INTEREST` and surface it as a warning on the
verdict whenever it is non-zero. Cheap, and it protects every arrival-rate number the tool
reports.

### 3. No throughput anywhere

The flows panel shows four tiles: Requests, p95, Error rate, Peak concurrency. **Requests per
second is absent**, and it is the primary output of a capacity test — every tool in the
comparison leads with it. Derivable from the already-collected `http_reqs`, or from
`requestCount / durationSeconds`.

### 4. No latency phase breakdown

Only `http_req_duration` is collected, so "p95 = 3200 ms" cannot be decomposed. k6 already
emits the split for free:

| Metric | Answers |
|---|---|
| `http_req_blocked` | waiting for a free TCP connection slot — points at the load generator or pool limits, not the server |
| `http_req_connecting` | TCP setup |
| `http_req_tls_handshaking` | TLS negotiation |
| `http_req_waiting` | TTFB — the server's actual think time |

This is the direct answer to "35 ms in DevTools but 3200 ms in the test": if most of the 3200 ms
sits in `blocked`, the server was never the bottleneck. Currently unknowable from the UI.

## P1 — structural gaps vs the field

### 5. No `setup()` — credentials are frozen at build time

The token is interpolated into the script when it is generated. A 30-second run is fine; a
soak run outlives the token and degrades into a wall of 401s that reads as a target failure.
Every tool in the comparison has a login/setup phase; k6's `setup()` runs once and its return
value is handed to every VU.

Secondary benefit: removes the need to keep a live JWT in an environment file.

### 6. Checks are hardcoded and never reported

Both builders emit exactly one check — `status is not 5xx` — so a run that returns 401 on
every call passes every check (the failure is caught only incidentally by `http_req_failed`,
which treats non-2xx/3xx as failed). There is no per-step assertion for expected status, a JSON
body field, or a per-step latency bound.

k6's `checks` metric is also not in `METRICS_OF_INTEREST`, so even the one check that exists
never reaches the UI.

### 7. Thresholds are global and there are only two

`p95Ms` + `maxErrorRate` for the entire run. Real SLOs are per-endpoint — search at 200 ms and
checkout at 800 ms are different promises, and a single global p95 lets a fast endpoint mask a
slow one. k6 supports tag-scoped thresholds directly:

```js
thresholds: {
  'http_req_duration{name:checkout}': ['p(95)<800'],
  'http_req_duration{name:search}':   ['p(95)<200']
}
```

Unlocked by #1. Also missing: p99 threshold, throughput threshold, per-flow threshold.

### 8. Think time is a constant

`sleep(config.sleepSeconds)` — identical for every VU, so VUs re-synchronise after each step
and arrive in artificial bursts. Randomised think time (uniform or normal around a mean) is the
default in JMeter/Gatling/Locust. Small change, materially more realistic load shape.

### 9. No `abortOnFail`

A run failing 100% of requests still burns the whole configured duration. k6 thresholds accept
`abortOnFail: true`.

## P2 — reporting and workflow

### 10. The latency distribution is computed but never drawn

`durationStats` already maintains bucketed counts. Nothing renders them. Average + p95 hides
bimodality — and the cold-vs-warm auth-cache behaviour already observed on this gateway is
textbook bimodal, showing as two distinct peaks that no percentile reveals. Gatling and JMeter
both lead their reports with this chart. This is close to free: the data is in the store.

### 11. k6's own HTML report is one flag away

Verified working on v2.2.0:

```bash
k6 run --out 'web-dashboard=export=report.html' script.js
```

Produces a self-contained shareable HTML report. (Caveat: k6 skips generation for very short
runs — `report generation was skipped (not enough data)`.) A "Save report" button is a small
amount of wiring for a deliverable that currently has no equivalent.

The caveat turned out to be avoidable, and two other parameters turned out to be load-bearing — see
the carried-forward finding below.

### 12. No JUnit XML

`--reporter-json` is Bruno-specific. CI systems ingest JUnit natively, and JMeter, Gatling, and
newman all emit it.

Emitting it turned out to expose a defect in the built-in check — see the carried-forward finding below.

### 13. Run history is not actually comparable

`buildRunRecord` stores the load-shaping config but not *what was tested* — no environment name,
no base URL, no git commit. Two runs against different environments look directly comparable in
the history table. Cheap to add and it makes every comparison trustworthy.

Recording the fields turned out to be the smaller half of this — see the carried-forward finding below.

### 14. No pinned baseline

`compareToPrevious` only diffs against the immediately preceding run, so a slow drift across ten
runs never registers. Regression gating needs a pinned baseline to compare against.

Two things about this turned out to matter more than the pinning itself — see the carried-forward
finding below.

### 15. Load-generator saturation is invisible

Everything runs in one local k6 process. If that process saturates the host CPU, the measured
latency is the tool's queueing, not the target's. `bruno-electron/src/app/system-monitor.js`
already exists — showing host CPU alongside the run would prevent a whole class of wrong
conclusion. Cheaper and more honest than pursuing distributed execution.

### 16. Protocol coverage

HTTP + WebSocket. No gRPC (`k6/net/grpc`), no SSE, no real-browser journeys (`k6/browser`).
Low priority while the targets under test are JSON over HTTP.

### 17. Ramp-up is inside the SLO window

p95 covers the whole run including ramp-up, which drags the number. Practitioners threshold on
the steady-state window only.

## Suggested order

| # | Item | Why next | Rough size | Status |
|---|---|---|---|---|
| 1 | `tags.name` per step | Fixed a live defect and unlocks #7 | S | shipped |
| 3 | Throughput | The missing headline number | S | shipped |
| 2 | `dropped_iterations` warning | Protects every arrival-rate result | S | shipped |
| 10 | Distribution chart | Data already existed in the store | S | shipped |
| 4 | Latency phase breakdown | Directly answers the recurring "why is this slow" question | M | shipped |
| 7 | Per-endpoint thresholds | Turns the tool from measurement into SLO enforcement | M | shipped |
| 5 | `setup()` login phase | Unblocks soak runs; removes stored JWTs | M | shipped |
| 6 | Per-step assertions | Table stakes everywhere else | M | shipped |
| 11 | HTML report export | One k6 flag | S | shipped |
| 13 | Env/commit in run history | Makes history trustworthy | S | shipped |
| 14 | Pinned baseline | Turns history into regression gating | M | shipped |
| 12 | JUnit XML | CI ingests it without configuration | S | shipped |

Every reporting gap is now closed. What remains is #8 and #9 — load-shape and runtime refinements rather
than gaps in what the tool can report — and #15–#17, which are larger and lower-value than the rest. #9
(`abortOnFail`) is the most useful of them: a run failing every request still burns its whole configured
duration.

Eight findings from the shipped work are worth carrying forward.

**A threshold cannot see connection time.** `http_req_duration` — the metric every threshold is
written against, per-endpoint ones included — excludes `http_req_blocked`. Measured on a 25-VU https
run: p95 reported 250 ms while the average request actually cost 546 ms, 56% of it (TLS 203 ms, TCP
100 ms) outside anything a threshold could evaluate. Offering limits on the phases as well as on
total duration would close that gap.

**A stale limit passes silently.** Verified against k6 v2.2.0: a threshold naming an endpoint the run
never hits reports `p(95)=0s` and passes. The generated script only emits limits for steps that
currently exist, so this cannot happen through the panel — but it rules out ever accepting
hand-written threshold selectors without checking them against the flow's steps first.

**A check's tags come from `check()`, not from the request.** k6 does not carry a request's `tags` onto
a check evaluated against its response — `check()` takes its own third argument. Verified against k6
v2.2.0: without it, every assertion's point arrives with a `check` tag and no endpoint at all, so the
results cannot be grouped by the endpoint the assertion was written against, and a tag-scoped
`checks{name:X}` threshold matches nothing and passes. The endpoint tag is therefore passed twice per
step, which is why it is produced once and reused.

Two consequences of that shape are worth stating. A predicate that throws inside `check()` is caught
by k6 and recorded as a failed check rather than aborting the iteration, and `res.json(selector)` on a
body that isn't JSON returns undefined instead of throwing — so a body assertion against an HTML error
page fails cleanly, and generated predicates need no guard. And a `checks` threshold is only emitted
for endpoints that declare an assertion: every step emits the built-in 5xx check, so thresholding
`checks` unconditionally would change the verdict of every test that already exists.

**Three of the HTML report's parameters decide whether it works at all.** The `--out web-dashboard=…`
form above is the documented one and it is not sufficient. Measured against k6 v2.2.0:

- *The "too short" caveat is a consequence of the default 10s aggregation period, not a floor on run
  length.* At the default, an 8-second run and even a 12-second one produce nothing. At `period=1s` the
  same 12-second run exports a report, and so does a 2-second one — which is what makes the switch
  usable on the short runs people actually iterate with.
- *The dashboard also binds an HTTP server on a fixed 127.0.0.1:5665.* Bruno runs one test per open
  tab, so left at its default the second concurrent run cannot start. `port=-1` disables the server and
  the report is still written.
- *The `export` path is parsed as a URL query value.* An unencoded `&` in the path terminates it and the
  report goes somewhere else or nowhere; k6 percent-decodes what is encoded, so the path must be
  encoded.

A fourth is k6's own silence: given a path whose directory does not exist it writes nothing and reports
no error, so `--reporter-html reports/run.html` in a fresh CI workspace produced no artifact and no
complaint. The directory is created before the run, and both hosts check the file exists before
claiming one — otherwise the panel offers a save button that cannot produce a file.

**Recording provenance is worth less than acting on it.** The gap above is written as three missing
fields, and storing them is a few lines. But a history table that *shows* the environment still shows a
"▲42%" beside it, and that arrow is the thing a reader acts on — it describes the difference between two
systems while reading as a regression in one. So the comparability check sits inside
`compareToPrevious` rather than at the call site: there is no way to obtain a delta spanning two
environments, and a run whose predecessor measured something else is marked as incomparable instead of
being silently shown as unchanged. Two details that make the check trustworthy:

- *The commit deliberately does not count towards comparability*, because comparing runs across commits
  is the entire point of keeping history. The environment and the hosts do.
- *The environment's name is not proof of what was tested.* Two collections can both call an environment
  "default", a request can carry a hardcoded URL no environment touches, and a run with none selected has
  no name at all — so the hosts actually reached are recorded alongside it, derived from the leading
  static part of each step's URL and reported as unknown rather than guessed when a URL begins with a
  runtime value.

Records written before any of this compare exactly as they did, or the table would lose every delta it
has on upgrade.

**A baseline has to outlive the history, and error rate cannot be gated as a ratio.** Two findings from
building the pin, both of which would have made it quietly useless:

- *A baseline referenced by id expires.* History is capped at 25 runs, so the run a baseline named would
  eventually be dropped — and the drift a baseline exists to catch is exactly what takes many runs to
  appear. The pinned record is therefore stored whole rather than as a reference into the list.
- *Gating error rate on a relative change is structurally wrong.* A healthy baseline records zero errors,
  and there is no ratio between zero and anything, so a run going from 0% to 5% errors compares as
  incomparable and passes the gate — the silent-green-gate failure mode again. The gate is on p95, where
  a relative tolerance is the right shape; error rate is reported as a change in percentage points and
  left to `maxErrorRate`, which k6 enforces absolutely on the run itself.

The comparability check from #13 does the rest of the work: a baseline recorded against another
environment is refused outright rather than skipped, because a skipped check reads in a pipeline log as a
gate that passed.

**A green test case is a stronger claim than a green log line.** Two things only became visible once the
results had to be expressed as named pass/fail cases:

- *The built-in check passed when no response arrived at all.* k6 reports a request that never got one —
  DNS failure, TLS error, connection refused, a malformed URL — as `status: 0`, and the check's
  `r.status < 500` accepted it. In a log that was a wrong line among many; as JUnit it was a green test
  named "status is not 5xx" for a run where every single request failed, while `http_req_failed` was
  simultaneously reporting 100%. The predicate now requires a response to have arrived, and the two
  agree.
- *An endpoint with no declared limit must contribute no test case.* A passing case for it would tell a
  dashboard something was verified when nothing was — the same reason the panel lists such an endpoint as
  "none set" rather than as passing.

The JUnit document is one suite with the group on each case's `@classname`, which is how JUnit consumers
group cases — a suite per group would repeat the run's properties four times and split one run across
four dashboard rows.

**Setup requests are measured unless excluded.** k6 emits the same http_req_* metrics for a request
issued from `setup()` as for one under load, tagging it `group: "::setup"` and giving it no `scenario`
tag. Both hosts now drop those points: unfiltered, a 2 s login landed in the run's percentiles and
appeared as an endpoint whose p95 was its single unloaded sample. The same applies to any future
`teardown()`.
