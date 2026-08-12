---
title: Fix Windows validation reliability
type: fix
date: 2026-08-12
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Fix Windows Validation Reliability

## Goal Capsule

Make the local Windows validation path reliable enough to diagnose and complete the builder-profile work without leaving generated files in the repository. Preserve fail-fast behavior, do not hide Bun crashes with retries or ignore rules, and treat Claude OAuth as an operational check rather than a credential mutation.

Authority order: this plan, the repository `AGENTS.md`, existing Windows CI conventions, then local implementation judgment. Stop if the fix would require credential-file edits, a new dependency, or unrelated changes outside this repository.

Execution profile: two code units followed by one diagnosis-and-remediation unit and one operational verification unit. The current branch remains the landing branch. Tail ownership includes review, focused and full validation, commits, and a normal push to its configured writable remote.

## Product Contract

### Summary

The Windows test path will keep generated SQLite data outside the worktree, report child-process failures precisely, and identify the smallest reproducible cause of the Bun crash. OAuth will be verified without exposing or rewriting tokens.

### Problem Frame

The builder-profile changes already have focused passing evidence, but the combined `bun run test:windows` run ended on shard 2 with a Bun 1.3.13 `Illegal instruction`. The runner currently reduces every abnormal child result to exit code 1, which loses the signal and spawn error needed to distinguish a test assertion from a runtime crash.

The same interrupted run left two SQLite databases under `browse/test/fixtures/`. The cookie import suite creates those databases inside the tracked tree and deletes them only in `afterAll`, so a process crash bypasses cleanup and dirties the repository.

OAuth refresh previously succeeded. The later Claude inference failure was a session-quota result, not evidence of an invalid token. A fresh status and bounded inference check must keep those states separate.

### Requirements

- **R1:** Generated cookie fixture databases must never be created inside the repository worktree.
- **R2:** Normal and interrupted cookie-test execution must not leave `test-cookies.db` or `test-cookies-linux.db` in `browse/test/fixtures/`.
- **R3:** The shard runner must distinguish a test exit, a POSIX signal, a Windows native-exception status, and a spawn error in its diagnostics.
- **R4:** A failed shard report must include the Bun executable/version context, shard identity, file manifest, and a copyable single-shard rerun command without secrets.
- **R5:** The implementation must identify whether the shard-2 crash is file-specific, group-specific, shell-specific, or a Bun runtime defect before selecting remediation.
- **R6:** The Windows test command must remain fail-fast and must not add a blind retry for native crashes.
- **R7:** Claude CLI resolution, OAuth status, and live inference/quota state must be verified and reported as separate outcomes.
- **R8:** The final worktree must contain no generated database residue or unrelated runtime-repository changes.

### Key Flows

1. A developer runs one focused test or `bun run test:windows` on Windows.
2. Cookie import tests create isolated databases under the operating system temporary directory.
3. The shard runner starts each selected Bun test process and reports its final process result.
4. On failure, the developer gets enough context to rerun the exact shard and narrow it to one file.
5. Claude authentication checks report login state separately from account quota or inference availability.

### Acceptance Examples

- **AE1 (R1, R2):** Running `browse/test/cookie-import-browser.test.ts` succeeds and leaves `git status --short` unchanged except for known source changes.
- **AE2 (R3, R4):** A synthetic nonzero child result is formatted as a test failure with shard and rerun context.
- **AE3 (R3, R4):** A synthetic signal or spawn error is formatted as an abnormal runtime failure and preserves the relevant diagnostic detail.
- **AE4 (R5, R6):** Shard 2 is tested file-by-file and as a group; the selected fix follows that evidence and does not use a generic retry.
- **AE5 (R7):** `claude auth status` and one bounded inference check produce separate authentication and quota/inference results without printing token material.

### Success Criteria

- The focused runner and cookie tests pass.
- The smallest reproduced shard-2 failure is fixed or conclusively classified as an external Bun runtime defect with an actionable runner diagnostic.
- `bun run test:windows` completes successfully on the supported local Windows path, or stops with exact external-runtime evidence that does not misclassify OAuth or product code.
- The repository is clean of generated SQLite fixtures after validation.

### Scope Boundaries

In scope: the Windows free-test runner, the cookie import test's temporary data lifecycle, focused builder-profile regression checks, Claude CLI resolution, and OAuth/inference verification.

Out of scope: editing credential files, automating interactive OAuth consent, changing unrelated personal runtime repositories, masking residue with `.gitignore`, broad Windows parity for all POSIX-bound tests, and opportunistic refactors.

#### Deferred to Follow-Up Work

