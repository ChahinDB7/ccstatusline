import { render } from 'ink';
import { PassThrough } from 'node:stream';
import React from 'react';
import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import { ItemsEditor } from '../../tui/components/ItemsEditor';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { getVisibleText } from '../../utils/ansi';
import { DEFAULT_COLOR_TIERS } from '../../utils/color-tiers';

class MockTtyStream extends PassThrough {
    isTTY = true;
    columns = 160;
    rows = 40;

    setRawMode() { return this; }
    ref() { return this; }
    unref() { return this; }
}

const RIGHT = '\x1b[C';
const DOWN = '\x1b[B';
const ESC = '\x1b';

function openEditor(widgets: WidgetItem[], settings: Partial<Settings> = {}) {
    const stdin = new MockTtyStream();
    const stdout = new MockTtyStream();
    const onUpdate = vi.fn<(widgets: WidgetItem[]) => void>();
    let output = '';
    stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });

    const instance = render(
        <ItemsEditor widgets={widgets} onUpdate={onUpdate} onBack={vi.fn()} lineNumber={1} settings={{ ...DEFAULT_SETTINGS, ...settings }} />,
        {
            stdin: stdin as unknown as NodeJS.ReadStream,
            stdout: stdout as unknown as NodeJS.WriteStream,
            debug: true,
            exitOnCtrlC: false,
            patchConsole: false
        }
    );
    const sleep = () => new Promise((resolve) => { setTimeout(resolve, 25); });

    // Wait for the redraw itself, a fixed delay is too short on a busy machine.
    // The extra sleep lets Ink attach the key handler for the new state.
    const waitForRedraw = async () => {
        const deadline = Date.now() + 3000;
        while (output === '' && Date.now() < deadline) {
            await sleep();
        }
        await sleep();
    };

    return {
        onUpdate,
        async press(...keys: string[]) {
            await waitForRedraw();
            for (const key of keys) {
                output = '';
                stdin.write(key);
                await waitForRedraw();
            }
        },
        text: () => getVisibleText(output),
        close: () => { instance.unmount(); }
    };
}

const contextBar: WidgetItem = { id: 'ctx', type: 'context-bar', color: 'blue' };

describe('Color tiers editor', () => {
    it('only offers the shortcut on widgets that support tiers', async () => {
        const editor = openEditor([contextBar, { id: 'm', type: 'model' }]);
        await editor.press(DOWN, DOWN);
        expect(editor.text()).toContain('(t) color tiers');
        await editor.press(DOWN);
        expect(editor.text()).not.toContain('(t) color tiers');
        editor.close();
    });

    it('starts off with the default tiers', async () => {
        const editor = openEditor([contextBar]);
        await editor.press('t');
        expect(editor.text()).toContain('Color Tiers [OFF]');
        expect(editor.text()).toContain('0-24%');
        expect(editor.text()).toContain('75-100%');
        expect(editor.onUpdate).not.toHaveBeenCalled();
        editor.close();
    });

    it('saves the switch and the default tiers and keeps the normal color', async () => {
        const editor = openEditor([contextBar]);
        await editor.press('t', ' ', '\r');
        expect(editor.onUpdate).toHaveBeenCalledWith([
            { ...contextBar, colorTiers: { enabled: true, tiers: [...DEFAULT_COLOR_TIERS] } }
        ]);
        editor.close();
    });

    it('changes only the selected tier and keeps its percentages', async () => {
        const tiers = [{ min: 0, max: 29, color: 'green' }, { min: 30, max: 100, color: 'red' }];
        const editor = openEditor([{ ...contextBar, colorTiers: { enabled: true, tiers } }]);
        await editor.press('t', DOWN, RIGHT, '\r');
        expect(editor.onUpdate.mock.calls[0]?.[0][0]?.colorTiers).toEqual({
            enabled: true,
            tiers: [tiers[0], { min: 30, max: 100, color: 'green' }]
        });
        editor.close();
    });

    it('discards changes on escape', async () => {
        const editor = openEditor([contextBar]);
        await editor.press('t', ' ', RIGHT, ESC);
        expect(editor.text()).toContain('Edit Line 1');
        expect(editor.onUpdate).not.toHaveBeenCalled();
        editor.close();
    });

    it('warns about invalid tiers and an active global override', async () => {
        const editor = openEditor(
            [{ ...contextBar, colorTiers: { enabled: true, tiers: 'oops' } }],
            { overrideForegroundColor: 'cyan' }
        );
        await editor.press('t');
        expect(editor.text()).toContain('not valid');
        expect(editor.text()).toContain('global foreground override');
        editor.close();
    });
});
