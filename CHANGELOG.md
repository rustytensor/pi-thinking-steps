# Changelog

## 1.3.40 - 2026-12-01

- Recognize a subjectless retry in the same sentence as a named check, such as “Lint failed, but passed on retry,” without clearing unrelated failures.

## 1.3.39 - 2026-12-01

- Do not create or drop a confirmed outcome by compressing punctuation or joining unrelated source sentences.

## 1.3.38 - 2026-12-01

- Scan reporting verbs once per line rather than repeatedly scanning the rest of long thinking text after every error term. This removes a profiled input stall while streaming.

## 1.3.37 - 2026-12-01

- Within a step, an unrelated passing check no longer clears an outstanding failure. Keep the failure visible, include the later pass when both fit, and recognize recovery of the same named check.

## 1.3.36 - 2026-12-01

- Skip similarity scoring when the eligible baseline pool contains only one candidate, preserving the normal fallback when it is empty.

## 1.3.35 - 2026-12-01

- Select the latest asserted result across retry sentences or contrasting result clauses. Preserve questions, negations, and conditions instead of marking them as confirmed outcomes.

## 1.3.34 - 2026-12-01

- Avoid tokenizing discarded candidates, repeatedly sorting rejected sentence pairs, and scoring single-candidate or identical summaries. Add a reproducible CPU benchmark in scripts/bench-summary.mjs.

## 1.3.33 - 2026-12-01

- Expanded steps show their source text once: the first line is the title, with remaining lines underneath. Collapsed and summary views still use generated titles.

## 1.3.32 - 2026-11-30

- Select the five visible summary steps without sorting the entire history on every render; preserve chronological order and cutoff ties.

## 1.3.31 - 2026-11-30

- Preserve summary characters on narrow terminals by wrapping headers to the available columns instead of clipping each wrapped line.

## 1.3.30 - 2026-11-30

- Keep “if” and “whether” continuations attached to the preceding unpunctuated line so a possible build failure is not reported as confirmed.

## 1.3.29 - 2026-11-30

