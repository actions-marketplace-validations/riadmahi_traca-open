# Traca open tools

Keep a software project's requirements, risks, tests and procedures as
Markdown files in its own Git repository, and check their trace on your
machine or on every pull request.

This repository holds three things, under the Apache License 2.0:

- **[The qms/ format](spec/qms-format-0.1.md)**, version 0.1: how a `qms/`
  folder is laid out, the fields of each kind of record, the link rules, the
  ids, the code annotations (`@req REQ-042`), the commit trailers
  (`Implements: REQ-042`) and `traca.yml`.
- **The `traca` command line** (`packages/cli`), which checks a `qms/` folder
  against the format and prints its trace and gaps. It works offline, on
  your machine; nothing leaves it.
- **[A GitHub Action](docs/github-action.md)** (`action.yml`) that runs the
  same check on pull requests and annotates the files. No account needed.

The parser and tracer are a package of their own, `@traca/qms`
(`packages/qms`), for other tools that read the format.

## What a qms/ folder looks like

```
qms/
├── traca.yml
├── needs/NEED-001.md
├── requirements/REQ-001.md
├── risks/RISK-001.md
└── tests/TEST-001.md
```

```markdown
---
id: TEST-002
title: "Alarm: low saturation for 10 s"
links:
  verifies: [REQ-002]
---

1. Hold the simulated SpO2 at 88 % for 10 s.
2. Check that the alarm sounds within 2 s.
```

[`examples/`](examples) holds a small fictional project to try the tools on.

## Use the command line

It needs Node.js 22 or later and pnpm. It is not published to a package
registry yet, so build it from this repository:

```sh
pnpm install
pnpm build
pnpm traca check examples
pnpm traca trace examples
```

To use it on another repository, link it once (`cd packages/cli && pnpm link
--global`), then run `traca check` from that repository.

### traca check [path]

Validates every file of the `qms/` folder against the format: front matter,
fields, ids, file placement, links. It prints each problem with the file and
line to fix, and exits with 1 when there is one.

`path` is the repository that holds `qms/`, or the `qms/` folder itself; the
current folder by default.

### traca trace [path]

Prints each requirement with the tests that verify it, then the gaps:

- requirements no test verifies;
- needs not validated;
- risks above the acceptable level that no requirement reduces;
- risk controls no test verifies;
- links to ids that do not exist, or to the wrong kind of record;
- ids cited in the code (`@req`, test names) that no record has;
- with `--commits <range>`, ids cited in commit trailers that no record has,
  and commits that change annotated code without a trailer.

By default it fails only on the gaps that are mistakes (`dangling-link`,
`unknown-id-in-code`, `unknown-id-in-commit`) and on format problems.
`--fail-on all` fails on any gap; `--fail-on none` never fails on a gap.

Code is read from the folder that holds `qms/`: the files Git tracks there,
or every file outside dependency and build folders when it is not a Git
repository.

### traca report [path]

Writes the trace matrix and its gaps as Markdown (`--format md`, the
default) or a standalone HTML page (`--format html`), to the terminal or to
a file with `-o`.

### Formats

`check` and `trace` take `--format text` (the default), `github` (workflow
commands GitHub turns into annotations) or `json`.

### traca evidence

The one command that uses the network, for teams that use Traca, the hosted
app that reads the same format. It sends a JUnit report and a CycloneDX
SBOM of a commit to a Traca server, which records them as test evidence:

```sh
TRACA_URL=https://traca.example.com TRACA_TOKEN=… \
  traca evidence --junit reports/junit.xml --sha "$GITHUB_SHA"
```

Everything else in this repository works without Traca.

## The pull request check

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: OWNER/traca-open@v0.1.0
```

See [docs/github-action.md](docs/github-action.md) for its inputs and what
fails it.

## About Traca

Traca is a commercial app for medical device software teams. It reads a
`qms/` folder in this format from the team's repository and adds what a
command line cannot: approvals and electronic signatures, an audit trail,
released versions and exported technical documentation. These open tools
are the part of it anyone can run on their own; they do not need Traca, and
Traca does not need them.

## What these tools do not do

They check that files follow a format and that links between records are
complete. They do not decide whether a product is safe, whether a quality
system meets ISO 13485, IEC 62304, ISO 14971 or any regulation, or whether a
device can be placed on a market. That is the manufacturer's work, and their
notified body's or regulator's.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: see
[SECURITY.md](SECURITY.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
