import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import type { DebugApi } from '../../src/core/debug';
import { InputState } from '../../src/core/input';
import { Camera } from '../../src/render/camera';
import { CourtScene, zoneLabel } from '../../src/scenes/court-scene';
import { halfLength } from '../../src/world/court';
import { vec3, type Vec3 } from '../../src/world/vec3';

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

describe('CourtScene のボール', () => {
  const { width, height } = CONFIG.screen;
  const DT = CONFIG.loop.stepSeconds;

  function setup() {
    const scene = new CourtScene(width, height);
    const input = new InputState();
    const infos: (() => string)[] = [];
    const hotkeys = new Map<string, () => void>();
    const debug: DebugApi = {
      addInfo: (fn) => infos.push(fn),
      addHotkey: (code, _label, fn) => hotkeys.set(code, fn),
    };
    scene.attachDebug(debug);
    const step = (): void => {
      input.beginStep();
      scene.update(DT, input);
    };
    const line = (prefix: string): string =>
      infos.map((fn) => fn()).find((l) => l.startsWith(prefix)) ?? '';
    const clickAt = (target: Vec3): void => {
      const p = new Camera(width, height).project(target)!;
      input.click(p.x, p.y, false);
    };
    /** 最初のバウンドまでの更新回数 */
    const stepsToBounce = (): number => {
      for (let i = 1; i <= 5000; i++) {
        step();
        if (line('Bounce') !== 'Bounce -') return i;
      }
      throw new Error('バウンドしない');
    };
    return { input, hotkeys, step, line, clickAt, stepsToBounce };
  }

  it('クリックするまでボールは出ず、クリックで打ち出して狙った区画でバウンドする', () => {
    const s = setup();
    s.step();
    expect(s.line('Ball')).toBe('Ball dead');
    s.clickAt(vec3(1, 0, 9));
    s.step();
    expect(s.line('Ball')).toContain('flying');
    s.stepsToBounce();
    expect(s.line('Bounce')).toBe('Bounce 奥・コート内 IN');
  });

  it('コートの外を狙うと OUT になる', () => {
    const s = setup();
    s.clickAt(vec3(0, 0, halfLength + 2));
    s.stepsToBounce();
    expect(s.line('Bounce')).toBe('Bounce アウト OUT');
  });

  it('地平線より上をクリックしても打たない', () => {
    const s = setup();
    s.input.click(width / 2, -5000, false);
    s.step();
    expect(s.line('Ball')).toBe('Ball dead');
  });

  it('F6 のスローモーションでは、バウンドまで約 4 倍かかる', () => {
    const normal = setup();
    normal.clickAt(vec3(0, 0, 9));
    const slow = setup();
    slow.hotkeys.get('F6')!();
    slow.clickAt(vec3(0, 0, 9));
    expect(slow.stepsToBounce() / normal.stepsToBounce()).toBeCloseTo(4, 1);
  });
});
