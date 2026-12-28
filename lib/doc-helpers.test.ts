// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertStringIncludes } from "@std/assert";
import {
	renderApi,
	renderSplit,
	renderSymbol,
	renderToc,
	renderType,
	slug,
	splitFileName,
} from "./doc-helpers.ts";
import type { DocSymbol } from "./types.ts";

function sym(name: string, decl: any): DocSymbol {
	return { name, declarations: [decl] } as DocSymbol;
}

Deno.test("renderType: uses repr when present", () => {
	assertEquals(renderType({ repr: "string", kind: "keyword" }), "string");
});

Deno.test("renderType: typeRef keeps its type arguments", () => {
	const t = {
		repr: "Promise",
		kind: "typeRef",
		value: {
			typeName: "Promise",
			typeParams: [{
				repr: "Result",
				kind: "typeRef",
				value: { typeName: "Result" },
			}],
		},
	};
	assertEquals(renderType(t), "Promise<Result>");
});

Deno.test("renderType: rebuilds array and union without repr", () => {
	const array = {
		kind: "array",
		value: { repr: "ParsedData", kind: "typeRef" },
	};
	assertEquals(renderType(array), "ParsedData[]");
	const union = {
		kind: "union",
		value: [{ repr: "string" }, { repr: "number" }],
	};
	assertEquals(renderType(union), "string | number");
});

Deno.test("function: doc, custom tag, signature", () => {
	const md = renderSymbol(sym("findHit", {
		kind: "function",
		jsDoc: {
			doc: "Find a hit.",
			tags: [
				{ kind: "unsupported", value: "@intent Keep the match pure." },
				{ kind: "unsupported", value: "@ai Do not guess." },
			],
		},
		def: {
			params: [
				{
					kind: "identifier",
					name: "jobs",
					tsType: { kind: "array", value: { repr: "ParsedData" } },
				},
				{
					kind: "identifier",
					name: "window",
					optional: true,
					tsType: { repr: "number" },
				},
			],
			returnType: { repr: "DuplicateHit[]" },
		},
	}));

	assertStringIncludes(md, "### findHit (function)");
	assertStringIncludes(md, "Find a hit.");
	assertStringIncludes(md, "- **@intent** – Keep the match pure.");
	assertStringIncludes(md, "- **@ai** – Do not guess.");
	assertStringIncludes(
		md,
		"function findHit(jobs: ParsedData[], window?: number): DuplicateHit[]",
	);
});

Deno.test("class: header, properties, methods", () => {
	const md = renderSymbol(sym("Worker", {
		kind: "class",
		jsDoc: { doc: "Does work." },
		def: {
			isAbstract: true,
			extends: "Base",
			properties: [
				{
					name: "count",
					tsType: { repr: "number" },
					jsDoc: { doc: "How many." },
				},
			],
			methods: [
				{
					name: "run",
					functionDef: {
						params: [{
							kind: "identifier",
							name: "x",
							tsType: { repr: "number" },
						}],
						returnType: { repr: "Promise<boolean>" },
					},
					jsDoc: { doc: "Runs once." },
				},
			],
		},
	}));

	assertStringIncludes(md, "### Worker (class)");
	assertStringIncludes(md, "abstract class Worker extends Base");
	assertStringIncludes(md, "- **count**: `number` – How many.");
	assertStringIncludes(
		md,
		"- **run(x: number): Promise<boolean>** – Runs once.",
	);
});

Deno.test("type alias and variable", () => {
	const alias = renderSymbol(sym("Mode", {
		kind: "typeAlias",
		def: { tsType: { repr: '"copy" | "move"' } },
	}));
	assertStringIncludes(alias, 'type Mode = "copy" | "move";');

	const variable = renderSymbol(sym("WINDOW", {
		kind: "variable",
		def: { kind: "const", tsType: { repr: "number" } },
	}));
	assertStringIncludes(variable, "const WINDOW: number");
});

Deno.test("standard tag with doc and empty tag", () => {
	const md = renderSymbol(sym("Thing", {
		kind: "function",
		jsDoc: {
			tags: [
				{ kind: "param", name: "x", doc: "The input." },
				{ kind: "see" },
			],
		},
		def: { params: [] },
	}));
	assertStringIncludes(md, "- **@param x** – The input.");
	assertStringIncludes(md, "- **@see**\n");
});

