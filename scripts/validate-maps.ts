/** Usage: npm run validate:maps [-- directory]. Exits 1 if any map fails, or if there was nothing to check. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prettifyError, ZodError } from "zod";
import { loadMap } from "../src/core/map/loader";
import { validateMap } from "../src/core/map/validator";
import { dataDirectory } from "./data-directory";

function issuesIn(file: string): string[] {
  try {
    return validateMap(loadMap(JSON.parse(readFileSync(file, "utf8"))));
  } catch (error) {
    return [error instanceof ZodError ? prettifyError(error) : String(error)];
  }
}

const directory = dataDirectory("src/data/maps");
const files = readdirSync(directory).filter((name) => name.endsWith(".json"));
let invalid = 0;
for (const name of files.sort()) {
  const issues = issuesIn(join(directory, name));
  if (issues.length > 0) invalid++;
  console.log(`${issues.length > 0 ? "FAIL" : "PASS"} ${name}`);
  for (const issue of issues) console.log(`     ${issue}`);
}
console.log(files.length > 0 ? `${files.length - invalid} of ${files.length} maps valid` : `No maps found in ${directory}`);
if (invalid > 0 || files.length === 0) process.exitCode = 1;
