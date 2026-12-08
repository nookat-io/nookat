import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

const PALETTE_CLASS = String.raw`(^|\s|:)(bg|text|border(-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|via|to|decoration|divide|placeholder|caret|accent|shadow)-((red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}|black|white)($|[^\w-])`;

const USE_COLOUR_TOKENS =
  'Use a colour token from src/index.css, such as text-danger, bg-success-subtle or StatusBadge, instead of a Tailwind palette colour.';

export default tseslint.config(
  { ignores: ['dist', 'src-tauri/target'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: `Literal[value=/${PALETTE_CLASS}/]`,
          message: USE_COLOUR_TOKENS,
        },
        {
          selector: `TemplateElement[value.raw=/${PALETTE_CLASS}/]`,
          message: USE_COLOUR_TOKENS,
        },
      ],
    },
  }
);
