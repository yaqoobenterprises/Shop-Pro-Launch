// v2 lint gate (audit F-016): correctness rules that the type checker does not cover.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "review/**",
      "test-results/**",
      "playwright-report/**",
      "public/**",
      "supabase/**",
      ".artifacts/**",
      "prototype/**",
      "src/sw/worker.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    // TypeScript already resolves names; no-undef only misfires on DOM and Node types.
    languageOptions: { globals: {} },
    plugins: { "react-hooks": hooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-undef": "off",
    },
  },
  { files: ["**/*.mjs"], rules: { "no-undef": "off" } },
  {
    files: ["tests/**", "shots/**", "scripts/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-non-null-assertion": "off" },
  },
);
