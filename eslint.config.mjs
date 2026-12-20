import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'dist/**', 'server/generated/**', 'output/**'] },
  { files: ['**/*.{js,mjs,cjs}'], rules: js.configs.recommended.rules },
  { files: ['app.js', 'src/**/*.{js,mjs}', 'demo/**/*.{js,mjs}'], languageOptions: { globals: globals.browser, sourceType: 'module' } },
  { files: ['server/**/*.{js,cjs}', 'scripts/**/*.cjs'], languageOptions: { globals: globals.node, sourceType: 'commonjs' } },
  { files: ['service-worker.js'], languageOptions: { globals: globals.serviceworker, sourceType: 'script' } }
];
