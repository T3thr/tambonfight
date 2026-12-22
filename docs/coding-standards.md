# Coding Standards

The single source of truth for Sonar-clean code in TambonFight. Write code that passes SonarCloud on the first scan: the local lint gate catches most rules, and the rules it cannot see are listed here.

## Local & CI Gate

`npm run lint` runs ESLint over the repo with [eslint.config.mjs](../eslint.config.mjs) (native ESM, flat config). CI runs it right after `npm ci`, before `typecheck`, so it needs no `.next/types`.

- **Four lean devDeps:** `eslint`, `eslint-plugin-sonarjs`, `typescript-eslint`, `eslint-plugin-unicorn`. No Prettier and no style rules: formatting churn stays out of diffs.
- **19 targeted rules**, each mirroring a SonarCloud finding this repo has hit:

| Group | Rules |
| :--- | :--- |
| Core ESLint (2) | `no-sequences`, `max-params` (7) |
| SonarJS (8) | `cognitive-complexity` (15), `no-nested-conditional`, `prefer-read-only-props`, `no-nested-template-literals`, `no-inverted-boolean-check`, `unused-import`, `no-nested-assignment`, `no-dead-store` |
| typescript-eslint (5) | `prefer-optional-chain`, `no-empty-function` (arrow functions allowed), `no-base-to-string`, `prefer-readonly`, `no-confusing-non-null-assertion` |
| Unicorn (4) | `prefer-array-find` (`checkFromLast`), `prefer-math-min-max`, `prefer-modern-math-apis`, `prefer-string-raw` |

The bar is 0 errors and 0 warnings. Fix the code; leave the rule set as it is unless a new SonarCloud finding earns a rule.

**Workflow hygiene (`githubactions:S6505`, `S8543`):** never call `npx` in `.github/workflows/*.yml`. After `npm ci --ignore-scripts`, invoke the locked binary as `./node_modules/.bin/<bin>`, so nothing is fetched or run from the registry. Key a browser cache on the resolved package version (`node -p "require('./node_modules/<pkg>/package.json').version"`), not on `package-lock.json`.

- **CLI path containment (`tssecurity:S8707`):** every file or directory path that a script in `scripts/` takes from `process.argv` must reject NUL bytes, be normalized with `path.resolve()`, and pass a containment check (`=== root || startsWith(root + sep)`) against explicit trusted roots, as in [data-directory.ts](../scripts/data-directory.ts), before any `fs` call. Never suppress it with `// NOSONAR`.

## SonarCloud-Only Rules

These two are enforced by SonarCloud and the tests until `eslint-plugin-react` and `eslint-plugin-jsx-a11y` support ESLint 10. The lint gate does not see them, so check every JSX change by hand.

### S6819: native semantic HTML

Use the element that carries the role, never a `role` attribute on a `<div>` or `<span>`:

- **Live status text:** `<output>` in place of `role="status"`. `<output>` takes phrasing content only, so its children are inline elements (`<span>`, `<strong>`), never `<div>` or `<p>`.
- **Grouped controls:** `<fieldset className="min-w-0">` in place of `role="group"`, wrapping one inner layout `<div>` that holds the flex or grid classes (a fieldset defaults to `min-inline-size: min-content`, so without `min-w-0` it overflows its parent).
- **Custom arcade bars (HP, cooldown, progress):** the **Dual Semantic Layer**. Inside the `relative` bar container, put an `sr-only` `<meter>` (a value in a range) or `<progress>` (completion) carrying the real value, then draw the visual layers beside it with `aria-hidden="true"`. Screen readers read the native element; sighted players see the styled bar.

### S6479: stable React keys

A `key` comes from the data, never from the `.map` index variable. Use a unique field (`spawnSlot`, an id) or a fixed slot constant for a fixed-length row. When no unique field exists, add one to the data rather than reaching for the index.

## Determinism & `// NOSONAR` Policy

`// NOSONAR` and `eslint-disable` are banned for code smells: fix the smell. A suppression is allowed only for a proven `src/core/` determinism invariant, and it must name the rule ID and the reason on the same line.

The repo has exactly three. Adding a fourth needs the same proof:

| Site | Rule | Why the suggested fix breaks determinism |
| :--- | :--- | :--- |
| [vec2.ts:15](../src/core/math/vec2.ts) | S7769 | `Math.hypot` rounding is engine-dependent; `Math.sqrt` is correctly rounded by IEEE-754 |
| [random.ts:14](../src/core/math/random.ts) | S7758 | xmur3 is defined over UTF-16 code units, so `charCodeAt` is the spec |
| [checksum.ts:27](../src/core/math/checksum.ts) | S7758 | The hash consumes UTF-16 units as two bytes; a code point would not fit |

One config override does the same job at scale: `src/core/**` turns off `unicorn/prefer-modern-math-apis`, because core bans `Math.hypot` and `Math.pow` ([03-physics-and-math-spec.md §1](./03-physics-and-math-spec.md), enforced by [purity.test.ts](../tests/purity.test.ts)).

## Zero-AI-Slop Checklist

Before calling a change done, every item holds:

- [ ] **S3776:** every function's cognitive complexity is 15 or less. Split by responsibility, not into one-call helpers.
- [ ] **S3358:** no nested ternaries. Use an early return, a lookup table or an `if` chain.
- [ ] **S107:** 7 parameters at most. Past that, pass one options object.
- [ ] **S6759:** component props are `Readonly<Props>`.
- [ ] **S6551:** a `FormData.get()` value is narrowed with `typeof value === "string"` before use, never stringified (`String(value)` turns a `File` into `"[object File]"`).
- [ ] **Zero speculative abstractions:** no interface, option, generic or helper without a second caller today. Write the concrete code; abstract when the second case arrives.
