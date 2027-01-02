import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', '.deploy/']),
  {
    files: ['**/*.{ts,tsx,mts}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx,mts}'],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            { name: 'confirm', message: 'Use the shared React ConfirmDialog from src/design-system.' },
          ],
          checkGlobalObject: true,
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx,mts}'],
    ignores: ['src/design-system/**', 'src/theme.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@base-ui/*', 'lucide-react', '@mui/*', '@emotion/*'],
              message: 'Use src/design-system components and icons. Add new primitives there.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]',
          message: 'Use the shared controls in src/design-system.',
        },
      ],
    },
  },
  {
    files: ['*.ts', 'deploy/**/*.mts', '{prisma,scripts,server,test}/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
]);
