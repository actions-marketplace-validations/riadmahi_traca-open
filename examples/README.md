# Example

A small, fictional project: a home oxygen monitor called Oxy. Nothing here
describes a real device, company or person.

- `qms/` holds its records in the [qms/ format](../spec/qms-format-0.1.md).
- `src/` and `tests/` show how code names the requirements it implements
  (`# @req REQ-002`) and how tests name what they verify (`test_REQ_002_…`).

From the root of this repository, after `pnpm install && pnpm build`:

```sh
pnpm traca check examples
pnpm traca trace examples
pnpm traca report examples --format html -o trace.html
```

`trace` lists two gaps on purpose: REQ-003 has no test, so the risks it
reduces are not shown to be controlled.
