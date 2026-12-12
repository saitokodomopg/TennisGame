import { describe, expect, it } from 'vitest';
import { zoneLabel } from '../../src/scenes/court-scene';

describe('zoneLabel', () => {
  it('区画を表示用の名前にする', () => {
    expect(zoneLabel({ kind: 'out' })).toBe('アウト');
    expect(zoneLabel({ kind: 'court', side: 'near', serviceBox: null })).toBe('手前・コート内');
    expect(zoneLabel({ kind: 'court', side: 'far', serviceBox: 'deuce' })).toBe(
      '奥・デュースサービスボックス',
    );
    expect(zoneLabel({ kind: 'court', side: 'near', serviceBox: 'ad' })).toBe(
      '手前・アドサービスボックス',
    );
  });
});
