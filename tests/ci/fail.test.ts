import { expect, it } from 'vitest';

// CI の確認用：テストが失敗したら公開されないことを確かめる（確認後に revert する）
it('わざと失敗する', () => {
  expect(1).toBe(2);
});
