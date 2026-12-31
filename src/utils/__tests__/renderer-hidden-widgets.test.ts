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
import { getVisibleText } from '../ansi';
import { updateColorMap } from '../colors';
import {
    calculateMaxWidthsFromPreRendered,
    preRenderAllWidgets,
    renderStatusLine
} from '../renderer';

const originalLevel = chalk.level;

// Tokens: a letter is a text widget, x renders nothing, | is a separator, ~ is a flex separator
function line(layout: string): WidgetItem[] {
    return layout.split(' ').map((token, index) => {
        const id = String(index);
        if (token === '|') {
            return { id, type: 'separator', character: '|' };
        }
        if (token === '~') {
            return { id, type: 'flex-separator' };
        }
        return { id, type: 'custom-text', customText: token === 'x' ? '' : token };
    });
}

function render(widgets: WidgetItem[], terminalWidth = 40, overrides: Partial<Settings> = {}): string {
    const settings: Settings = { ...DEFAULT_SETTINGS, flexMode: 'full', defaultPadding: '', ...overrides };
    const context: RenderContext = { terminalWidth };
    const preRendered = preRenderAllWidgets([widgets], settings, context);
    const widths = calculateMaxWidthsFromPreRendered(preRendered, settings);
    return getVisibleText(renderStatusLine(widgets, settings, context, preRendered[0] ?? [], widths));
}

describe('separators around hidden widgets', () => {
    beforeAll(() => {
        chalk.level = 0;
        updateColorMap();
    });

    afterAll(() => {
        chalk.level = originalLevel;
        updateColorMap();
    });

    it.each([
        ['A | x', 'A'],
        ['x | B', 'B'],
        ['A | x | B', 'A | B'],
        ['A | x | x | B', 'A | B'],
        ['x | x | B', 'B'],
        ['A | x | x', 'A'],
        ['x | x', ''],
        ['A | | B', 'A |  | B'],
        ['A | x B', 'A | B'],
        ['A | FLEX', 'A | FLEX']
    ])('renders "%s" as "%s"', (layout, expected) => {
        expect(render(line(layout))).toBe(expected);
    });

    it('treats an unknown widget type as hidden', () => {
        const widgets = line('A | B | C');
        widgets[2] = { id: '2', type: 'not-a-widget' };
        expect(render(widgets)).toBe('A | C');
    });

    it.each([
        ['A | x ~ B', `A${' '.repeat(32)}B`],
        ['A ~ x | B', `A${' '.repeat(32)}B`],
        ['A ~ | x | B', `A${' '.repeat(32)}B`]
    ])('leaves no separator next to the flex gap in "%s"', (layout, expected) => {
        expect(render(line(layout))).toBe(expected);
    });

    it.each([
        ['A ~ x', 'A'],
        ['x ~ B', 'B'],
        ['A ~ x ~ B', 'A | B'],
        ['A ~ x ~ x', 'A']
    ])('renders "%s" as "%s" when the width is unknown', (layout, expected) => {
        expect(render(line(layout), 0)).toBe(expected);
    });

    it('gives an inherited separator the color of the widget still showing', () => {
        const widgets = line('A | x | B');
        widgets[0] = { ...widgets[0], id: '0', type: 'custom-text', customText: 'A', color: 'red' };
        widgets[2] = { ...widgets[2], id: '2', type: 'custom-text', customText: '', color: 'green' };

        chalk.level = 3;
        updateColorMap();
        const settings: Settings = { ...DEFAULT_SETTINGS, defaultPadding: '', inheritSeparatorColors: true, colorLevel: 3 };
        const context: RenderContext = { terminalWidth: 80 };
        const preRendered = preRenderAllWidgets([widgets], settings, context);
        const output = renderStatusLine(widgets, settings, context, preRendered[0] ?? [], []);
        const redA = output.split('A')[0] ?? '';

        expect(output).toContain(`${redA} | `);
        expect(getVisibleText(output)).toBe('A | B');
        chalk.level = 0;
        updateColorMap();
    });
});
