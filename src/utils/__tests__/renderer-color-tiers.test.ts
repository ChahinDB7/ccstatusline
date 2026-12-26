import chalk from 'chalk';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { updateColorMap } from '../colors';
import {
    calculateMaxWidthsFromPreRendered,
    preRenderAllWidgets,
    renderStatusLine
} from '../renderer';

const GREEN = '\x1b[38;5;70m';
const YELLOW = '\x1b[38;5;227m';
const ORANGE = '\x1b[38;5;208m';
const RED = '\x1b[38;5;160m';
const BLUE = '\x1b[38;5;26m';

const originalLevel = chalk.level;

function render(widgets: WidgetItem[], percent: number, overrides: Partial<Settings> = {}): string {
    const settings: Settings = { ...DEFAULT_SETTINGS, flexMode: 'full', ...overrides };
    const context: RenderContext = {
        terminalWidth: 200,
        data: {
            context_window: {
                context_window_size: 1000000,
                current_usage: {
                    input_tokens: percent * 10000,
                    output_tokens: 0,
                    cache_creation_input_tokens: 0,
                    cache_read_input_tokens: 0
                }
            }
        }
    };
    const preRendered = preRenderAllWidgets([widgets], settings, context);
    return renderStatusLine(widgets, settings, context, preRendered[0] ?? [], calculateMaxWidthsFromPreRendered(preRendered, settings));
}

function bar(extra: Partial<WidgetItem> = {}): WidgetItem {
    return { id: 'ctx', type: 'context-bar', colorTiers: { enabled: true }, ...extra };
}

function powerline(theme?: string): Partial<Settings> {
    return { powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true, theme } };
}

describe('color tiers in the renderer', () => {
    beforeAll(() => {
        chalk.level = 3;
        updateColorMap();
    });

    afterAll(() => {
        chalk.level = originalLevel;
        updateColorMap();
    });

    it.each([
        [10, GREEN],
        [30, YELLOW],
        [60, ORANGE],
        [80, RED]
    ])('colors the bar for %s%%', (percent, code) => {
        const line = render([bar()], percent);
        expect(line).toContain(`${code}[`);
        expect(line).toContain(`(${percent}%)`);
    });

    it('keeps the configured color when tiers are off or missing', () => {
        expect(render([bar({ colorTiers: { enabled: false } })], 80)).toContain(`${BLUE}[`);
        expect(render([bar({ colorTiers: undefined, color: 'green' })], 80)).toContain(`${GREEN}[`);
    });

    it('uses tiers from the settings file', () => {
        const tiers = [{ min: 0, max: 29, color: 'blue' }, { min: 30, max: 100, color: 'green' }];
        expect(render([bar({ colorTiers: { enabled: true, tiers } })], 29)).toContain(`${BLUE}[`);
        expect(render([bar({ colorTiers: { enabled: true, tiers } })], 30)).toContain(`${GREEN}[`);
    });

    it('ignores tiers on widgets that do not support them', () => {
        const line = render([{ id: 'v', type: 'custom-text', customText: 'hi', color: 'blue', colorTiers: { enabled: true } }], 80);
        expect(line).toContain(`${BLUE}hi`);
    });

    it('colors inherited separators to match', () => {
        const widgets: WidgetItem[] = [bar(), { id: 'sep', type: 'separator' }, { id: 't', type: 'custom-text', customText: 'hi' }];
        expect(render(widgets, 80, { inheritSeparatorColors: true })).toContain(`${RED} | `);
    });

    it('lets the global override win', () => {
        const line = render([bar()], 80, { overrideForegroundColor: 'blue' });
        expect(line).toContain(BLUE);
        expect(line).not.toContain(RED);
    });

    it('wins over a powerline theme but not over the global override', () => {
        expect(render([bar()], 80, powerline('nord'))).toContain(RED);
        expect(render([bar()], 80, { ...powerline('nord'), overrideForegroundColor: 'blue' })).not.toContain(RED);
    });

    it('skips the tier color when it matches the background', () => {
        expect(render([bar({ backgroundColor: 'bgRed' })], 80)).toContain(`${BLUE}[`);
        expect(render([bar({ backgroundColor: 'bgRed' })], 80, powerline())).toContain(BLUE);
    });

    it('checks against the global background override when there is one', () => {
        expect(render([bar()], 80, { overrideBackgroundColor: 'bgRed' })).not.toContain(RED);
        expect(render([bar({ backgroundColor: 'bgRed' })], 80, { overrideBackgroundColor: 'bgBlue' })).toContain(RED);
        expect(render([bar({ backgroundColor: 'bgRed' })], 80, { overrideBackgroundColor: 'none' })).not.toContain(RED);
    });
});
