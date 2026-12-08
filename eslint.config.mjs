// ESLint v9 Flat Config — Enforces Native ES Modules & Modular Monolith Boundaries
export default [
  {
    ignores: [
      "node_modules/**",
      "frontend/**",
      "public/**",
      "uploads/**",
      "data/**",
      "dist/**"
    ]
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module"
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
      "no-undef": "off"
    }
  },
  {
    files: ["src/**/*.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='require']",
          message: "CommonJS require() is banned under src/. Use native ES6 import instead."
        },
        {
          selector: "MemberExpression[object.name='module'][property.name='exports']",
          message: "CommonJS module.exports is banned under src/. Use native ES6 export instead."
        },
        {
          selector: "Identifier[name='__dirname']",
          message: "Use getDirname(import.meta.url) from shared/utils/esmPath.js instead of __dirname."
        },
        {
          selector: "Identifier[name='__filename']",
          message: "Use getFilename(import.meta.url) from shared/utils/esmPath.js instead of __filename."
        }
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "../modules/*/*/*",
                "../../modules/*/*/*",
                "../../../modules/*/*/*"
              ],
              message: "Deep cross-module relative imports are banned. Import from the module public index.js entrypoint instead."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["**/*.cjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "commonjs"
    }
  }
];
