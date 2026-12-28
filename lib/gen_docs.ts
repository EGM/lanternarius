// API docs generator. See README.md.
// Usage: deno task docs:md -- <srcDir> [outDir] [--split]
import { ensureDir } from "@std/fs";
import { fromFileUrl, relative, resolve } from "@std/path";
import { parseDoc, shouldInclude } from "./parse-helpers.ts";
import { renderApi, renderSplit } from "./doc-helpers.ts";

function displayPath(fileUrl: string): string {
	const filePath = fromFileUrl(fileUrl);
	const rel = relative(Deno.cwd(), filePath);
	return (rel.startsWith("..") ? filePath : rel).replace(/\\/g, "/");
}

export async function main() {
	const flags = Deno.args.filter((arg) => arg.startsWith("--"));
	const unknown = flags.filter((flag) => flag !== "--split");
	const [srcDir, outDir = "docs-md"] = Deno.args.filter((arg) =>
		!arg.startsWith("--")
	);
	if (!srcDir || unknown.length > 0) {
		if (unknown.length > 0) {
			console.error(`Unknown option: ${unknown.join(", ")}`);
		}
		console.error(
			"Usage: deno run --allow-read --allow-write --allow-run mod.ts <srcDir> [outDir] [--split]",
		);
		Deno.exit(1);
	}
	const split = flags.includes("--split");

	const cmd = new Deno.Command("deno", {
		args: ["doc", "--json", srcDir],
		stdin: "null",
		stdout: "piped",
		stderr: "inherit",
	});
	const { code, stdout } = await cmd.output();
	if (code !== 0) {
		console.error("deno doc failed");
		Deno.exit(1);
	}

	const doc = parseDoc(new TextDecoder().decode(stdout));
	const options = { include: shouldInclude, label: displayPath };

	await ensureDir(outDir);
	if (split) {
		const { index, files, count } = renderSplit(doc, options);
		const indexPath = resolve(outDir, "index.md");
		await Deno.writeTextFile(indexPath, index);
		for (const file of files) {
			await Deno.writeTextFile(resolve(outDir, file.name), file.markdown);
		}
		console.info(
			`${count} symbols written to ${indexPath} and ${files.length} files`,
		);
		return;
	}

	const { markdown, count } = renderApi(doc, options);
	const docPath = resolve(outDir, "API.md");
	await Deno.writeTextFile(docPath, markdown);
	console.info(`${count} symbols written to ${docPath}`);
}