Deno.test("renderApi: filters files, sorts, skips global block", () => {
	const doc = {
		version: 1,
		nodes: {
			"file:///p/src/b.ts": {
				symbols: [
					sym("zeta", { kind: "variable", def: { kind: "const" } }),
					sym("global", {
						kind: "namespace",
						def: { elements: [{ name: "G" }] },
					}),
					sym("alpha", { kind: "variable", def: { kind: "const" } }),
				],
			},
			"file:///p/src/a.test.ts": {
				symbols: [sym("ignored", { kind: "variable" })],
			},
			"file:///p/src/_meta/gen_docs.ts": {
				symbols: [sym("ignored", { kind: "variable" })],
			},
		},
	};

	const { markdown, count } = renderApi(doc as any, {
		include: (p) =>
			p.endsWith(".ts") && !p.includes("/_meta/") &&
			!p.includes(".test."),
		label: (url) => new URL(url).pathname.replace("/p/", ""),
	});

	assertEquals(count, 2);
	assertStringIncludes(markdown, "## src/b.ts");
	assertEquals(markdown.includes("a.test.ts"), false);
	assertEquals(markdown.includes("ignored"), false);
	assertEquals(markdown.includes("global"), false);
	const first = markdown.indexOf("### alpha");
	const second = markdown.indexOf("### zeta");
	assertEquals(first >= 0 && first < second, true);
	assertStringIncludes(markdown, "## Contents");
	assertStringIncludes(markdown, "- [src/b.ts](#srcbts)");
	assertStringIncludes(markdown, "  - [alpha (variable)](#alpha-variable)");
	assertEquals(markdown.includes("ignored"), false);
});

Deno.test("slug: lowercases and drops punctuation", () => {
	assertEquals(slug("lib/doc-helpers.ts"), "libdoc-helpersts");
	assertEquals(slug("renderApi (function)"), "renderapi-function");
	assertEquals(slug("snake_case & more"), "snake_case-more");
});

Deno.test("optional marks on params and properties", () => {
	const md = renderSymbol(sym("Thing", {
		kind: "class",
		def: {
			properties: [
				{
					name: "count",
					optional: true,
					readonly: true,
					tsType: { repr: "number" },
				},
			],
			methods: [
				{
					name: "run",
					functionDef: {
						params: [
							{
								kind: "identifier",
								name: "x",
								tsType: { repr: "number" },
							},
							{
								kind: "identifier",
								name: "y",
								optional: true,
								tsType: { repr: "string" },
							},
						],
					},
				},
			],
		},
	}));
	assertStringIncludes(md, "- **readonly count?**: `number`");
	assertStringIncludes(md, "- **run(x: number, y?: string)**");
});

Deno.test("property and method JsDoc tags", () => {
	const md = renderSymbol(sym("Thing", {
		kind: "class",
		def: {
			properties: [
				{
					name: "old",
					tsType: { repr: "number" },
					jsDoc: {
						tags: [{ kind: "deprecated", doc: "Use new." }],
					},
				},
			],
			methods: [
				{
					name: "run",
					jsDoc: {
						doc: "Run it.",
						tags: [
							{
								kind: "param",
								name: "x",
								doc: "input",
							},
							{ kind: "return", doc: "result" },
							{
								kind: "unsupported",
								value: "@intent Keep it pure.",
							},
						],
					},
					functionDef: { params: [] },
				},
			],
		},
	}));
	assertStringIncludes(
		md,
		"- **old**: `number`\n  - **@deprecated** – Use new.",
	);
	assertStringIncludes(
		md,
		"- **run()** – Run it.\n  - **@param x** – input",
	);
	assertStringIncludes(md, "  - **@return** – result");
	assertStringIncludes(md, "  - **@intent** – Keep it pure.");
});

Deno.test("enum members with docs and values", () => {
	const md = renderSymbol(sym("Color", {
		kind: "enum",
		jsDoc: { doc: "A color." },
		def: {
			members: [
				{ name: "Red", jsDoc: { doc: "Red." } },
				{
					name: "Blue",
					init: { repr: '"blue"' },
					jsDoc: { doc: "Blue." },
				},
			],
		},
	}));
	assertStringIncludes(md, "### Color (enum)");
	assertStringIncludes(md, "#### Members");
	assertStringIncludes(md, "Red.\n\n```ts\nRed\n```");
	assertStringIncludes(md, 'Blue.\n\n```ts\nBlue = "blue"\n```');
});

