# Traca open tools: requirements traceability in Git

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
  <img src="docs/assets/hero-light.svg" alt="Requirements traceability in your Git repository: requirements, risks and tests as Markdown files next to the code, checked on your machine and traced on every pull request">
</picture>

**Keep requirements, risks, tests and procedures as Markdown files in your
Git repository, and check the traceability matrix on your machine or on
every pull request.** An open-source, docs-as-code way to run requirements
management and risk traceability for software, made for teams who build
medical device software and work with IEC 62304 and ISO 14971, and useful
to any team that needs to show which test verifies which requirement.

- **[The qms/ format](spec/qms-format-0.1.md)**: a public specification for
  a quality system folder in Git. Needs, requirements, risks, tests,
  procedures and SOUP, one Markdown file each, with YAML front matter and
  links by id.
- **The `traca` command line**: checks the folder against the format and
  prints the trace matrix and its gaps. Offline: nothing leaves your machine.
- **[A GitHub Action](docs/github-action.md)**: the same check on every pull
  request, with the problems annotated on the files. No account, no token.
- **`@traca/qms`**: the parser and tracer as a TypeScript package, for
  other tools that read the format.

Apache License 2.0.

## Contents

- [Why keep requirements in Git](#why-keep-requirements-in-git)
- [How the trace works](#how-the-trace-works)
- [Quick start](#quick-start)
- [Commands](#commands)
- [Pull request check for GitHub](#pull-request-check-for-github)
- [Link code and commits to requirements](#link-code-and-commits-to-requirements)
- [Frequently asked questions](#frequently-asked-questions)
- [About Traca](#about-traca)
- [What these tools do not do](#what-these-tools-do-not-do)

## Why keep requirements in Git

Requirements kept in a document or a separate tool drift from the code:
the traceability matrix is rebuilt by hand before each release, and nobody
sees a broken link until an audit. Kept in the repository, they change in
the same pull request as the code, reviewed by the same people, versioned
by the same history:

- a requirement, its test and the code that implements it are changed and
  reviewed together;
- every change to a requirement or a risk has an author, a date and a
  review in Git;
- the trace matrix is computed from the files, so it is never out of date;
- a pull request that breaks the trace fails before it is merged.

## How the trace works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/trace-model-dark.svg">
  <img src="docs/assets/trace-model-light.svg" alt="The trace model: requirements satisfy needs and mitigate risks, tests verify requirements and validate needs, code annotations and commit trailers name the requirements they implement">
</picture>

Each record is a Markdown file in `qms/`, named after its id:

```
qms/
├── traca.yml                 settings, all optional
├── needs/NEED-001.md
├── requirements/REQ-001.md   sub-folders allowed
├── risks/RISK-001.md
├── tests/TEST-001.md
├── procedures/SOP-001.md
└── soup/SOUP-001.md
```

A link is written once, on one side: a test `verifies` a requirement, a
requirement `mitigates` a risk and `satisfies` a need.

```markdown
---
id: REQ-002
title: Alarm on low oxygen saturation
links:
  mitigates: [RISK-001]
---

The app shall sound an audible alarm within 2 s when SpO2 stays below 90 %
for more than 10 s.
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

Every field, link rule and setting is in the
[specification](spec/qms-format-0.1.md). [`examples/`](examples) holds a
small fictional project to try the tools on.

## Quick start

Node.js 22 or later and pnpm. The command line is not on a package registry
yet, so build it from this repository:

```sh
git clone <this repository> traca-open
cd traca-open
pnpm install
pnpm build
pnpm traca check examples
pnpm traca trace examples
```

To run it on your own repository, link it once with
`cd packages/cli && pnpm link --global`, then run `traca check` and
`traca trace` from that repository.

## Commands

### traca check: validate the qms/ folder

![Output of traca check on the example: 9 items read, no problems](docs/assets/traca-check.svg)

Validates every file against the format: front matter, fields, ids, file
names and folders, links. Each problem comes with the file and line to fix,
and the command exits with 1 when there is one.

### traca trace: the traceability matrix and its gaps

![Output of traca trace on the example: each requirement with the tests that verify it, then the gaps](docs/assets/traca-trace.svg)

Prints each requirement with the tests that verify it, then the gaps:

- requirements no test verifies;
- user needs not validated;
- risks above the acceptable level that no requirement reduces;
- risk control measures no test verifies;
- links to ids that do not exist, or to the wrong kind of record;
- ids cited in the code or in commit trailers that no record has;
- commits that change annotated code without a trailer (with `--commits`).

It fails on broken links, unknown ids and format problems. The other gaps
are warnings until you choose otherwise: `--fail-on all` fails on any gap,
`--fail-on untested,risk-not-reduced` on those you name.

### traca report: export the matrix

```sh
traca report --format html -o trace-matrix.html
traca report > TRACE.md
```

Writes the trace matrix and its gaps as Markdown or a standalone HTML page,
to keep with a release or attach to a review.

### Options

| Option              | Commands      | What it does                                               |
| ------------------- | ------------- | ---------------------------------------------------------- |
| `[path]`            | all           | the repository holding `qms/`, or the `qms/` folder itself |
| `--format`          | check, trace  | `text`, `github` (annotations) or `json`                   |
| `--format`          | report        | `md` or `html`                                             |
| `--commits <range>` | trace         | read commit trailers, like `origin/main..HEAD`             |
| `--fail-on <kinds>` | trace         | gap kinds that fail, comma separated, or `all` or `none`   |
| `--no-code`         | trace, report | do not read the code                                       |
| `-o <file>`         | report        | write to a file                                            |

## Pull request check for GitHub

![traca trace failing on a pull request: a test links to a requirement that does not exist, and the code names a mistyped id](docs/assets/traca-trace-errors.svg)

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
      - uses: riadmahi/traca-open@main # pin a release tag or a commit SHA
```

The action runs on the GitHub runner, annotates the pull request's files
with each problem and gap, and writes the trace matrix to the job summary.
It sends nothing anywhere. Inputs and what fails it:
[docs/github-action.md](docs/github-action.md).

## Link code and commits to requirements

Code names the requirement it implements with an annotation, in a comment:

```python
# @req REQ-002
def should_alarm(readings): ...
```

Tests name what they verify, by annotation or by name:

```python
def test_REQ_002_alarm_after_ten_seconds_low(): ...
```

```ts
it("REQ-002 sounds the alarm within 2 s", () => { ... });
```

Commits say what they implement or verify in a trailer:

```
fix(alarm): hold the alarm for 10 s

Implements: REQ-002
```

`traca trace` reports every id these cite that no record has, and suggests
the one likely meant. The rules are in
[§8 and §9 of the spec](spec/qms-format-0.1.md#8-code-annotations-and-test-names).

## Frequently asked questions

### How do I keep a traceability matrix in Git?

Write each requirement and each test as a Markdown file in `qms/`, with the
test's `verifies:` naming the requirement. `traca trace` computes the
matrix from the files, and `traca report` exports it. Nothing to update by
hand.

### How do I link a test to a requirement?

In the test's front matter, `links: { verifies: [REQ-002] }`. In test code,
an annotation (`@req REQ-002`) or the id in the test's name
(`test_REQ_002_…`, `it("REQ-002 …")`).

### Can I use it for IEC 62304 or ISO 14971?

The format holds what those standards ask a team to trace: software
requirements, risk estimates before and after control, control measures,
verification, SOUP and the software safety class. The tools show the trace
and its gaps. Whether your process meets a standard is for you and your
auditor to judge, not for a tool.

### Does it work with GitLab or another CI?

Yes for the command line: `traca trace` exits with 1 when the trace is
broken, in any CI, and `--format json` hands the result to other tools. The
file annotations are GitHub's.

### Does it need an account or send my data anywhere?

No. `check`, `trace`, `report` and the action run offline. Only
`traca evidence`, an optional command for Traca users, sends anything, to
the Traca server you name.

### Can I use other id prefixes, like SRS-001?

Yes: set them in `traca.yml` under `prefixes`. Requirement levels (system,
software, hardware) go under `levels`. See
[§6 of the spec](spec/qms-format-0.1.md#6-tracayml).

### What about the requirements we already have in Word or Excel?

Write each one as a file, `requirements/REQ-001.md`, with its title and
text. `external_id` keeps the number your other quality system gives it, so
both name the same requirement.

## Send CI results to Traca

For teams that use Traca: `traca evidence` sends a JUnit report and a
CycloneDX SBOM of a commit to a Traca server, which records them as test
evidence.

```sh
TRACA_URL=https://traca.example.com TRACA_TOKEN=… \
  traca evidence --junit reports/junit.xml --sha "$GITHUB_SHA"
```

## About Traca

Traca is a commercial app for medical device software teams. It reads a
`qms/` folder in this format from the team's repository and adds what a
command line cannot: approvals and electronic signatures, an audit trail,
released versions and exported technical documentation. These open tools
are the part anyone can run on their own; they do not need Traca, and
Traca does not need them.

## What these tools do not do

They check that files follow a format and that the links between records
are complete. They do not decide whether a product is safe, whether a
quality system meets ISO 13485, IEC 62304, ISO 14971 or any regulation, or
whether a device can be placed on a market. That is the manufacturer's
work, and their notified body's or regulator's.

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
Security reports: [SECURITY.md](SECURITY.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
