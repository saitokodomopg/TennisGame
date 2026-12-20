import { describe, expect, it } from 'vitest';
import { DEFAULT_SAVE, parseSave } from '../src/save';

describe('parseSave', () => {
  it('保存がない・壊れているときは初期値になる', () => {
    expect(parseSave(null)).toEqual(DEFAULT_SAVE);
    expect(parseSave('{こわれた')).toEqual(DEFAULT_SAVE);
    expect(parseSave('null')).toEqual(DEFAULT_SAVE);
    expect(parseSave('{"version":99}')).toEqual(DEFAULT_SAVE);
  });

  it('足りない項目は初期値で補う', () => {
    const s = parseSave('{"version":1,"settings":{"name":"ハル"},"records":{"won":3}}');
    expect(s.settings.name).toBe('ハル');
    expect(s.settings.speed).toBe(DEFAULT_SAVE.settings.speed);
    expect(s.records.won).toBe(3);
    expect(s.records.versus).toEqual({});
  });

  it('読み込んだ内容を変えても初期値は変わらない', () => {
    parseSave(null).records.versus['aoi'] = [1, 0];
    expect(DEFAULT_SAVE.records.versus).toEqual({});
  });
});
