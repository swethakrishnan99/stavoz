import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // `const { a, ...rest } = x` is how we drop a field
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // An effect may only return a clean-up function: `useEffect(() => doThing(), …)` returns doThing's result,
      // and React crashes when leaving the page if that's anything else (it did, with scrollIntoView)
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/] > ArrowFunctionExpression:first-child[body.type!='BlockStatement'][body.type!='ArrowFunctionExpression']",
          message: 'Put the effect in braces: useEffect(() => { … }). An effect may only return a clean-up function.',
        },
      ],
    },
  },
  {
    // Tests and helpers may export more than components
    files: ['**/*.test.{ts,tsx}', 'src/test/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
