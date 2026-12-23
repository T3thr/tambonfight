import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** tssecurity:S8707: what every path flag of a script has to refuse and accept. `parse` returns the path it would use. */
export function describePathContainment(flag: string, parse: (path: string) => string): void {
  describe(`${flag} path containment`, () => {
    it("rejects a NUL byte", () => {
      expect(() => parse(join(tmpdir(), "art\0.png"))).toThrow(`${flag} must not contain a NUL byte`);
    });

    it.each([
      ["an absolute path", "/etc/passwd"],
      ["a traversal out of the home folder", `${homedir()}${"/..".repeat(20)}/etc/passwd`],
      ["a sibling that shares the home folder's prefix", `${homedir()}-other/art`],
    ])("rejects %s outside every root", (_name, path) => {
      expect(() => parse(path)).toThrow(`${flag} must be inside`);
      expect(() => parse(path)).toThrow(resolve(path));
    });

    it.each([
      ["the temp folder", tmpdir()],
      ["the working folder", process.cwd()],
      ["the home folder", homedir()],
    ])("accepts %s and paths under it", (_name, base) => {
      for (const path of [base, join(base, "art", "raw")]) expect(parse(path)).toBe(resolve(path));
    });
  });
}
