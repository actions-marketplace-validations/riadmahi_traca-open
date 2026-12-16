# Changelog

## 0.2.1 (2026-12-16)

- The action is listed on the GitHub Marketplace as "Traca requirements
  traceability", with a description short enough for it. Nothing else
  changed.

## 0.2.0 (2026-12-15)

`@traca/qms` is now the single source of the qms/ tracing logic that Traca
itself runs, so it gains the behaviour Traca had and the first version left
out:

- `traceCode`: the code side of the trace, with follow-up commits that trace
  earlier ones (spec §9.1), commits that changed only comments, the item a
  commit without a trailer likely implements, and ids reserved for changes
  in review. `trace()` builds on it: `commit-without-trailer` and
  `unknown-id-in-commit` leave out what a follow-up commit settled, and
  carry the follow-up command when one item is clearly right.
- `trace()` takes the commits' diffs (`diffs`, `linesAt`, from
  `parseChanges`) and the `qms/` folder; `counts` gains `verified`, and
  `tested` now counts only requirements verified by a test or through those
  derived from them.
- `changedControls` and `codeChanges`: which requirements' code a commit
  changed in behaviour.
- `coverage`, `untestedIds`, `testedCoverage`, `verifiedControls`.
- The whole procedure rule catalog: `CATALOG` (clause and sentence of each
  rule), `ruleSentence`, `paramsOf`, `matches`, `isCheck`.
- `isCodeFile` no longer skips dependency and build folders: `isSkipped`
  does.
- `traca trace --commits` reads the diffs of the 40 newest commits that need
  explaining, and says what a commit without a trailer likely did.

## 0.1.0

- The qms/ format, version 0.1.
- `@traca/qms`: parser, validator and tracer.
- `traca check`, `traca trace`, `traca report` and `traca evidence`.
- The GitHub pull request check (`action.yml`).
