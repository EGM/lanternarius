// Renders `deno doc --json` data as Markdown. Pure functions only.
import type {
	DocDeclaration,
	DocDef,
	DocEnumMember,
	DocFileMap,
	DocFunction,
	DocIndexSignature,
	DocMethod,
	DocNode,
	DocParam,
	DocProp,
	DocProperty,
	DocSymbol,
	JsDoc,
	JsDocTag,
	TsType,
} from "./types.ts";

const CUSTOM_TAG = /^@([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/;

/** Render one type node. Uses `repr` when present, else rebuilds the text. */
export function renderType(t?: TsType): string {
	if (!t) return "";
	if (t.kind === "typeRef") {
		const name = t.value?.typeName ?? t.repr ?? "unknown";
		const args: TsType[] | undefined = t.value?.typeParams;
		return args?.length
			? `${name}<${args.map(renderType).join(", ")}>`
			: name;
	}
	if (t.repr) return t.repr;

	switch (t.kind) {
		case "keyword":
		case "literal":
		case "typeQuery":
			return String(t.value ?? "");
		case "array":
			return `${wrapType(renderType(t.value))}[]`;
		case "union":
			return t.value.map(renderType).join(" | ");
		case "intersection":
			return t.value.map(renderType).join(" & ");
		case "tuple":
			return `[${t.value.map(renderType).join(", ")}]`;
		case "typeOperator":
			return `${t.value?.operator} ${renderType(t.value?.tsType)}`;
		case "parenthesized":
			return `(${renderType(t.value)})`;
		case "rest":
			return `...${renderType(t.value)}`;
		case "optional":
			return `${renderType(t.value)}?`;
		case "this":
			return "this";
		case "infer":
			return `infer ${t.value?.typeParam?.name ?? "T"}`;
		case "indexedAccess":
			return `${renderType(t.value?.objType)}[${
				renderType(t.value?.indexType)
			}]`;
		case "fnOrConstructor": {
			const f = t.value ?? {};
			const params = (f.params ?? []).map(renderParam).join(", ");
			return `(${params}) => ${renderType(f.tsType)}`;
		}
		case "typeLiteral":
			return "{ ... }";
		default:
			return t.kind ?? "unknown";
	}
}

function wrapType(text: string): string {
	return / => | \| | & /.test(text) ? `(${text})` : text;
}

/** Render one parameter, including destructuring and defaults. */
export function renderParam(p: DocParam): string {
	const name = paramName(p);
	const mark = p.optional && p.kind !== "assign" ? "?" : "";
	const type = p.tsType ? `: ${renderType(p.tsType)}` : "";
	return `${name}${mark}${type}`;
}

function paramName(p: DocParam): string {
	switch (p.kind) {
		case "identifier":
			return p.name ?? "arg";
		case "assign":
			return `${
				p.left ? paramName(p.left) : (p.name ?? "arg")
			} = ${p.right}`;
		case "rest":
			return `...${p.arg ? paramName(p.arg) : "args"}`;
		case "array":
			return `[${
				(p.elements ?? []).map((el) => (el ? paramName(el) : "")).join(
					", ",
				)
			}]`;
		case "object":
			return `{ ${(p.props ?? []).map(propName).join(", ")} }`;
		default:
			return p.name ?? "arg";
	}
}

function propName(prop: DocProp): string {
	switch (prop.kind) {
		case "assign":
			return prop.value ? `${prop.key}: ${prop.value}` : prop.key ?? "";
		case "keyValue":
			return `${prop.key}: ${prop.arg ? paramName(prop.arg) : "value"}`;
		case "rest":
			return `...${prop.arg ? paramName(prop.arg) : "rest"}`;
		default:
			return prop.key ?? "";
	}
}

function codeBlock(text: string): string {
	return `\`\`\`ts\n${text}\n\`\`\`\n\n`;
}

function renderTag(tag: JsDocTag): string | null {
	if (tag.kind === "unsupported" && typeof tag.value === "string") {
		const match = CUSTOM_TAG.exec(tag.value.trim());
		if (!match) return null;
		const rest = (match[2] ?? "").trim();
		return rest ? `- **@${match[1]}** – ${rest}` : `- **@${match[1]}**`;
	}

	const label = tag.name ? `@${tag.kind} ${tag.name}` : `@${tag.kind}`;
	const text = String(tag.doc ?? tag.value ?? "").trim();
	if (!text) return `- **${label}**`;
	return `- **${label}** – ${text.replace(/\n/g, "\n  ")}`;
}

function renderTags(jsDoc?: JsDoc): string {
	const lines = (jsDoc?.tags ?? [])
		.map(renderTag)
		.filter((line): line is string => line !== null);
	if (lines.length === 0) return "";
	return `#### Tags\n\n${lines.join("\n")}\n\n`;
}

/** Render tags as an indented sub-list under a property or method bullet. */
function renderBulletTags(jsDoc?: JsDoc): string {
	return (jsDoc?.tags ?? [])
		.map(renderTag)
		.filter((line): line is string => line !== null)
		.map((line) => `\n  ${line}`)
		.join("");
}

function renderJsDoc(jsDoc?: JsDoc): string {
	const doc = jsDoc?.doc?.trim();
	const text = doc ? `${doc}\n\n` : "";
	return text + renderTags(jsDoc);
}

function renderFunction(name: string, def?: DocDef): string {
	const params = (def?.params ?? []).map(renderParam).join(", ");
	const ret = def?.returnType ? `: ${renderType(def.returnType)}` : "";
	return codeBlock(`function ${name}(${params})${ret}`);
}

function renderConstructors(name: string, def?: DocDef): string {
	const ctors = def?.constructors ?? [];
	if (ctors.length === 0) return "";
	const parts = ctors.map((ctor: DocFunction) => {
		const params = (ctor.params ?? []).map(renderParam).join(", ");
		return renderJsDoc(ctor.jsDoc) + codeBlock(`new ${name}(${params})`);
	});
	return `#### Constructors\n\n${parts.join("")}`;
}

function renderProperties(def?: DocDef): string {
	const props = def?.properties ?? [];
	if (props.length === 0) return "";
	const lines = props.map((prop: DocProperty) => {
		const type = prop.tsType ? `: \`${renderType(prop.tsType)}\`` : "";
		const doc = prop.jsDoc?.doc?.trim();
		const tail = doc ? ` – ${doc.replace(/\n/g, " ")}` : "";
		const prefix = prop.readonly ? "readonly " : "";
		const mark = prop.optional ? "?" : "";
		return `- **${prefix}${prop.name}${mark}**${type}${tail}${
			renderBulletTags(prop.jsDoc)
		}`;
	});
	return `#### Properties\n\n${lines.join("\n")}\n\n`;
}

function renderMethods(def?: DocDef): string {
	const methods = def?.methods ?? [];
	if (methods.length === 0) return "";
	const lines = methods.map((method: DocMethod) => {
		const fn = method.functionDef;
		const params = (fn?.params ?? []).map(renderParam).join(", ");
		const ret = fn?.returnType ? `: ${renderType(fn.returnType)}` : "";
		const doc = method.jsDoc?.doc?.trim() ?? fn?.jsDoc?.doc?.trim();
		const tail = doc ? ` – ${doc.replace(/\n/g, " ")}` : "";
		const tags = method.jsDoc?.tags?.length
			? { tags: method.jsDoc.tags }
			: fn?.jsDoc;
		return `- **${method.name}(${params})${ret}**${tail}${
			renderBulletTags(tags)
		}`;
	});
	return `#### Methods\n\n${lines.join("\n")}\n\n`;
}

function renderIndexSignatures(def?: DocDef): string {
	const sigs = def?.indexSignatures ?? [];
	if (sigs.length === 0) return "";
	const lines = sigs.map((sig: DocIndexSignature) => {
		const params = (sig.params ?? []).map(renderParam).join(", ");
		const prefix = sig.readonly ? "readonly " : "";
		const doc = sig.jsDoc?.doc?.trim();
		const tail = doc ? ` – ${doc.replace(/\n/g, " ")}` : "";
		return `- **${prefix}[${params}]: ${renderType(sig.tsType)}**${tail}${
			renderBulletTags(sig.jsDoc)
		}`;
	});
	return `#### Index signatures\n\n${lines.join("\n")}\n\n`;
}

function renderEnumMembers(members: DocEnumMember[]): string {
	if (members.length === 0) return "";
	const parts = members.map((member: DocEnumMember) => {
		const init = member.init
			? ` = ${member.init.repr ?? renderType(member.init)}`
			: "";
		return renderJsDoc(member.jsDoc) + codeBlock(`${member.name}${init}`);
	});
	return `#### Members\n\n${parts.join("")}`;
}

function renderClassish(symbol: DocSymbol, decl: DocDeclaration): string {
	const def = decl.def;
	const kind = decl.kind === "interface" ? "interface" : "class";
	const abs = def?.isAbstract ? "abstract " : "";
	const params = def?.typeParams?.length
		? `<${def.typeParams.map((t) => t.name).join(", ")}>`
		: "";
	const ext = def?.extends ? ` extends ${def.extends}` : "";
	const impl = def?.implements?.length
		? ` implements ${def.implements.map((i) => i.repr).join(", ")}`
		: "";
	return codeBlock(`${abs}${kind} ${symbol.name}${params}${ext}${impl}`) +
		renderConstructors(symbol.name, def) +
		renderProperties(def) +
		renderMethods(def) +
		renderIndexSignatures(def);
}

/** Render one declaration body of a symbol. */
function renderDeclarationBody(
	symbol: DocSymbol,
	decl: DocDeclaration,
	kind: string,
	level: number,
): string {
	switch (kind) {
		case "class":
		case "interface":
			return renderClassish(symbol, decl);
		case "function":
			return renderFunction(symbol.name, decl.def);
		case "typeAlias":
			return codeBlock(
				`type ${symbol.name} = ${renderType(decl.def?.tsType)};`,
			);
		case "variable": {
			const keyword = decl.def?.kind ?? "const";
			const type = decl.def?.tsType
				? `: ${renderType(decl.def.tsType)}`
				: "";
			return codeBlock(`${keyword} ${symbol.name}${type}`);
		}
		case "enum":
			return renderEnumMembers(decl.def?.members ?? []);
		case "namespace": {
			const elements = decl.def?.elements ?? [];
			return elements.map((el) => renderSymbol(el, level + 1)).join("");
		}
		default:
			return "";
	}
}

/** Render one symbol as a Markdown section, one block per declaration. */
export function renderSymbol(symbol: DocSymbol, level = 3): string {
	const decls = symbol.declarations ?? [];
	if (decls.length === 0) return "";
	const kind = decls[0].kind ?? "unknown";

	let out = `${"#".repeat(level)} ${symbol.name} (${kind})\n\n`;
	for (const decl of decls) {
		out += renderJsDoc(decl.jsDoc);
		out += renderDeclarationBody(symbol, decl, kind, level);
	}
	return out;
}

function visible(symbol: DocSymbol): boolean {
	if (!symbol.declarations?.length) return false;
	// Skip `declare global` blocks (test helpers).
	if (symbol.name === "global") return false;
	return true;
}

/** Render one source file as a Markdown section. */
export function renderFile(label: string, node: DocNode): string {
	const symbols = (node.symbols ?? [])
		.filter(visible)
		.sort((a, b) => a.name.localeCompare(b.name));
	if (symbols.length === 0 && !node.module_doc?.doc) return "";

	let out = `## ${label}\n\n`;
	if (node.module_doc) out += renderJsDoc(node.module_doc);
	for (const symbol of symbols) {
		out += renderSymbol(symbol);
	}
	return out;
}

/** Make a GitHub-style heading anchor from heading text. */
export function slug(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\w\s-]/g, "")
		.trim()
		.replace(/\s+/g, "-");
}

