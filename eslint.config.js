import tseslint from "typescript-eslint";

const DIRECTIVE = /^\s*(@ts-expect-error|eslint-)/;

const noComments = {
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (DIRECTIVE.test(comment.value)) continue;
        context.report({ loc: comment.loc, message: "No comments: rename, extract, or move the note to docs/." });
      }
    },
  }),
};

export default tseslint.config(
  { ignores: ["node_modules", ".cache", ".play", "dist", "dev"] },
  ...tseslint.configs.recommended,
  {
    plugins: { house: { rules: { "no-comments": noComments } } },
    rules: {
      "house/no-comments": "error",
      "no-console": "error",
      "no-debugger": "error",
      "max-lines": ["error", { max: 600 }],
      "max-lines-per-function": ["error", { max: 50, skipBlankLines: true }],
      "max-depth": ["error", 3],
      "prefer-const": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  { files: ["tests/**"], rules: { "max-lines-per-function": "off" } },
);
