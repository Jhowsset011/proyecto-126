import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {ignores: ['dist-app/**', 'docs/**', 'node_modules/**', '**/.wrangler/**']},
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {'react-hooks': reactHooks},
    languageOptions: {globals: {...globals.browser, ...globals.node}},
    rules: reactHooks.configs.recommended.rules,
  },
  {files: ['**/*.{js,mjs}'], languageOptions: {globals: {...globals.node}}},
);
