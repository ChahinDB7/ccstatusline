import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { waitForRemoteControl } from '../../utils/remote-control';
import { getWidget } from '../../utils/widgets';
import { RemoteControlWidget } from '../RemoteControl';

const ITEM: WidgetItem = { id: 'rc', type: 'remote-control' };

const originalConfigDir = process.env.CLAUDE_CONFIG_DIR;
const originalClaudePid = process.env.CLAUDE_PID;
let configDir = '';

function writeEntry(pid: number, entry: unknown): void {
    fs.writeFileSync(
        path.join(configDir, 'sessions', `${pid}.json`),
        typeof entry === 'string' ? entry : JSON.stringify(entry)
    );
}

function render(context: RenderContext = { data: { session_id: 'abc' } }): string | null {
    return new RemoteControlWidget().render(ITEM, context, DEFAULT_SETTINGS);
}

describe('RemoteControlWidget', () => {
    beforeEach(() => {
        configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-rc-'));
        fs.mkdirSync(path.join(configDir, 'sessions'));
        process.env.CLAUDE_CONFIG_DIR = configDir;
        // Set when the tests run inside Claude Code
        delete process.env.CLAUDE_PID;
    });

    afterEach(() => {
        if (originalConfigDir === undefined) {
            delete process.env.CLAUDE_CONFIG_DIR;
        } else {
            process.env.CLAUDE_CONFIG_DIR = originalConfigDir;
        }
        if (originalClaudePid === undefined) {
            delete process.env.CLAUDE_PID;
        } else {
            process.env.CLAUDE_PID = originalClaudePid;
        }
        fs.rmSync(configDir, { recursive: true, force: true });
    });

    it('is registered in the Session category', () => {
        expect(getWidget('remote-control')?.getCategory()).toBe('Session');
    });

    it('shows /rc while the session has a bridge id', () => {
        writeEntry(1, { sessionId: 'abc', bridgeSessionId: 'session_123' });
        expect(render()).toBe('/rc');
    });

    it.each([
        ['after a disconnect', { sessionId: 'abc', bridgeSessionId: null }],
        ['when Remote Control was never on', { sessionId: 'abc' }],
        ['with an empty bridge id', { sessionId: 'abc', bridgeSessionId: '' }],
        ['when only another session is connected', { sessionId: 'other', bridgeSessionId: 'session_123' }],
        ['with a half-written file', '{"sessionId":"abc","bridge'],
        ['with a file holding null', 'null']
    ])('hides %s', (_name, entry) => {
        writeEntry(1, entry);
        expect(render()).toBeNull();
    });

    it('goes by the newest process when a session has two files', () => {
        writeEntry(1, { sessionId: 'abc', startedAt: 200, bridgeSessionId: null });
        writeEntry(2, { sessionId: 'abc', startedAt: 100, bridgeSessionId: 'session_old' });
        expect(render()).toBeNull();

        writeEntry(2, { sessionId: 'abc', startedAt: 300, bridgeSessionId: 'session_new' });
        expect(render()).toBe('/rc');
    });

    it.each([
        ['off', null, 'session_new', null],
        ['on', 'session_old', null, '/rc']
    ])('reads its own process when it is %s and a newer one differs', (_state, own, newer, expected) => {
        writeEntry(1, { sessionId: 'abc', startedAt: 100, bridgeSessionId: own });
        writeEntry(2, { sessionId: 'abc', startedAt: 200, bridgeSessionId: newer });
        process.env.CLAUDE_PID = '1';
        expect(render()).toBe(expected);
    });

    it('ignores CLAUDE_PID when that process has another session', () => {
        writeEntry(1, { sessionId: 'other', bridgeSessionId: null });
        writeEntry(2, { sessionId: 'abc', bridgeSessionId: 'session_123' });
        process.env.CLAUDE_PID = '1';
        expect(render()).toBe('/rc');
    });

    it('hides without a session id or a sessions folder', () => {
        writeEntry(1, { bridgeSessionId: 'session_123' });
        expect(render({ data: {} })).toBeNull();

        fs.rmSync(path.join(configDir, 'sessions'), { recursive: true });
        expect(render()).toBeNull();
    });

    describe('right after /rc', () => {
        const command = '<command-name>/remote-control</command-name>\n<command-args></command-args>';

        function writeTranscript(contents: string[], ageMs = 0): string {
            const timestamp = new Date(Date.now() - ageMs).toISOString();
            const filePath = path.join(configDir, 'transcript.jsonl');
            fs.writeFileSync(filePath, contents
                .map(content => JSON.stringify({ type: 'system', subtype: 'local_command', content, timestamp }))
                .join('\n') + '\n');
            return filePath;
        }

        async function timeWait(transcriptPath: string | undefined, waitMs = 1000): Promise<number> {
            const start = Date.now();
            await waitForRemoteControl('abc', transcriptPath, waitMs);
            return Date.now() - start;
        }

        it('waits until the connection is up', async () => {
            writeEntry(1, { sessionId: 'abc' });
            const transcript = writeTranscript([command, '<local-command-stdout></local-command-stdout>']);
            setTimeout(() => { writeEntry(1, { sessionId: 'abc', bridgeSessionId: 'session_123' }); }, 150);

            expect(await timeWait(transcript)).toBeLessThan(900);
            expect(render()).toBe('/rc');
        });

        it('gives up when the connection never comes', async () => {
            const elapsed = await timeWait(writeTranscript([command]), 250);
            expect(elapsed).toBeGreaterThanOrEqual(240);
            expect(render()).toBeNull();
        });

        it.each([
            ['after a disconnect', [command, '<local-command-stdout>Remote Control disconnected.</local-command-stdout>'], 0],
            ['when the command is old', [command], 10000],
            ['after some other command', ['<command-name>/rename</command-name>'], 0]
        ])('does not wait %s', async (_name, contents, ageMs) => {
            expect(await timeWait(writeTranscript(contents, ageMs))).toBeLessThan(100);
        });

        it('does not wait without a transcript or when already connected', async () => {
            expect(await timeWait(undefined)).toBeLessThan(100);
            expect(await timeWait(path.join(configDir, 'missing.jsonl'))).toBeLessThan(100);

            writeEntry(1, { sessionId: 'abc', bridgeSessionId: 'session_123' });
            expect(await timeWait(writeTranscript([command]))).toBeLessThan(100);
        });
    });

    it('always shows in the preview', () => {
        expect(render({ isPreview: true })).toBe('/rc');
    });
});