- Isolate the cookie suite's temporary Chromium profile from the real home directory if current evidence shows that its backup/restore path can leave user-state residue.
- Align all repository Bun pins only if the isolated reproduction proves a version-specific regression and the required version change exceeds this fix's narrow scope.

### Dependencies and Sources

- `scripts/test-free-shards.ts`
- `test/test-free-shards.test.ts`
- `browse/test/cookie-import-browser.test.ts`
- `.github/workflows/windows-free-tests.yml`
- `docs/spikes/claude-code-hook-mutation.md`
- Shared incident: `2026-08-11-gstack-windows-builder-profile-validation.md`
- Bun v1.3.14 is the latest stable GitHub release observed during planning; the relevant Git Bash illegal-instruction report remains open.

## Planning Contract

### Key Technical Decisions

- **KTD1 (Governs R1, R2):** Create both SQLite databases under one suite-owned `fs.mkdtempSync(path.join(os.tmpdir(), ...))` root. Remove that root recursively in teardown. This follows existing test conventions and prevents a Bun crash from dirtying the repository.
- **KTD2 (Governs R3, R4):** Extract a pure, unit-testable child-result classification/formatting boundary from `runShard`. Preserve raw signed and normalized unsigned Windows statuses so native exceptions such as illegal instruction are not presented as ordinary test failures. Keep `spawnSync` and serial shard execution unless reproduction proves they are causal.
- **KTD3 (Governs R5, R6):** Diagnose shard 2 in deterministic layers: each file in its own Bun process, the exact combined shard, then shell/runtime comparison only when needed. Select the smallest root-cause fix from that evidence. Do not add automatic retries.
- **KTD4 (Governs R7):** Treat OAuth status and live inference as operational checks. Never read, print, or rewrite token values. A logged-in status plus quota rejection means OAuth is valid and quota is external.
- **KTD5 (Governs R8):** Do not modify `Test-CanonicalSurfaceSync.ps1` or unrelated dirty runtime surfaces. Its previous exit 128 is not a gstack product failure in this plan.

### Assumptions

- The user's repeated instruction to continue and execute authorizes plan handoff directly to `ce-work` without another scope prompt.
- The current five-commit branch remains the intended branch and its writable fork remote remains the push target.
- Bun 1.3.13 is the current local runtime; no machine-wide runtime upgrade is authorized by this plan.

### Sequencing

U1 precedes the full reproduction so a later crash cannot recreate repository residue. U2 precedes U3 so every reproduction has useful process evidence. U4 follows code validation and does not block code correctness when an external quota limit is the only failure.

### Risks and Mitigations

- A native Bun crash can bypass all JavaScript teardown. Keep generated data outside the worktree rather than depending on teardown for repository cleanliness.
- A combined shard can obscure the offending nested Bun process. Run each shard-2 file independently before changing runner isolation.
- Changing Bun versions can alter the machine beyond repository scope. Record version evidence first and avoid local installation or upgrade.
- Claude status output can contain account metadata. Report only login, exit, and quota/inference outcomes.

## Implementation Units

### U1. Isolate generated cookie databases

**Goal:** Move suite-generated SQLite files out of the tracked fixture directory.

**Requirements:** R1, R2, R8

**Files:**

- `browse/test/cookie-import-browser.test.ts`

**Approach:** Allocate one unique temporary root for the suite, derive both database paths from it, create it before fixture setup, and recursively remove it in `afterAll`. Add a focused assertion that the generated paths are outside the repository fixture directory. Preserve existing permanent fixtures and profile backup behavior.

**Test scenarios:**

- The suite creates and reads both database variants successfully.
- Teardown removes the suite root after a normal run.
- A pre-existing tracked fixture directory is not removed.
- `git status --short` shows no generated database paths after the test.

**Verification:** `bun test browse/test/cookie-import-browser.test.ts`

### U2. Preserve actionable shard failure evidence

**Goal:** Make Windows shard failures classifiable and directly reproducible.

**Requirements:** R3, R4, R6

**Files:**

- `scripts/test-free-shards.ts`
- `test/test-free-shards.test.ts`

**Approach:** Add pure classification and formatting helpers for `spawnSync` results. Report status, signal, spawn error, Bun version/executable context, shard file list, and the existing deterministic rerun command. Extend shard-specific dry runs so `--dry-run --shard N` prints that shard's complete manifest rather than the truncated all-shard summary. Keep sequential execution and fail-fast exit behavior.

**Test scenarios:**

