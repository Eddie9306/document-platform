import js from "@eslint/js";
import css from "@eslint/css";
import json from "@eslint/json";
import markdown from "@eslint/markdown";
import nest from "@darraghor/eslint-plugin-nestjs-typed";
import { defineConfig, globalIgnores } from "eslint/config";
import yml from "eslint-plugin-yml";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "dist/",
    "node_modules/",
    "public/app.css",
    "package-lock.json",
  ]),
  {
    files: ["**/*.{js,cjs,mjs,ts}"],
    extends: [js.configs.recommended],
  },
  {
    files: ["**/*.{js,cjs,mjs,ts}"],
    ignores: ["public/js/**"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["public/js/**/*.{js,mjs}"],
    languageOptions: { globals: { ...globals.browser, Chart: "readonly" } },
  },
  {
    files: ["src/**/*.ts"],
    extends: [tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { nest },
    rules: {
      "nest/no-duplicate-decorators": "error",
      "nest/param-decorator-name-matches-route-param": "error",
      "nest/provided-injected-should-match-factory-parameters": "error",
    },
  },
  {
    files: ["**/*.css"],
    plugins: { css },
    language: "css/css",
    rules: {
      "css/no-empty-blocks": "error",
      "css/no-duplicate-imports": "error",
      "css/no-duplicate-keyframe-selectors": "error",
      "css/no-invalid-at-rule-placement": "error",
    },
  },
  {
    files: ["**/*.json"],
    plugins: { json },
    language: "json/json",
    extends: ["json/recommended"],
  },
  yml.configs.recommended,
  {
    files: ["**/*.md"],
    plugins: { markdown },
    language: "markdown/gfm",
    extends: ["markdown/recommended"],
  },
);
