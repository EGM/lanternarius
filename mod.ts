// Entry point. All code lives in lib/.
import { main } from "./lib/gen_docs.ts";

export { main };

if (import.meta.main) {
	await main();
}