- Exit 0 remains silent success.
- A nonzero status is classified as a test-process failure.
- A signal or missing status is classified as abnormal termination.
- Signed and unsigned forms of Windows illegal-instruction status `0xC000001D` are classified as a native runtime crash and retain both representations.
- A spawn error is not collapsed into an ordinary exit 1.
- Diagnostic output includes the shard number, files, and rerun command, but no environment dump.
- A shard-specific dry run prints the complete selected manifest and rejects an invalid shard index.

**Verification:** `bun test test/test-free-shards.test.ts`

### U3. Reproduce and fix the shard-2 crash

**Goal:** Find and resolve the actual native-crash boundary.

**Requirements:** R5, R6, R8

**Files:**

- `scripts/test-free-shards.ts` only if group-level process isolation is proven necessary
- The single shard-2 test file proven causal, if one exists
- Its existing adjacent test file, when needed for regression coverage

**Approach:** Capture every process to final exit. Check for surviving Bun, Bash, or Claude descendants before and after reproduction. Use the shard-specific full-manifest dry run from U2, run each listed file as its own Bun process, then run the exact shard. If one file fails, fix its nested-process lifecycle or platform assumption. If only the group fails, implement the narrowest Windows-safe process-boundary change and retain fail-fast behavior. If the failure is shell-specific, keep the repository command on the proven native path. If it is a confirmed Bun defect with no repository fix, preserve the improved diagnostic and record the external issue instead of adding a retry.

**Test scenarios:**

- Every shard-2 file completes independently or identifies one causal file.
- The exact shard completes after the fix.
- No child process survives the test command.
- A runtime crash remains visibly different from a failed assertion.

**Verification:** Run each file listed by `bun run scripts/test-free-shards.ts --windows-only --shards 20 --shard 2 --dry-run` individually, then run `bun run scripts/test-free-shards.ts --windows-only --shards 20 --shard 2`.

### U4. Verify builder-profile behavior and OAuth state

**Goal:** Close the remaining validation gaps without changing credentials.

**Requirements:** R7, R8

**Files:**

- No credential or source file is expected.
- Update the existing shared incident note after verification because this is a local agent-runtime incident.

**Approach:** Run the focused builder-profile and hook tests, verify Claude CLI resolution, check `claude auth status`, and perform one minimal non-interactive inference. Capture stdout and stderr without relaying raw output. Parse and report only login state, exit status, and quota/inference classification; redact all other fields before the transcript or incident note. Observe credential-file state only through non-content metadata when needed. Do not display token values or credential paths.

**Test scenarios:**

- gstack resolves the Claude CLI on Windows.
- Builder-profile and question-hook regression tests pass.
- OAuth reports logged in, or stops at the human-only login boundary if it is now invalid.
- Live inference succeeds, or a quota response is reported as external while OAuth remains valid.

**Verification:** Run the focused tests identified in the Verification Contract, then the two bounded Claude CLI checks.

## Verification Contract

Run gates in this order:

1. `bun test browse/test/cookie-import-browser.test.ts`
2. `bun test test/test-free-shards.test.ts`
3. Use `bun run scripts/test-free-shards.ts --windows-only --shards 20 --shard 2 --dry-run` to obtain the full shard manifest, then run each file with `bun test <file> --max-concurrency=1 --timeout=10000`.
4. `bun run scripts/test-free-shards.ts --windows-only --shards 20 --shard 2`
5. `bun test test/builder-profile.test.ts test/setup-windows-fallback.test.ts test/skill-check-host-template.test.ts`
6. `bun test test/question-preference-hook.test.ts test/question-log-hook.test.ts test/auq-error-fallback-hook.test.ts`
7. `bun test browse/test/claude-bin.test.ts`
8. `bun run skill:check`
9. `bun run test:windows`
10. `bash -n setup`
11. `git diff --check`
12. `git status --short` and explicit absence checks for both generated database names.
13. `claude auth status`, followed by one minimal non-interactive inference without secret output.

For any command that yields a live process session, wait for the final process exit before classifying the result. Do not treat an intermediate tool yield as completion.

## Definition of Done

- **U1:** Cookie test databases are created outside the repository, the focused suite passes, and no database residue remains.
- **U2:** Runner result classification and diagnostics have passing synthetic tests while serial fail-fast behavior remains intact.
- **U3:** Shard 2 and the full Windows suite pass, or a confirmed external Bun runtime defect is isolated with exact reproducible evidence and no misleading repository workaround.
- **U4:** Builder-profile, hook, and CLI resolution checks pass; OAuth and quota/inference outcomes are reported separately; the incident note is updated.
- All planned source changes are narrow, reviewed, and free of abandoned attempts.
- `git diff --check` passes and the final worktree contains no unintended generated files.
- Commits use English messages and are pushed normally to the configured writable branch without force-push.
