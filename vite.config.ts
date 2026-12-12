import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 相対パスで出力する。GitHub Pages のサブパス（/<リポジトリ名>/）でもそのまま動く
  base: './',
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    passWithNoTests: true,
  },
});
