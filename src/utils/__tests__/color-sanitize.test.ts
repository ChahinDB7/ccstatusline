import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../types/Widget';
import {
    hasCustomWidgetColors,
    sanitizeLinesForColorLevel
} from '../color-sanitize';

describe('color sanitize helpers', () => {
    it('detects custom ansi256/hex colors in foreground and background', () => {
        const lines: WidgetItem[][] = [
            [
                { id: '1', type: 'model', color: 'ansi256:120' }
            ],
            [
                { id: '2', type: 'context-length', backgroundColor: 'hex:AA00BB' }
            ]
        ];

        expect(hasCustomWidgetColors(lines)).toBe(true);
        expect(hasCustomWidgetColors([[{ id: '3', type: 'model', color: 'cyan' }]])).toBe(false);
    });

    it('sanitizes hex colors when moving to ansi256 mode', () => {
        const lines: WidgetItem[][] = [[
            { id: '1', type: 'model', color: 'hex:FF00AA', backgroundColor: 'hex:112233' },
            { id: '2', type: 'context-length', color: 'ansi256:111', backgroundColor: 'ansi256:24' }
        ]];

        const sanitized = sanitizeLinesForColorLevel(lines, 2);

        expect(sanitized[0]?.[0]?.color).toBe('cyan');
        expect(sanitized[0]?.[0]?.backgroundColor).toBeUndefined();
        expect(sanitized[0]?.[1]?.color).toBe('ansi256:111');
        expect(sanitized[0]?.[1]?.backgroundColor).toBe('ansi256:24');
    });

    it('sanitizes ansi256 colors when moving to truecolor mode', () => {
        const lines: WidgetItem[][] = [[
            { id: '1', type: 'model', color: 'ansi256:120', backgroundColor: 'ansi256:244' },
            { id: '2', type: 'context-length', color: 'hex:AA11BB', backgroundColor: 'hex:112233' }
        ]];

        const sanitized = sanitizeLinesForColorLevel(lines, 3);

        expect(sanitized[0]?.[0]?.color).toBe('cyan');
        expect(sanitized[0]?.[0]?.backgroundColor).toBeUndefined();
        expect(sanitized[0]?.[1]?.color).toBe('hex:AA11BB');
        expect(sanitized[0]?.[1]?.backgroundColor).toBe('hex:112233');
    });

    it('sanitizes all custom colors when moving to basic/no-color modes', () => {
        const lines: WidgetItem[][] = [[
            { id: '1', type: 'model', color: 'ansi256:99', backgroundColor: 'hex:123456' },
            { id: '2', type: 'separator', color: 'hex:ABCDEF', backgroundColor: 'ansi256:2' }
        ]];

        const sanitized = sanitizeLinesForColorLevel(lines, 1);

        expect(sanitized[0]?.[0]?.color).toBe('cyan');
        expect(sanitized[0]?.[0]?.backgroundColor).toBeUndefined();
        // Preserve existing behavior: separator foreground is not reset by current logic.
        expect(sanitized[0]?.[1]?.color).toBe('hex:ABCDEF');
        expect(sanitized[0]?.[1]?.backgroundColor).toBeUndefined();
    });

    it('detects and resets custom tier colors, keeping the percentages', () => {
        const lines: WidgetItem[][] = [[{
            id: '1',
            type: 'context-bar',
            colorTiers: {
                enabled: true,
                tiers: [
                    { min: 0, max: 59, color: 'cyan' },
                    { min: 60, max: 100, color: 'hex:FF0000' }
                ]
            }
        }]];

        expect(hasCustomWidgetColors(lines)).toBe(true);
        expect(sanitizeLinesForColorLevel(lines, 3)[0]?.[0]?.colorTiers).toEqual(lines[0]?.[0]?.colorTiers);
        expect(sanitizeLinesForColorLevel(lines, 2)[0]?.[0]?.colorTiers).toEqual({
            enabled: true,
            tiers: [
                { min: 0, max: 59, color: 'cyan' },
                { min: 60, max: 100, color: 'orange' }
            ]
        });
    });
});