- Reuse unchanged expanded rows across streamed updates; resize, active-step, last-step, and theme changes still refresh the affected rows (#5).

## 1.3.28 - 2026-11-30

- Preserve unpunctuated lines and avoid blocking keyboard input while splitting long multiline streamed thoughts (#5).

## 1.3.27 - 2026-11-30

- Parse incomplete inline Markdown without rescanning the same suffix for every unclosed delimiter in a streamed step (#5).

## 1.3.26 - 2026-11-30

- Keep role inference linear for long lines containing repeated “list” or “describe” cues (#5).

## 1.3.25 - 2026-11-30

- Avoid repeatedly scanning incomplete function calls in long streaming steps; expanded text stays intact (#5).

## 1.3.24 - 2026-11-30

- Reuse completed paragraph summaries across painted thinking deltas without assuming old list, heading, or fence boundaries are stable (#5).

## 1.3.23 - 2026-11-30

- Compute bounded candidate-pair similarity and token weights once per summary instead of repeating them in ranking (#4, #5).

## 1.3.22 - 2026-11-30

- Test the Pi 0.84.3 renderer and require the extension-specific panel, not merely native thinking text (#8).

## 1.3.21 - 2026-11-30

- Reuse unchanged thinking panels during answer streaming and defer derivation until paint, reducing synchronous UI work (#5).

## 1.3.20 - 2026-11-30

- Avoid quadratic path restoration when summarizing long file-heavy responses (investigation of #5).

## 1.3.19 - 2026-11-30

- Render a message’s thinking panel with its owning session’s theme, even when other sessions share the host renderer.

## 1.3.18 - 2026-11-30

- Allow garbage collection of superseded streaming snapshots while preserving live message ownership and shutdown invalidation.

## 1.3.17 - 2026-11-30

- Isolate live modes, message state, and patch ownership by session ID within a shared project directory.

## 1.3.16 - 2026-11-30

- Run the real renderer smoke test against isolated Pi 1.4.0 and 1.5.0 installations.

## 1.3.15 - 2026-11-30

- Both host smoke processes now load the host and extension with a temporary home directory.

## 1.3.14 - 2026-11-30

- Fail host validation if exports or review actions add unexpected model-visible messages.

## 1.3.13 - 2026-11-30

- Do not interpret list items or blank lines inside Markdown fences as new thinking steps.

## 1.3.12 - 2026-11-30

- Blank lines containing spaces or tabs now separate prose steps just like empty lines.

## 1.3.11 - 2026-11-30

- Keep expanded body text on continuation lines instead of truncating it on narrow terminals.

## 1.3.10 - 2026-11-30

- Unloading Thinking Steps no longer overwrites another extension’s replacement renderer.

## 1.3.9 - 2026-11-30

- Clearing the hidden label honors an earlier hide request regardless of setter order.

## 1.3.8 - 2026-11-30

- Treat surrounding spaces in a nonblank review search as part of the search text.

## 1.3.7 - 2026-11-30

- Switching from an empty session average to an unmeasured last reply clears the footer.

## 1.3.6 - 2026-11-30

- Write the new preference privately beside the destination and rename it into place only after writing succeeds.

## 1.3.5 - 2026-11-30

- Use the same checked deletion plan for automatic retention and user-confirmed deletion, including revalidation of the marker and file identities.

## 1.3.4 - 2026-11-30

- Prune verified automatic exports even when a listed export file was moved or removed.

## 1.3.3 - 2026-11-30

- Skip malformed non-string modes when restoring preferences from session history.

## 1.3.2 - 2026-11-30

- Always show the hidden placeholder for provider-redacted reasoning, including nonempty blocks.

## 1.3.1 - 2026-11-30

- Keep measured streaming token rates when a final usage record contains only zero counts.

## 1.3.0 - 2026-11-16

### Added

- Each model reply ends with one line in the message area, such as `in 12,000 tok/s · out 98 tok/s`. The line is saved in the session and is not sent to the model.
- The footer keeps the last finished reply as `last · in 12,000 tok/s · out 98 tok/s` and does not clear it when the next reply starts. While a reply is running, it shows `now` only after that reply has numbers. `Alt+Shift+T` switches the footer between that last reply and the session average.

## 1.2.0 - 2026-11-08

### Added

- Footer rates now read `now · in 12,000 tok/s · out 98 tok/s` instead of `prompt 12k/s · gen 98/s`. `in` is prompt tokens per second until the first generated token. `out` is generated tokens per second after that.
- `Alt+Shift+T` switches between this reply and the session average. The session figure is all measured tokens divided by all measured time.

## 1.1.0 - 2026-11-08

### Added

- The footer status line shows prompt-processing and generation tokens per second for the latest assistant response. Prompt rate counts input and cache-write tokens until the first generated token. Cache reads are excluded. Generation rate counts output tokens, including reasoning, after that first token.

### Tests

- Added rate calculations pinned to precomputed token and time counts.

## 1.0.18 - 2026-11-04

### Fixed

- Fixed the first-response crash on Pi 1.5 by wrapping its native renderer rather than copying `updateContent`. Pi now owns Markdown reuse, streaming state, transformer message IDs/timestamps, and error rendering. Pi 1.4 remains supported; user-message rendering is unchanged.
- Hidden thinking with an empty label adds no panel or blank lines. Markdown detection works across separate host/package copies.

### Tests

- Added `npm run test:renderer-host` for real-host rendering checks. Validated Pi 1.4/1.5, 199 existing tests, and Pi 1.5 in tmux with a local streaming fixture and a registered Markdown transformer.

## 1.0.17 - 2026-10-02

### Added

- Added a verbatim provider-thinking browser view with source/derived/all toggles, whitespace-preserving wrapping, and visible escapes for unsafe terminal characters. The three live display modes remain unchanged.
- Added literal, case-insensitive search across recorded prompts, responses, and available thinking, with bounded results and source-line jumps.
- Added side-by-side alternate-branch response/thinking comparison, stacked on narrow terminals.
- Added a session-linked export manager showing available, partial, missing, and unsafe snapshots, with confirmed selective deletion and conservative ownership/file-change checks.
- Added diagnostics for loaded extension/Pi versions, patch lifecycle state, and recorded thinking availability without conversation text.

### Tests

- Added focused inspection, privacy, deletion-safety, and diagnostic regressions, and expanded real-host loader coverage for the new commands.

## 1.0.16 - 2026-10-02

### Added

- Added explicit current-branch or all-branches export selection. Existing export commands retain their all-branches default; append `branch` to export only the current leaf's ancestry.
- Added `/thinking-steps review [branch|all]`, a read-only terminal browser for recorded prompts, responses, provider-supplied thinking, and derived steps.
- Added session-specific, opt-in automatic exports with confirmation, format/scope/content controls, and retention of 1–50 owned snapshots. Defaults are JSON, current branch, thinking only, and 10 snapshots; autosaving is off until enabled. Manual exports are never pruned.
- Added compatibility CI for Node 22.19.0/24 and Pi 0.99.2/1.0.0, including real bundled-host loader checks.

### Fixed

- Made published tests self-contained instead of requiring unpublished workflow documents or the repository lockfile. Added an actual packed/extracted-package validation command and a separate repository lockfile check.

### Tests

- Added 11 branch-selection, review-browser, autosave-consent, privacy, retention, and failure-path regressions.
- Validated 186 behavior/metadata tests, a separate lockfile integrity test, extracted-package tests, and real Pi 0.99.2/1.0.0 host smoke checks covering rendering, export, review, autosave, and cleanup.

## 1.0.15 - 2026-10-02

### Changed

- Updated README and package repository, homepage, and issue links to the canonical `crustyhacker/pi-thinking-steps` repository.
- Added an npm badge and installation quick start, with prominent always-visible panel and session-export highlights.
- Clarified how to begin using the published package and where to find export privacy guidance and release notes. No runtime behavior or dependency changes.

## 1.0.14 - 2026-10-01

### Added

- Kept a thinking panel visible for every assistant message in compatible terminal sessions, with honest waiting or missing-content labels when no thinking text is supplied.
- Added `/thinking-steps export json`, `export markdown`, and `export both` for manual session-linked prompt and thinking-tree snapshots across all recorded branches.
- Saved exports in private directories beside the session, with durable local file links outside model context. Exports include available thinking and derived steps, but exclude provider signatures, redacted payloads, image bytes, and tool/custom-entry contents.

### Tests

- Added 15 tests covering panel transitions, export formats, branch relationships, private file permissions, session attachment/reopening, payload exclusions, and failure handling.
- Validated 175 tests and a bundled Pi 1.0.0 loader smoke check for modes, Alt+T, exports, session links, model-context isolation, and reversible cleanup.

## 1.0.13 - 2026-10-01

### Fixed

- Restored thinking-step rendering in Pi 1.0.0's bundled CLI by patching the public host `AssistantMessageComponent` rather than a separate deep-imported renderer.
- Used the active terminal UI theme while preserving three-mode switching, Alt+T, native rendering metadata, and reversible patch cleanup.

### Changed

- Documented bundled-host compatibility and isolated checkout testing without loading an installed npm copy twice.

### Tests

- Added a regression for public host renderer identity and UI-theme injection without deep renderer or theme modules.
- Validated all 160 tests and a real bundled Pi 1.0.0 loader smoke check covering mode switching, streaming, Markdown transforms, and cleanup.

## 1.0.11 - 2026-05-12

### Fixed

- Made final patch cleanup retryable across same-scope session-shutdown retries and cleared stale message ownership on shutdown before later session reuse.
- Preserved heading scope across intro-plus-list sections, split bare imperative post-list prose, demoted uncertain safer-plan wording ahead of decision/plan-change classification, narrowed reference-only issue/problem/warning error-role false positives, and stripped non-CSI ESC control residue from rendered thinking text.

### Changed

- Published `tsconfig.json` plus the advertised validation tests in the npm package, refreshed the README release metadata, and updated the audit prompts and project instructions to reflect the current release surface.
- Marked the local `plan.md` planning artifact as historical/non-authoritative and marked the archived v1 audit prompt as superseded by the canonical v2 prompt.

### Tests

- Added regressions for cleanup retryability, shutdown message rebinds, parser boundary cases, non-CSI ESC sanitization, package metadata contracts, and semantic summarizer assertions.
## 1.0.10 - 2026-05-11

### Fixed

- Isolated thinking patch release ownership and active thinking state across concurrent session scopes.
- Preserved message ownership through patched rendering, including reused message objects and duplicate timestamps.
- Hardened parser/summarizer handling for list continuations, failure vocabulary, plan-change wording, and visible summary metadata.
- Stripped ST-terminated terminal control payloads from rendered thinking text.

### Changed

- Clarified compatibility and workflow documentation for scope-owned cleanup, degraded sessions, tracked changelog handling, and local planning artifacts.
- Centralized persisted preference scope typing in shared contracts.

### Tests

- Added regressions covering scoped patch lifecycle, parser/summarizer edge cases, terminal control sanitization, package metadata contracts, and docs/workflow drift.

## 1.0.9 - 2026-05-06

### Fixed

- Prevented CPU saturation during long thinking streams by bounding baseline summarizer candidate scoring to a salient retained subset instead of processing an unbounded candidate list.
- Reduced hot-path allocation in summary similarity scoring by caching token sets per candidate and reusing them during comparisons.
- Preserved summary fidelity for late high-signal failure candidates while limiting generic candidate volume.

### Tests

- Added regressions for small-input failure summary preservation and late salient failure retention after large generic candidate sets.
