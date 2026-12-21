import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";
import tseslint from "typescript-eslint";

export default [
  { ignores: [".next/**", "out/**", "node_modules/**", "next-env.d.ts", "public/**", "playwright-report/**", "test-results/**"] },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { sonarjs, unicorn, "@typescript-eslint": tseslint.plugin },
    rules: {
      "no-sequences": "error",
      "max-params": ["error", 7],

      "sonarjs/no-nested-conditional": "error",
      "sonarjs/prefer-read-only-props": "error",
      "sonarjs/cognitive-complexity": ["error", 15],
      "sonarjs/no-nested-template-literals": "error",
      "sonarjs/no-inverted-boolean-check": "error",
      "sonarjs/unused-import": "error",
      "sonarjs/no-nested-assignment": "error",
      "sonarjs/no-dead-store": "error",

      "@typescript-eslint/prefer-optional-chain": "error",
      "@typescript-eslint/no-empty-function": ["error", { allow: ["arrowFunctions"] }],
      "@typescript-eslint/no-base-to-string": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/no-confusing-non-null-assertion": "error",

      "unicorn/prefer-array-find": ["error", { checkFromLast: true }],
      "unicorn/prefer-math-min-max": "error",
      "unicorn/prefer-modern-math-apis": "error",
      "unicorn/prefer-string-raw": "error",
    },
  },
  {
    // Core bans Math.hypot/pow: their rounding is engine-dependent (docs/03 §1, tests/purity.test.ts).
    files: ["src/core/**"],
    rules: { "unicorn/prefer-modern-math-apis": "off" },
  },
];
