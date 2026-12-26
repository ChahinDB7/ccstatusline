import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../types/Widget';
import { WidgetItemSchema } from '../../types/Widget';
import {
    DEFAULT_COLOR_TIERS,
    areColorTiersEnabled,
    getColorForPercent,
    getColorTiers,
    hasInvalidColorTiers,
    parseColorTiers
} from '../color-tiers';

const item = (colorTiers?: WidgetItem['colorTiers']): WidgetItem => ({ id: 'ctx', type: 'context-bar', colorTiers });

describe('parseColorTiers', () => {
    it('accepts the defaults', () => {
        expect(parseColorTiers(DEFAULT_COLOR_TIERS)).toEqual([...DEFAULT_COLOR_TIERS]);
    });

    it('accepts moved boundaries, a different tier count and custom colors', () => {
        expect(parseColorTiers([
            { min: 0, max: 29, color: 'hex:00FF00' },
            { min: 30, max: 59, color: 'ansi256:208' },
            { min: 60, max: 100, color: 'red' }
        ])).toHaveLength(3);
        expect(parseColorTiers([{ min: 0, max: 100, color: 'red' }])).toHaveLength(1);
    });

    it.each([
        ['not an array', 'red'],
        ['empty list', []],
        ['gap', [{ min: 0, max: 24, color: 'green' }, { min: 26, max: 100, color: 'red' }]],
        ['overlap', [{ min: 0, max: 30, color: 'green' }, { min: 30, max: 100, color: 'red' }]],
        ['does not start at 0', [{ min: 1, max: 100, color: 'red' }]],
        ['does not reach 100', [{ min: 0, max: 99, color: 'red' }]],
        ['goes past 100', [{ min: 0, max: 120, color: 'red' }]],
        ['max below min', [{ min: 0, max: 50, color: 'green' }, { min: 51, max: 40, color: 'red' }]],
        ['wrong order', [{ min: 50, max: 100, color: 'red' }, { min: 0, max: 49, color: 'green' }]],
        ['decimals', [{ min: 0, max: 24.5, color: 'green' }, { min: 25.5, max: 100, color: 'red' }]],
        ['quoted numbers', [{ min: '0', max: '100', color: 'red' }]],
        ['missing color', [{ min: 0, max: 100 }]],
        ['unknown color', [{ min: 0, max: 100, color: 'reddish' }]],
        ['background color', [{ min: 0, max: 100, color: 'bgRed' }]],
        ['ansi256 out of range', [{ min: 0, max: 100, color: 'ansi256:300' }]]
    ])('rejects tiers: %s', (_name, tiers) => {
        expect(parseColorTiers(tiers)).toBeNull();
    });
});

describe('getColorTiers', () => {
    it('is off with default tiers when nothing is configured', () => {
        expect(areColorTiersEnabled(item())).toBe(false);
        expect(hasInvalidColorTiers(item())).toBe(false);
        expect(getColorTiers(item())).toEqual([...DEFAULT_COLOR_TIERS]);
    });

    it('uses the defaults when enabled without tiers', () => {
        expect(getColorTiers(item({ enabled: true }))).toEqual([...DEFAULT_COLOR_TIERS]);
        expect(hasInvalidColorTiers(item({ enabled: true }))).toBe(false);
    });

    it('uses the defaults and reports it when the tiers are invalid', () => {
        const broken = item({ enabled: true, tiers: [{ min: 5, max: 10, color: 'red' }] });
        expect(getColorTiers(broken)).toEqual([...DEFAULT_COLOR_TIERS]);
        expect(hasInvalidColorTiers(broken)).toBe(true);
    });
});

describe('getColorForPercent', () => {
    it.each([
        [0, 'green'],
        [24.4, 'green'],
        [24.5, 'brightYellow'],
        [49, 'brightYellow'],
        [50, 'orange'],
        [74.4, 'orange'],
        [74.5, 'red'],
        [100, 'red'],
        [140, 'red'],
        [-5, 'green']
    ])('maps %s%% to %s', (percent, color) => {
        expect(getColorForPercent(DEFAULT_COLOR_TIERS, percent)).toBe(color);
    });
});

describe('WidgetItemSchema', () => {
    it('keeps broken tiers instead of failing or dropping them', () => {
        const parsed = WidgetItemSchema.parse({ id: 'ctx', type: 'context-bar', colorTiers: { enabled: true, tiers: 'oops' } });
        expect(parsed.colorTiers).toEqual({ enabled: true, tiers: 'oops' });
    });

    it('ignores a colorTiers value that is not an object', () => {
        expect(WidgetItemSchema.parse({ id: 'ctx', type: 'context-bar', colorTiers: true }).colorTiers).toBeUndefined();
    });

    it('turns a non-boolean enabled into off', () => {
        expect(WidgetItemSchema.parse({ id: 'ctx', type: 'context-bar', colorTiers: { enabled: 'yes' } }).colorTiers?.enabled).toBe(false);
    });

    it('accepts unquoted numbers and booleans in metadata', () => {
        expect(WidgetItemSchema.parse({ id: 's', type: 'skills', metadata: { listLimit: 5, hideWhenEmpty: true } }).metadata)
            .toEqual({ listLimit: '5', hideWhenEmpty: 'true' });
    });
});