/**
 * Build a table of contents from `## ` file and `### ` symbol headings
 * in the given sections. Duplicate anchors get a `-1`, `-2` suffix, the
 * same way GitHub does it.
 */
export function renderToc(sections: string[], hrefs?: string[]): string {
	const seen = new Map<string, number>();
	const lines: string[] = [];
	sections.forEach((section, index) => {
		// Each split file is its own page, so anchors restart per file.
		if (hrefs) seen.clear();
		const href = hrefs?.[index];
		for (const line of section.split("\n")) {
			const match = /^(#{2,4}) (.+)$/.exec(line);
			if (!match) continue;
			const title = match[2].trim();
			// Keep nested symbol headings (namespace elements), but skip
			// generic sub-headings like Properties, Methods or Tags.
			if (match[1].length === 4 && !/\(\w+\)$/.test(title)) continue;
			const base = slug(title);
			const n = seen.get(base) ?? 0;
			seen.set(base, n + 1);
			const anchor = n === 0 ? base : `${base}-${n}`;
			const indent = "  ".repeat(match[1].length - 2);
			const target = href
				? (match[1].length === 2 ? href : `${href}#${anchor}`)
				: `#${anchor}`;
			lines.push(`${indent}- [${title}](${target})`);
		}
	});
	if (lines.length === 0) return "";
	return `## Contents\n\n${lines.join("\n")}\n\n`;
}

/** Header written at the top of the API document. */
const HEADER = "# API\n\n" +
	"Generated by Lanternarius (`deno task docs:md`). Do not edit this file by hand.\n\n";

/** Markdown file name for one source file in split mode. */
export function splitFileName(
	label: string,
	used?: Map<string, number>,
): string {
	const base = label.replace(/[\\/:]+/g, "-").replace(/^[-.]+/, "") + ".md";
	if (!used) return base;
	const n = used.get(base) ?? 0;
	used.set(base, n + 1);
	return n === 0 ? base : base.replace(/\.md$/, `-${n}.md`);
}

/** Render the whole API document from parsed doc JSON. */

/**
 * @name renderApi
 * @function
 * @param {DocFileMap} doc
 * @param {{
		include: (filePath: string) => boolean;
		label: (filePath: string) => string;
	}} options
 * @returns {{ markdown: string; count: number }}
 * @access public
 * @description Render the whole API document from parsed doc JSON.
 */
export function renderApi(
	doc: DocFileMap,
	options: {
		include: (filePath: string) => boolean;
		label: (filePath: string) => string;
	},
): { markdown: string; count: number } {
	const { entries, count } = collectSections(doc, options);
	const sections = entries.map((entry) => entry.section);
	const markdown = HEADER + renderToc(sections) + sections.join("");
	return { markdown, count };
}

/** Render one Markdown file per source file, plus an index with the TOC. */
export function renderSplit(
	doc: DocFileMap,
	options: {
		include: (filePath: string) => boolean;
		label: (filePath: string) => string;
	},
): {
	index: string;
	files: { name: string; markdown: string }[];
	count: number;
} {
	const { entries, count } = collectSections(doc, options);
	const used = new Map<string, number>();
	const files = entries.map((entry) => ({
		name: splitFileName(entry.label, used),
		markdown: entry.section,
	}));
	const sections = entries.map((entry) => entry.section);
	const index = HEADER + renderToc(sections, files.map((f) => f.name));
	return { index, files, count };
}

/** Filter and render each source file of the doc JSON. */
function collectSections(
	doc: DocFileMap,
	options: {
		include: (filePath: string) => boolean;
		label: (filePath: string) => string;
	},
): { entries: { label: string; section: string }[]; count: number } {
	const fileUrls = Object.keys(doc.nodes)
		.filter((fileUrl) => {
			try {
				return options.include(new URL(fileUrl).pathname);
			} catch {
				return false;
			}
		})
		.sort();

	const entries: { label: string; section: string }[] = [];
	let count = 0;
	for (const fileUrl of fileUrls) {
		const node = doc.nodes[fileUrl];
		const label = options.label(fileUrl);
		const section = renderFile(label, node);
		if (!section) continue;
		entries.push({ label, section });
		count += (node.symbols ?? []).filter(visible).length;
	}
	return { entries, count };
}
