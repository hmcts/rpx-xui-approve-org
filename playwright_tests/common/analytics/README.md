# CI analytics evidence

Additive, fail-open helpers that publish the evidence the CI failure analytics harness reads. Nothing here changes test
behaviour or results; every helper swallows its own errors.

| File | What it does |
| --- | --- |
| `phase.ts` | `setPhase(testInfo, 'auth' \| 'setup' \| 'test' \| 'teardown' \| 'runner')` keeps exactly one `phase` annotation per result. Wired into the authenticated request fixture (`auth`) and the registered organisation fixture (`setup`). |
| `serviceFailure.ts` | Attaches a `service-failure` JSON record (`service`, `method`, `url_path`, `status`, `duration_ms`): path only, long numeric or UUID segments masked, at most 5 per test. `listenForBrowserServiceFailures` is wired as the auto fixture `analyticsServiceFailures` in `page-objects/page.fixtures.ts` and `helpers/fixtures.ts`. `recordServiceFailure` is used by session capture, which runs outside a test, and logs one `[service-failure]` line. |
| `testLedger.cjs` and `../reporters/test-ledger.reporter.cjs` | One NDJSON line per test attempt, passes and skips included, in `ci-evidence/test-ledger.ndjson` beside `playwright.json`. Registered for every lane through `buildPlaywrightReporters` in `playwright-reporting.ts`. Capped at 8 MB (`PW_TEST_LEDGER_MAX_BYTES`); disable with `PW_TEST_LEDGER=false`. |
| `buildSummary.cjs` and `scripts/write-build-summary.cjs` | Writes `build-summary.json` (job, build number, commit, lane, stages, expected suites with `evidence_present`). Called from `Jenkinsfile_CNP` and `Jenkinsfile_nightly` and archived. Always exits 0. |

Unit tests: `playwright_tests/api/analytics-*.unit.api.test.ts` (`yarn test:playwright:unit`).
