// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

/**
 * Flat config covering both workspaces. The server is Node/CommonJS-flavoured
 * TypeScript; the web app is browser React + TSX.
 */
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.cache/**',
      '**/*.config.js',
      '**/*.config.ts',
      '**/*.config.mts',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // ---- Shared rules ---------------------------------------------------------
  {
    rules: {
      // The codebase deliberately uses `any` at the Mongoose/aggregation boundary,
      // where lean documents and raw pipeline rows have no useful static type.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-console': 'off',
      eqeqeq: ['error', 'smart'],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },

  // ---- Repo tooling (plain ESM, runs on Node) -------------------------------
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
    },
  },

  // ---- Vercel Serverless entrypoint (CommonJS) ------------------------------
  {
    files: ['api/**/*.js'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { ecmaVersion: 2022, sourceType: 'commonjs' },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },

  // ---- Server ---------------------------------------------------------------
  {
    files: ['server/src/**/*.ts', 'server/tests/**/*.ts', 'server/e2e/**/*.ts', 'e2e/**/*.ts'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
    },
    rules: {
      // Lazy `require()` is used intentionally for optional deps (ioredis,
      // mongodb-memory-server) so production images need not install them.
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-var-requires': 'off',
    },
  },

  // ---- Public browser init scripts ------------------------------------------
  {
    files: ['web/public/**/*.js'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaVersion: 2022, sourceType: 'script' },
    },
  },

  // ---- Web ------------------------------------------------------------------
  {
    files: ['web/src/**/*.{ts,tsx}', 'web/tests/**/*.ts'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module', ecmaFeatures: { jsx: true } },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Preserve the existing Hooks rules; React Compiler is not enabled here.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
);
