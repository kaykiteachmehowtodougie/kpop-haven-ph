import js from '@eslint/js'
import hooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: [
    'References/**', 'dist/**', 'dist-presentation/**', 'dist-vercel/**', '.vercel/**', '.pnpm-store/**', 'supabase/.temp/**',
    'kpop-020-v*/**', 'omnispace-verification/**', 'OmniSpace_KPOP_HAVEN_PH_package/**',
  ] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['eslint.config.js'],
    extends: [js.configs.recommended],
  },
)
