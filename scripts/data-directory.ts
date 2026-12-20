import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";

/** Where a validator may read: this repository, and the temp folder that the tests copy data to. */
const ROOTS = [resolve(process.cwd()), resolve(tmpdir())];

/** The directory named on the command line, or `fallback` without one. Exits 1 if it lies outside the roots. */
export function dataDirectory(fallback: string): string {
  const directory = resolve(process.argv[2] ?? fallback);
  for (const root of ROOTS) {
    if (directory === root) return root;
    if (directory.startsWith(root + sep)) return directory;
  }
  console.error(`${directory} is outside this repository and the temp folder`);
  process.exit(1);
}
