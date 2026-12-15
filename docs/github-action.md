# GitHub Action: requirements traceability check on pull requests

`action.yml` at the root of this repository is a GitHub Action. On every pull
request it checks the `qms/` folder against the [format](../spec/qms-format-0.1.md),
prints the trace, annotates the files with each problem and gap, and writes
the trace matrix to the job summary.

![The check failing on a pull request: a test links to a requirement that does not exist, and the code names a mistyped id](assets/traca-trace-errors.svg)

It runs entirely on the GitHub runner. It needs no Traca account and no
token, and it sends nothing anywhere.

## Use

```yaml
# .github/workflows/qms.yml
name: qms
on: pull_request

permissions:
  contents: read

jobs:
  qms:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # to read the pull request's commit trailers
      - uses: riadmahi/traca-open@main # pin a release tag or a full commit SHA
```

## Inputs

| Input          | Default | What it does                                                                                                     |
| -------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `path`         | `.`     | The repository holding `qms/`, or the `qms/` folder itself.                                                      |
| `commits`      | `auto`  | Commit range whose trailers to read. `auto`: the pull request's commits, when the base is fetched. `none`: none. |
| `fail-on`      | empty   | Gap kinds that fail the check, comma separated, or `all` or `none`. Empty keeps the default.                     |
| `summary`      | `true`  | Write the trace matrix to the job summary.                                                                       |
| `node-version` | `22`    | Node.js version, 22 or later.                                                                                    |

## What fails the check

- Every format problem (`traca check`): a missing field, a misplaced file,
  a duplicate id, a link to nothing.
- A link to an id that does not exist, or to the wrong kind of record,
  whatever `fail-on` says: it is a format problem too.
- By default, the other gaps that are mistakes rather than work not done
  yet: `unknown-id-in-code` and `unknown-id-in-commit`.

The other gaps (a requirement with no test, a risk not reduced, a commit
without a trailer…) show as warnings. Set `fail-on: all` to make every gap
fail, once a project has none left. The gap kinds are listed in
[§10 of the spec](../spec/qms-format-0.1.md#10-the-trace-and-its-gaps).

## How it runs

A composite action: it sets up Node.js, installs this repository's locked
dependencies and builds the command line in the action's own folder
(about 20 seconds), then runs `traca trace --format github`, whose output
GitHub turns into annotations. `traca trace` reports every problem
`traca check` would, plus the gaps.

## Sending CI results to a Traca server

That is a separate, optional step, for teams that use Traca: run
`traca evidence --junit report.xml` with `TRACA_URL` and `TRACA_TOKEN` set
from secrets. See the [README](../README.md#traca-evidence).
