# Contributing

Thank you for helping. Issues and pull requests are welcome, especially:

- a case where `traca check` or `traca trace` is wrong about a real folder;
- a place where the [specification](spec/qms-format-0.1.md) is unclear, or
  disagrees with the `@traca/qms` package;
- support for how another language or test framework names its tests.

## Develop

Node.js 22 or later, and pnpm.

```sh
pnpm install
pnpm check        # build, typecheck, lint, format check and tests
pnpm test         # the tests alone (Vitest)
pnpm traca trace examples
```

- `packages/qms`: the parser and tracer. Pure functions, no file system, no
  network; every rule of the spec is tested here.
- `packages/cli`: the `traca` command, which reads files and Git and prints.
- `spec/`: the format. A change to what the parser accepts changes the spec
  in the same pull request.

## Rules

- Keep the parser pure and offline: the command line is the only part that
  touches the disk, and `traca evidence` the only one that uses the network.
- A false link is worse than a missing one: when unsure whether text names a
  record, do not count it.
- Messages say what to change, in plain words, with the file and line.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org):
  `type(scope): summary`, like `fix(cli): read trailers of merge commits`.
- Examples and test fixtures use fictional projects and people only.

By contributing, you agree that your contribution is licensed under the
Apache License 2.0, as section 5 of the license says.