Deno.test("namespace renders its elements with docs", () => {
	const md = renderSymbol(sym("NS", {
		kind: "namespace",
		jsDoc: { doc: "A namespace." },
		def: {
			elements: [
				{
					name: "INNER",
					declarations: [{
						kind: "variable",
						jsDoc: { doc: "Inner value." },
						def: { kind: "const", tsType: { repr: "1" } },
					}],
				},
				{
					name: "inner",
					declarations: [{
						kind: "function",
						def: { params: [] },
					}],
				},
			],
		},
	}));
	assertStringIncludes(md, "### NS (namespace)");
	assertStringIncludes(md, "#### INNER (variable)");
	assertStringIncludes(md, "Inner value.");
	assertStringIncludes(md, "const INNER: 1");
	assertStringIncludes(md, "#### inner (function)");
});

Deno.test("overloaded function renders every declaration", () => {
	const md = renderSymbol({
		name: "over",
		declarations: [
			{
				kind: "function",
				jsDoc: { doc: "Overloaded." },
				def: {
					params: [{
						kind: "identifier",
						name: "x",
						tsType: { repr: "string" },
					}],
					returnType: { repr: "string" },
				},
			},
			{
				kind: "function",
				jsDoc: { doc: "Numeric overload." },
				def: {
					params: [{
						kind: "identifier",
						name: "x",
						tsType: { repr: "number" },
					}],
					returnType: { repr: "number" },
				},
			},
		],
	} as DocSymbol);
	assertStringIncludes(md, "function over(x: string): string");
	assertStringIncludes(md, "Numeric overload.");
	assertStringIncludes(md, "function over(x: number): number");
});

Deno.test("interface index signatures", () => {
	const md = renderSymbol(sym("Bag", {
		kind: "interface",
		def: {
			indexSignatures: [
				{
					params: [{
						kind: "identifier",
						name: "key",
						tsType: { repr: "string" },
					}],
					tsType: { repr: "number" },
				},
			],
		},
	}));
	assertStringIncludes(md, "#### Index signatures");
	assertStringIncludes(md, "- **[key: string]: number**");
});

Deno.test("renderToc: nests symbols and numbers duplicate anchors", () => {
	const md = renderToc([
		"## a.ts\n\n### run (function)\n\n### run (function)\n\n",
		"## b.ts\n\n### run (function)\n\n",
	]);
	assertEquals(
		md,
		"## Contents\n\n" +
			"- [a.ts](#ats)\n" +
			"  - [run (function)](#run-function)\n" +
			"  - [run (function)](#run-function-1)\n" +
			"- [b.ts](#bts)\n" +
			"  - [run (function)](#run-function-2)\n\n",
	);
	assertEquals(renderToc([]), "");
});

Deno.test("splitFileName: path becomes a file name, duplicates numbered", () => {
	assertEquals(splitFileName("lib/doc-helpers.ts"), "lib-doc-helpers.ts.md");
	const used = new Map<string, number>();
	assertEquals(splitFileName("a/b.ts", used), "a-b.ts.md");
	assertEquals(splitFileName("a/b.ts", used), "a-b.ts-1.md");
});

Deno.test("renderSplit: index links to per-file MD files", () => {
	const doc = {
		version: 1,
		nodes: {
			"file:///p/src/b.ts": {
				symbols: [
					sym("beta", { kind: "variable", def: { kind: "const" } }),
				],
			},
			"file:///p/src/a.ts": {
				symbols: [
					sym("alpha", { kind: "variable", def: { kind: "const" } }),
				],
			},
		},
	};
	const { index, files, count } = renderSplit(doc as any, {
		include: (p) => p.endsWith(".ts"),
		label: (url) => new URL(url).pathname.replace("/p/", ""),
	});

	assertEquals(count, 2);
	assertEquals(files.map((f) => f.name), ["src-a.ts.md", "src-b.ts.md"]);
	assertEquals(index.includes("## Contents"), true);
	assertStringIncludes(index, "- [src/a.ts](src-a.ts.md)\n");
	assertStringIncludes(
		index,
		"  - [alpha (variable)](src-a.ts.md#alpha-variable)\n",
	);
	assertStringIncludes(index, "- [src/b.ts](src-b.ts.md)\n");
	assertStringIncludes(files[0].markdown, "## src/a.ts");
	assertStringIncludes(files[0].markdown, "### alpha (variable)");
	assertStringIncludes(files[1].markdown, "### beta (variable)");
	assertEquals(index.includes("### alpha"), false);
});

Deno.test("renderToc: nested symbols yes, generic sub-headings no", () => {
	const md = renderToc([
		"## a.ts\n\n### NS (namespace)\n\n#### INNER (variable)\n\n#### Props\n\n",
	]);
	assertStringIncludes(md, "  - [NS (namespace)](#ns-namespace)\n");
	assertStringIncludes(md, "    - [INNER (variable)](#inner-variable)\n");
	assertEquals(md.includes("Props"), false);
});
