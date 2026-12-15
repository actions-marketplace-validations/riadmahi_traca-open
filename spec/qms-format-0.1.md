# The qms/ repository format, version 0.1

Status: draft, version 0.1. Published under the Apache License 2.0.

The `qms/` format keeps the records of a software project's quality system
(needs, requirements, risks, tests, procedures and third-party software) as
plain Markdown files in the project's own Git repository, next to the code.
Each record is one file, with its fields in a YAML front matter. Records link
to each other by id, and code and commits name the records they implement or
verify.

This document says how such a folder is written and how a tool reads it. The
reference implementation is the `@traca/qms` package in this repository; when
this text and the package disagree, that is a bug in one of them, and
reporting it is welcome.

The format records what a team writes. It does not, by itself, make a product
compliant with any standard or regulation.

The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

## Contents

1. [Layout](#1-layout)
2. [Files](#2-files)
3. [Ids](#3-ids)
4. [Fields of each kind](#4-fields-of-each-kind)
5. [Links](#5-links)
6. [traca.yml](#6-tracayml)
7. [Procedure rules](#7-procedure-rules)
8. [Code annotations and test names](#8-code-annotations-and-test-names)
9. [Commit trailers](#9-commit-trailers)
10. [The trace and its gaps](#10-the-trace-and-its-gaps)
11. [Problems](#11-problems)
12. [Versions](#12-versions)

## 1. Layout

The records sit in one folder, by convention `qms/` at the root of the
repository. Paths in this document are relative to that folder.

```
qms/
├── traca.yml               settings, all optional
├── needs/                  NEED-001.md …
├── requirements/           REQ-001.md …, sub-folders allowed
│   └── alarms/REQ-002.md
├── risks/                  RISK-001.md …
├── tests/                  TEST-001.md …
├── procedures/             SOP-001.md …
├── soup/                   SOUP-001.md …
└── documents/              free-form documents, not read as records
```

| Kind        | Folder          | Default prefix |
| ----------- | --------------- | -------------- |
| need        | `needs/`        | `NEED`         |
| requirement | `requirements/` | `REQ`          |
| risk        | `risks/`        | `RISK`         |
| test        | `tests/`        | `TEST`         |
| procedure   | `procedures/`   | `SOP`          |
| soup        | `soup/`         | `SOUP`         |

Rules:

- Every folder is optional. An empty `qms/` folder, or one with only
  `traca.yml`, is a valid project.
- A record MAY sit in a sub-folder of its kind's folder, at any depth:
  `requirements/alarms/REQ-002.md`.
- A record's file MUST be named after its id: `REQ-002.md` holds `REQ-002`.
- A record MUST sit under the folder of its kind. With requirement levels
  (§6.3), a requirement MUST sit under its level's folder.
- `documents/` and `.traca/` are not read as records. A tool MAY keep its own
  files under `.traca/`.
- A Markdown file outside the kind folders is a free note and is ignored,
  unless its file name or an `id:` line in it carries an id with a known
  prefix: then it is read as a record, and its problems are reported.
- Only files ending in `.md` are read as records.

## 2. Files

A record is a UTF-8 text file:

```markdown
---
id: REQ-002
title: Alarm on low oxygen saturation
# Comments are allowed in the front matter.
links:
  mitigates: [RISK-001]
---

The app shall sound an audible alarm within 2 s when SpO2 stays below 90 %
for more than 10 s.
```

- The file MUST start with a line holding `---` (trailing spaces or tabs
  allowed), and the front matter ends at the next such line.
- The front matter is a YAML 1.2 mapping. A key written twice is an error.
- Fields are strict: a field this specification does not list for the kind
  is an error, so that a misspelt field is never silently ignored.
- The body, after the closing `---`, is free Markdown. Tools MUST NOT
  require anything of it.
- A tool that writes a record SHOULD keep the comments, key order and list
  styles of the front matter, and SHOULD leave an unchanged file byte for
  byte as it was.

Line numbers in problems (§11) are 1-based and count from the first line of
the whole file, the opening `---` included.

## 3. Ids

An id is a prefix, a dash and a number:

```
^[A-Z][A-Z0-9]*-[0-9]+$
```

- The prefix is the kind's prefix (§1), or the one `traca.yml` sets (§6.2),
  or a requirement level's prefix (§6.3).
- A record's kind is read from its id's prefix. When the prefix is unknown,
  the folder decides the kind, and the id is reported as `unknown-prefix`.
- Ids MUST be unique across the whole folder, all kinds together.
- Tools that hand out ids SHOULD pad the number to three digits
  (`REQ-007`) and take the next number after the highest in use.
- An id is never reused for another record, even after the first is
  deleted: commits and code may still cite it.

### 3.1 Ids in text

Where an id is looked for in free text (code, commit messages, test steps),
it is recognized only as a whole token with a known prefix:

```
(?<![\w@/-])PREFIX-[0-9]+(?![\w@/-]|\.\w)
```

So `REQ-0420x`, `xREQ-042`, `docs/REQ-042.md`, `REQ-042.1`, `@REQ-042` and
ids inside a URL are not references. A false link is worse than a missing
one.

## 4. Fields of each kind

Fields not marked required are optional. Every kind also takes
`external_id`: the record's number in another quality system the team keeps,
like `DOC-123`, a non-empty string of at most 40 characters, so that both
systems name the same thing.

### 4.1 need

A user need, validated by a test or by a study.

| Field         | Type                                       | Notes                                      |
| ------------- | ------------------------------------------ | ------------------------------------------ |
| `id`          | id, required                               |                                            |
| `title`       | non-empty string, required                 | one line                                   |
| `user`        | string                                     | who has the need, like "Ward nurse"        |
| `environment` | string                                     | where, like "Hospital ward, day and night" |
| `scenario`    | string                                     | when, like "Night round"                   |
| `validation`  | `usability-study` \| `clinical-evaluation` | how it is validated when no test does      |
| `external_id` | string                                     |                                            |

A need writes no links: requirements satisfy it and tests validate it.

### 4.2 requirement

| Field                | Type                       | Notes                                            |
| -------------------- | -------------------------- | ------------------------------------------------ |
| `id`                 | id, required               |                                                  |
| `title`              | non-empty string, required |                                                  |
| `verification`       | `inspection` \| `analysis` | how it is verified when no test can              |
| `links.satisfies`    | list of need ids           |                                                  |
| `links.mitigates`    | list of risk ids           | the requirement is a control measure of the risk |
| `links.derives_from` | list of requirement ids    | its parent, a level up (§6.3)                    |
| `external_id`        | string                     |                                                  |

### 4.3 risk

Estimated on a 5 × 5 grid, as ISO 14971 practice often does.

| Field                  | Type                       | Notes          |
| ---------------------- | -------------------------- | -------------- |
| `id`                   | id, required               |                |
| `title`                | non-empty string, required |                |
| `severity`             | integer 1–5                | before control |
| `probability`          | integer 1–5                | before control |
| `residual.severity`    | integer 1–5                | after control  |
| `residual.probability` | integer 1–5                | after control  |
| `external_id`          | string                     |                |

Severity: 1 negligible, 2 minor, 3 serious, 4 critical, 5 catastrophic.
Probability: 1 improbable, 2 remote, 3 occasional, 4 probable, 5 frequent.
An estimate needs both numbers; one alone is no estimate. The score is
severity × probability, from 1 to 25, and the risk policy (§6.1) says which
scores are acceptable.

A risk writes no links: requirements mitigate it.

### 4.4 test

| Field             | Type                       | Notes                                        |
| ----------------- | -------------------------- | -------------------------------------------- |
| `id`              | id, required               |                                              |
| `title`           | non-empty string, required |                                              |
| `method`          | `automated` \| `manual`    | `automated` when absent: run by CI           |
| `equipment`       | list of strings            | what a manual test needs on the bench        |
| `expected`        | string                     | the expected result, one line                |
| `steps`           | list of steps              | each `{ action: string, expected?: string }` |
| `links.verifies`  | list of requirement ids    |                                              |
| `links.validates` | list of need ids           |                                              |
| `external_id`     | string                     |                                              |

A step MAY name the requirements it checks, by id, in its `action` or
`expected`. Every requirement a step names MUST also be listed in
`links.verifies` (problem `step-not-verified`): `verifies` stays the total.

### 4.5 procedure

A standard operating procedure.

| Field         | Type                       | Notes                |
| ------------- | -------------------------- | -------------------- |
| `id`          | id, required               |                      |
| `title`       | non-empty string, required |                      |
| `purpose`     | string                     | one or two sentences |
| `rules`       | list of rules              | see §7               |
| `external_id` | string                     |                      |

### 4.6 soup

Software of unknown provenance, or any third-party component (IEC 62304
§8.1.2). The title is its name.

| Field         | Type                       | Notes                                      |
| ------------- | -------------------------- | ------------------------------------------ |
| `id`          | id, required               |                                            |
| `title`       | non-empty string, required | the component's name                       |
| `version`     | string                     | like `4.17.21`                             |
| `license`     | string                     | like `MIT`                                 |
| `supplier`    | string                     |                                            |
| `purl`        | string                     | package URL, like `pkg:npm/lodash@4.17.21` |
| `origin`      | `sbom` \| `manual`         | found in an SBOM, or added by a person     |
| `risk`        | string                     | why it is safe enough here                 |
| `usage`       | string                     | what it is used for                        |
| `external_id` | string                     |                                            |

## 5. Links

A link is written once, in the record on its `from` side, under `links:`, as
a list of ids. The other direction is derived, never written.

| Link           | Written in  | Points to   | Derived inverse   |
| -------------- | ----------- | ----------- | ----------------- |
| `satisfies`    | requirement | need        | `satisfied_by`    |
| `validates`    | test        | need        | `validated_by`    |
| `verifies`     | test        | requirement | `verified_by`     |
| `mitigates`    | requirement | risk        | `mitigated_by`    |
| `derives_from` | requirement | requirement | `decomposed_into` |

Rules:

- A link type written in a kind that does not own it is an unknown field
  (§2), and the message says where to write it instead.
- A link to an id no record has is `unknown-reference`. When a file with
  that id exists but cannot be read, the problem points at that file.
- A link to a record of the wrong kind is `forbidden-link`: a test that
  "verifies" a need, for instance.
- Both block (`- REQ-001`) and flow (`[REQ-001, REQ-002]`) lists are allowed.

## 6. traca.yml

`traca.yml`, at the root of the `qms/` folder, holds the project's settings.
Every key is optional; a missing or empty file is valid. Keys are snake_case
and strict: an unknown key is an error.

```yaml
project: Oxy home oxygen monitor
safety_class: B # IEC 62304
device_class: IIa
risk_policy:
  acceptable_up_to: 4
  alarp_up_to: 9
```

| Key                      | Type                           | Notes                                                  |
| ------------------------ | ------------------------------ | ------------------------------------------------------ |
| `project`                | string                         | the project's name                                     |
| `safety_class`           | `A` \| `B` \| `C`              | IEC 62304 software safety class                        |
| `safety_class_rationale` | string                         | why; a comment on the `safety_class:` line also counts |
| `device_class`           | `I` \| `IIa` \| `IIb` \| `III` | device class                                           |
| `device_class_rationale` | string                         | why; a comment on the `device_class:` line also counts |
| `risk_policy`            | mapping                        | §6.1                                                   |
| `prefixes`               | mapping                        | §6.2                                                   |
| `levels`                 | list                           | §6.3                                                   |
| `technical_files`        | list                           | §6.4                                                   |
| `quality_system`         | mapping                        | §6.5                                                   |

### 6.1 risk_policy

| Key                | Type                   |
| ------------------ | ---------------------- |
| `acceptable_up_to` | integer 1–25, required |
| `alarp_up_to`      | integer 1–25, required |

`acceptable_up_to` MUST NOT be above `alarp_up_to`. A score up to
`acceptable_up_to` is acceptable; up to `alarp_up_to`, it is to be reduced as
far as possible (ALARP); above, unacceptable. Without a policy, tools use 4
and 9.

### 6.2 prefixes

One optional key per kind (`need`, `requirement`, `risk`, `test`,
`procedure`, `soup`), each a prefix matching `^[A-Z][A-Z0-9]*$`. Two kinds
MUST NOT share a prefix.

```yaml
prefixes:
  requirement: SRS
```

### 6.3 levels

Requirements MAY be split into levels, a system level decomposed into
software and hardware ones for instance. Without `levels`, there is one level
with the requirement prefix, in `requirements/`.

```yaml
levels:
  - name: System requirements
    prefix: SYS
    folder: requirements/system
  - name: Software requirements
    prefix: SW
    folder: requirements/software
    parent: SYS
```

| Key      | Type                    | Notes                                         |
| -------- | ----------------------- | --------------------------------------------- |
| `name`   | string, 1–60 characters | required                                      |
| `prefix` | prefix                  | required, unique among levels and other kinds |
| `folder` | path                    | required, `requirements` or below, lower case |
| `parent` | prefix                  | another level's prefix, not its own           |

The list MUST NOT be empty. A requirement of a level sits under its
`folder` and links to its parent level with `derives_from`.

### 6.4 technical_files

Submissions in progress, each made of a released version of the records.
Tools that do not prepare submissions MAY ignore this key, but MUST accept it.

| Key         | Type                          | Notes                                                                       |
| ----------- | ----------------------------- | --------------------------------------------------------------------------- |
| `name`      | string, 1–60 characters       | required; unique once lower-cased and reduced to letters, digits and dashes |
| `framework` | `mdr` \| `fda` \| `iec-62304` | required                                                                    |
| `version`   | string                        | required: the Git tag of that version                                       |
| `variant`   | string                        | the branch it was released from                                             |

### 6.5 quality_system

When some records are kept in another quality system.

| Key     | Type                    | Notes                                                                        |
| ------- | ----------------------- | ---------------------------------------------------------------------------- |
| `name`  | string, 1–60 characters | required                                                                     |
| `holds` | list                    | of `requirements`, `risks`, `tests`, `procedures`, `deviations`, `documents` |
| `capa`  | URL                     | the address of the CAPA tool                                                 |

## 7. Procedure rules

A procedure's `rules:` list says what the procedure asks for. Each entry is
either a rule from the catalog below, with its settings, or a `check:`, one
sentence a person confirms.

```yaml
rules:
  - rule: reviewed-before-merge
    branches: [main, release/*]
    approvals: 1
  - rule: tests-pass-before-merge
  - check: A design review is held before each release.
    source: QP-007 §4.2
```

| Rule                            | Settings                | Clause           | Says                                                              |
| ------------------------------- | ----------------------- | ---------------- | ----------------------------------------------------------------- |
| `reviewed-before-merge`         | `branches`, `approvals` | IEC 62304 §5.5.3 | a pull request is approved by someone other than its author       |
| `names-approved-requirement`    | `branches`              | IEC 62304 §5.1.1 | a pull request names at least one approved requirement            |
| `tests-pass-before-merge`       | `branches`              | IEC 62304 §5.6.7 | tests pass on a pull request's last commit before it is merged    |
| `requirement-approved-first`    | `branches`              | IEC 62304 §5.2.6 | a requirement is approved before code implementing it is merged   |
| `risk-review-on-control-change` | none                    | IEC 62304 §7.4   | a change to a control measure is followed by a review of the risk |
| `soup-assessed`                 | none                    | IEC 62304 §8.1.2 | every new dependency has a SOUP record                            |
| `release-signed`                | `tags`                  | IEC 62304 §5.8   | every release tag has a signed released version                   |
| `issue-analysed-in-time`        | `issues`, `days`        | ISO 13485 §8.3   | an issue of these types is analysed within the days               |
| `issue-closed-by-another`       | `issues`                | ISO 13485 §8.3   | an issue is closed by someone other than who opened it            |

The clause is the one the rule most often answers, for the reader who looks
it up; `ruleSentence` in `@traca/qms` says each rule, with its settings, as
one plain sentence.

| Setting     | Type                                                       | Default                |
| ----------- | ---------------------------------------------------------- | ---------------------- |
| `branches`  | non-empty list of names or patterns (`*` matches anything) | `[main]`               |
| `approvals` | integer 1–5                                                | `1`                    |
| `tags`      | pattern                                                    | `v*`                   |
| `issues`    | non-empty list of issue types or labels                    | `[Non-conformity, NC]` |
| `days`      | integer 1–365                                              | `30`                   |

- A rule takes only the settings listed for it; any other key is an error.
- Every entry MAY carry `source`: where the rule was read, when the
  procedure's text is kept elsewhere.
- A `check:` entry takes only `check` and `source`.
- The format says how a rule is written. Whether a repository follows it is
  for the tool that reads it; the `traca` command line does not check rules.

## 8. Code annotations and test names

Code and tests name the records they implement and verify. Tools look for
them in the repository's files, outside the `qms/` folder.

Files read:

- Not under the `qms/` folder.
- Not documentation: files ending in `.md`, `.markdown`, `.mdx`, `.txt`,
  `.rst` or `.adoc` are skipped, so a README quoting an annotation as an
  example is not one.
- Not dependencies or build output: any path through `node_modules`, `.git`,
  `vendor`, `dist`, `build`, `out`, `.next`, `coverage`, `target`, `.venv`,
  `venv` or `__pycache__` is skipped.

A file is a **test file** when its path matches:

```
(^|/)(tests?|__tests__|specs?)/[^/]+\.\w+$
| [._-](test|spec)\.\w+$
| (^|/)test_[^/]+\.py$
| Tests?\.(java|kt|cs|swift)$
```

(case-insensitive). Everything else read is code.

### 8.1 Annotations

```
@req ID[, ID…]      a requirement (any level's prefix)
@risk ID[, ID…]     a risk
```

The `@` MUST NOT follow a letter, a digit, `_` or `@`, and the ids follow on
the same line, separated by commas. An id that is not of the annotation's
kind is ignored. In code an annotation means the code **implements** the
record; in a test file, that the test **verifies** it.

```python
# @req REQ-002
def should_alarm(readings): ...
```

### 8.2 Test names

In test files, these also mean **verifies**:

- a function named `test_PREFIX_NUMBER`, possibly followed by `_` and more:
  `def test_REQ_002_alarm_after_ten_seconds():`;
- any id in the title of `it(…)`, `test(…)` or `describe(…)` (and their
  `.only`, `.each` and similar chains):
  `it("REQ-002 sounds within 2 s", …)`.

An annotation and a test name on the same line, for the same id, count once.

## 9. Commit trailers

A commit message says which records the commit implements or verifies, in
trailer lines:

```
fix(alarm): hold the alarm for 10 s

Implements: REQ-002
Verifies: REQ-002, REQ-003
```

- A trailer is a line `Key: value`, with any leading whitespace. The keys
  `Implements` and `Verifies` are read, case-insensitive; other keys are not
  links.
- The value holds one or more ids (§3.1), separated by commas or spaces.
- Lines inside fenced code blocks (` ``` ` or `~~~`) are skipped.
- A tool SHOULD read trailers anywhere in the message, not only in the final
  paragraph, as people write them where they fit.

The same rules apply to the body of a pull request.

### 9.1 Follow-up commits

History is not rewritten to add a forgotten trailer. A **follow-up commit**
traces earlier commits instead: it changes no file, names each commit it
traces by its SHA (7 characters or more) anywhere in its message, and
carries the trailers those commits should have had.

```
chore: trace 1a2b3c4

Implements: REQ-002
```

```
git commit --allow-empty -m "chore: trace 1a2b3c4" -m "Implements: REQ-002"
```

- Only a commit that changes no file traces the commits it names; a commit
  that changes code and mentions an older one in passing does not.
- It traces only commits older than itself.
- A commit traced this way keeps its missing trailer on record, as traced
  later; it is no longer a gap. A trailer that cited an id no record has is
  settled the same way.

## 10. The trace and its gaps

This section is informative: it says what the reference command line
reports with `traca trace`, so that tools reading the format agree on what a
gap is.

| Gap                      | When                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `untested`               | a requirement no test `verifies`, that no requirement `derives_from`, and whose `verification` is neither `inspection` nor `analysis`                          |
| `need-not-validated`     | a need no test `validates`, with no `validation`                                                                                                               |
| `risk-not-reduced`       | a risk whose score (before control, else after) is above `acceptable_up_to` and that no requirement `mitigates`                                                |
| `control-not-verified`   | a requirement that `mitigates` a risk, which no test `verifies`                                                                                                |
| `dangling-link`          | an `unknown-reference` or `forbidden-link` problem                                                                                                             |
| `unknown-id-in-code`     | an annotation or test name (§8) cites an id no record has                                                                                                      |
| `unknown-id-in-commit`   | a trailer (§9) cites an id no record has, and no follow-up commit (§9.1) traced that commit since                                                              |
| `commit-without-trailer` | a non-merge commit with no trailer changes code in behaviour (below) where an annotation or test name is, or adds one, and no follow-up commit traced it since |

A requirement decomposed into others is verified through them: their own
gaps are counted on them. A risk with no estimate is not a gap yet.

The reference command line counts requirements two ways: **tested**, by a
test or through the requirements derived from them, and **verified**, which
also counts `verification: inspection` or `analysis`. Only the second rule
decides the `untested` gap.

**Changes in behaviour.** When a tool reads what a commit changed, a block
of changes whose removed and added code are the same once comments, blank
lines and spacing are set aside changes no behaviour, and needs no trailer.
Comments are `//`, `/* … */` and lines starting with `*`; in files ending
in `.py`, `.rb`, `.sh`, `.yml`, `.toml`, `.r`, `.pl`, `.ps1`, `.cmake` and in
`Makefile` and `Dockerfile`, also `#`. A tool that does not read the diff
counts every change to such a file.

**What a commit likely did.** For a commit without a trailer, a tool MAY
suggest the items it most likely implements or verifies, never as a link:
the ids its own changes newly cite, else the annotation right above each
block of code it changed (not in tests), else the one requirement the files
it changed implement, when there is only one. When there is exactly one
item, the gap carries the follow-up commit (§9.1) that settles it.

## 11. Problems

A problem is what a tool reports when a file does not follow this format:
`{ code, path, line, message }`, where `path` is relative to the `qms/`
folder and `line` is 1-based in the whole file.

| Code                   | Meaning                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `missing-front-matter` | the file does not start with a `---` block                                                  |
| `invalid-yaml`         | the front matter is not valid YAML, or a key is written twice                               |
| `invalid-field`        | a field has the wrong type or value, or a setting is inconsistent                           |
| `unknown-field`        | a field the kind does not have                                                              |
| `unknown-kind`         | neither the id's prefix nor the folder tells the kind                                       |
| `misplaced-file`       | the record is outside its kind's (or level's) folder, or the file is not named after the id |
| `unknown-prefix`       | the id's prefix is not the prefix of the folder's kind                                      |
| `duplicate-id`         | two records share an id                                                                     |
| `unknown-reference`    | a link to an id no record has                                                               |
| `forbidden-link`       | a link to a record of the wrong kind                                                        |
| `step-not-verified`    | a test step names a requirement the test does not `verify`                                  |

Messages are for people: they say what to change, in plain words. Their
wording is not part of the format.

## 12. Versions

This is version 0.1. Until 1.0, a minor version MAY add or change fields;
each version lists its changes here. A tool SHOULD say which version it
reads.

Changes to this text within 0.1, none of which changes how a file is
written:

- §7 gives the clause each rule answers.
- §9.1 describes follow-up commits.
- §10 leaves out of `commit-without-trailer` the commits that changed only
  comments or that a follow-up commit traced, and out of
  `unknown-id-in-commit` those a follow-up commit settled; it describes the
  suggestion of what a commit likely did, and the two counts of
  requirements.
