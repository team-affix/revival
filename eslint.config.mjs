// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['dist', 'node_modules', 'playwright-report', 'test-results', 'eslint.config.mjs'] },
    eslint.configs.recommended,
    tseslint.configs.strict,
    tseslint.configs.stylistic,
    {
        languageOptions: {
            parserOptions: {
                project: ['./tsconfig.json', './tsconfig.node.json'],
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/no-floating-promises': 'error',
            // With noUncheckedIndexedAccess, indexing in a bounded loop (nodes[i], rows[j]) needs `!`: it is in range.
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },
);
