![Logo](Lanternarius.png)

# Lanternarius

Turns `deno doc --json <src>` output into one Markdown file.

## Use

Run it from the target project root, so `deno doc` uses that project's
config and imports:

```sh
deno run --allow-read --allow-write --allow-run ../lanternarius/mod.ts src docs-md
```

It writes `<outDir>/API.md` (default `docs-md/API.md`). Add `--split` to
write `<outDir>/index.md` instead: it holds the header and the table of
contents. Each source file goes to its own MD file, and the table of contents
links to those files.

```sh
deno run --allow-read --allow-write --allow-run mod.ts src docs-md --split
```

You can also run
the local task when the current project uses this project's imports:

```sh
deno task docs:md ../Nomencraft/src docs-md
```

## What it renders

- A table of contents after the header: files, then symbols under each file.
- Files as `## <path>`, symbols as `### <name> (<kind>)`.
- Classes and interfaces: declaration line, constructors, properties,
  methods, index signatures.
- Functions and variables: signature. Every overload is rendered.
- Enums: members with values and JsDoc.
- Namespaces: elements rendered as nested sections.
- Optional marks (`?`) on parameters and properties.
- JsDoc tags on symbols, constructors, properties and methods.
- Type aliases: `type Name = ...`.
- JSDoc text, standard tags (`@param`, `@see`, `@example`, ...) and custom
  tags (`@intent`, `@ai`, `@future`).
- Tests, benches and `declare global` blocks are skipped.

## Check

```sh
deno task check
```

Runs format, lint and the tests.

## Layout

- `mod.ts` — entry point: calls `lib/gen_docs.ts`.
- `lib/gen_docs.ts` — runs `deno doc`, writes `API.md`.
- `lib/parse-helpers.ts` — parse and filter doc JSON.
- `lib/doc-helpers.ts` — pure Markdown renderers and tests.
- `lib/types.ts` — the doc JSON shapes this tool reads.
