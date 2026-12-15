# @traca/qms

Parse, validate and trace a `qms/` folder written in the
[qms/ format 0.1](../../spec/qms-format-0.1.md). Pure functions: no file
system, no network. Pass it the files, get back the records, the problems
and the trace.

```ts
import { fileReferences, prefixesOf, trace, validateTree } from "@traca/qms";

// Paths relative to the qms/ folder.
const tree = validateTree([
  { path: "traca.yml", text: "project: Oxy\n" },
  {
    path: "requirements/REQ-001.md",
    text: "---\nid: REQ-001\ntitle: Show it\n---\n",
  },
]);
tree.problems; // [{ code, path, line, message }]

const prefixes = prefixesOf(tree.config.data);
const references = fileReferences("src/show.ts", "// @req REQ-001\n", prefixes);
const result = trace({ tree, prefixes, references });
result.gaps; // [{ kind: "untested", id: "REQ-001", path: "requirements/REQ-001.md" }]
```

The main entry points:

| Function                                         | Does                                                           |
| ------------------------------------------------ | -------------------------------------------------------------- |
| `validateTree(files)`                            | reads `traca.yml` and every record; returns items and problems |
| `parseItem(path, text)`                          | one record                                                     |
| `serializeItem(item)`                            | writes it back, unchanged bytes kept, comments kept on edit    |
| `parseConfig(text)`                              | `traca.yml`                                                    |
| `linksOf(items)`                                 | the links as written; `inverseLinks` for the other direction   |
| `findReferences(text, opts)`                     | ids in a commit message, code or test file                     |
| `fileReferences(path, text)`                     | annotations and test names in one file                         |
| `trailersOf(message)`                            | `Implements:` / `Verifies:` trailers of a commit               |
| `trace({ tree, prefixes, references, commits })` | the matrix rows and every gap                                  |
| `traceCode(input)`                               | what the code and commits say: follow-ups, likely items        |
| `parseChanges(gitShowOutput, wanted)`            | the lines a commit added and removed, for `trace({ diffs })`   |
| `untestedIds(requirements, links)`               | requirements with no test, decomposed ones left out            |
| `ruleSentence(entry)`                            | a procedure rule as one plain sentence                         |

Apache-2.0.
