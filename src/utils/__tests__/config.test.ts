import * as fs from 'fs';
import path from 'path';
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
    type MockInstance
} from 'vitest';

import defaultConfig from '../../../default_config/settings.json';
import {
    CURRENT_VERSION,
    DEFAULT_SETTINGS,
    MIN_LINE_COUNT,
    SettingsSchema,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';

const MOCK_HOME_DIR = '/tmp/ccstatusline-config-test-home';
const ORIGINAL_CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;

let loadSettings: () => Promise<Settings>;
let saveSettings: (settings: Settings) => Promise<void>;
let initConfigPath: (filePath?: string) => void;
let ensureMinimumLines: (lines: WidgetItem[][], minimum?: number) => WidgetItem[][];
let consoleErrorSpy: MockInstance<typeof console.error>;

function getSettingsPaths(): { configDir: string; settingsPath: string; backupPath: string } {
    const configDir = path.join(MOCK_HOME_DIR, '.config', 'ccstatusline');
    return {
        configDir,
        settingsPath: path.join(configDir, 'settings.json'),
        backupPath: path.join(configDir, 'settings.bak')
    };
}

function getClaudeConfigDir(): string {
    return path.join(MOCK_HOME_DIR, '.claude');
}

function expectBrokenFileSettings(settingsPath: string): void {
    const written = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Settings;
    expect(written.version).toBe(CURRENT_VERSION);
    expect(written.lines).toHaveLength(MIN_LINE_COUNT);
    // A warning, then the plain built-in layout. Never the default_config one.
    expect(written.lines[0]?.[0]?.customText).toBe('BROKEN settings.json, see settings.bak');
    expect(written.lines[1]).toEqual(DEFAULT_SETTINGS.lines[0]);
    expect(written.lines.slice(2).flat()).toEqual([]);
}

describe('config utilities', () => {
    beforeAll(async () => {
        const configModule = await import('../config');
        loadSettings = configModule.loadSettings;
        saveSettings = configModule.saveSettings;
        initConfigPath = configModule.initConfigPath;
        ensureMinimumLines = configModule.ensureMinimumLines;
    });

    beforeEach(() => {
        fs.rmSync(MOCK_HOME_DIR, { recursive: true, force: true });
        process.env.CLAUDE_CONFIG_DIR = getClaudeConfigDir();
        const { settingsPath } = getSettingsPaths();
        initConfigPath(settingsPath);
        consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    afterAll(() => {
        fs.rmSync(MOCK_HOME_DIR, { recursive: true, force: true });
        if (ORIGINAL_CLAUDE_CONFIG_DIR === undefined) {
            delete process.env.CLAUDE_CONFIG_DIR;
        } else {
            process.env.CLAUDE_CONFIG_DIR = ORIGINAL_CLAUDE_CONFIG_DIR;
        }
        initConfigPath();
    });

    it('writes defaults when settings file does not exist', async () => {
        const { settingsPath } = getSettingsPaths();

        const settings = await loadSettings();

        expect(settings.version).toBe(CURRENT_VERSION);
        expect(fs.existsSync(settingsPath)).toBe(true);

        const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as unknown;
        expect(onDisk).toEqual(SettingsSchema.parse(defaultConfig));
        expect(settings).toEqual(await loadSettings());
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            expect.stringContaining('Default settings written to')
        );
    });

    it('backs up invalid JSON and recovers with defaults', async () => {
        const { settingsPath, backupPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(settingsPath, '{ invalid json', 'utf-8');

        const settings = await loadSettings();

        expect(settings.version).toBe(CURRENT_VERSION);
        expect(fs.existsSync(backupPath)).toBe(true);
        expect(fs.readFileSync(backupPath, 'utf-8')).toBe('{ invalid json');

        expectBrokenFileSettings(settingsPath);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'Failed to parse settings.json, backing up and using defaults'
        );
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            expect.stringContaining('Bad settings backed up to')
        );
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            expect.stringContaining('Default settings written to')
        );
    });

    it('backs up invalid v1 payloads and recovers with defaults', async () => {
        const { settingsPath, backupPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(settingsPath, JSON.stringify({ flexMode: 123 }), 'utf-8');

        const settings = await loadSettings();

        expect(settings.version).toBe(CURRENT_VERSION);
        expect(fs.existsSync(backupPath)).toBe(true);
        expectBrokenFileSettings(settingsPath);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'Invalid v1 settings format:',
            expect.anything()
        );
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            expect.stringContaining('Bad settings backed up to')
        );
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            expect.stringContaining('Default settings written to')
        );
    });

    it('leaves a broken file alone when it cannot be backed up', async () => {
        const { settingsPath, backupPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        fs.mkdirSync(backupPath); // a folder in the way makes the backup fail
        fs.writeFileSync(settingsPath, '{ invalid json', 'utf-8');

        const settings = await loadSettings();

        expect(settings.lines[0]?.[0]?.customText).toBe('BROKEN settings.json, backup failed');
        expect(fs.readFileSync(settingsPath, 'utf-8')).toBe('{ invalid json');
    });

    it('treats a dangling link as broken, not missing', async () => {
        const { settingsPath, configDir } = getSettingsPaths();
        const target = path.join(configDir, 'not-there.json');
        fs.mkdirSync(configDir, { recursive: true });
        fs.symlinkSync(target, settingsPath);

        const settings = await loadSettings();

        expect(settings.lines[0]?.[0]?.customText).toBe('BROKEN settings.json, backup failed');
        expect(fs.existsSync(target)).toBe(false);
    });

    it('migrates older versioned settings and persists migrated result', async () => {
        const { settingsPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(
            settingsPath,
            JSON.stringify({
                version: 2,
                lines: [[{ id: 'widget-1', type: 'model' }]]
            }),
            'utf-8'
        );

        const settings = await loadSettings();

        expect(settings.version).toBe(CURRENT_VERSION);
        const migrated = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as {
            version?: number;
            updatemessage?: { message?: string };
        };
        expect(migrated.version).toBe(CURRENT_VERSION);
        expect(migrated.updatemessage?.message).toContain('v2.0.2');
        expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it('always saves current version in saveSettings', async () => {
        const { settingsPath } = getSettingsPaths();

        await saveSettings({
            ...DEFAULT_SETTINGS,
            version: 1
        });

        const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as { version?: number };
        expect(saved.version).toBe(CURRENT_VERSION);
        expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it('silently rewrites legacy git-pr widget type to git-review on load', async () => {
        const { settingsPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(
            settingsPath,
            JSON.stringify({
                version: CURRENT_VERSION,
                lines: [
                    [
                        { id: 'widget-1', type: 'model' },
                        { id: 'widget-2', type: 'git-pr' }
                    ],
                    [],
                    []
                ]
            }),
            'utf-8'
        );

        const settings = await loadSettings();

        // In-memory rewrite: legacy string is gone.
        const types = settings.lines[0]?.map(item => item.type);
        expect(types).toEqual(['model', 'git-review']);

        // Load does not eagerly persist; the rewrite lands on next save.
        const onDiskBeforeSave = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as { lines: { type: string }[][] };
        expect(onDiskBeforeSave.lines[0]?.[1]?.type).toBe('git-pr');

        await saveSettings(settings);

        const onDiskAfterSave = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as { lines: { type: string }[][] };
        expect(onDiskAfterSave.lines[0]?.[1]?.type).toBe('git-review');
    });

    it('keeps the config when color tiers or metadata were edited by hand', async () => {
        const { settingsPath, configDir, backupPath } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });
        const tiers = [{ min: 0, max: 29, color: 'green' }, { min: 31, max: 100, color: 'red' }];
        fs.writeFileSync(settingsPath, JSON.stringify({
            version: CURRENT_VERSION,
            lines: [[
                { id: '1', type: 'context-bar', colorTiers: { enabled: true, tiers } },
                { id: '2', type: 'skills', metadata: { listLimit: 5 } }
            ]]
        }), 'utf-8');

        const settings = await loadSettings();
        expect(settings.lines[0]?.[0]?.colorTiers).toEqual({ enabled: true, tiers });
        expect(settings.lines[0]?.[1]?.metadata).toEqual({ listLimit: '5' });
        expect(fs.existsSync(backupPath)).toBe(false);

        await saveSettings(settings);
        expect((await loadSettings()).lines[0]?.[0]?.colorTiers).toEqual({ enabled: true, tiers });
    });

    it('defaults to MIN_LINE_COUNT lines with the extra lines empty', () => {
        expect(MIN_LINE_COUNT).toBe(5);
        expect(DEFAULT_SETTINGS.lines).toHaveLength(MIN_LINE_COUNT);
        expect(DEFAULT_SETTINGS.lines[0]?.length).toBeGreaterThan(0);
        for (let i = 1; i < MIN_LINE_COUNT; i++) {
            expect(DEFAULT_SETTINGS.lines[i]).toEqual([]);
        }
    });

    describe('ensureMinimumLines', () => {
        it('pads a short list up to the minimum with empty lines', () => {
            const lines: WidgetItem[][] = [[{ id: 'a', type: 'model' }]];
            const padded = ensureMinimumLines(lines, 5);

            expect(padded).toHaveLength(5);
            expect(padded[0]).toBe(lines[0]); // existing line kept as-is
            expect(padded[1]).toEqual([]);
            expect(padded[2]).toEqual([]);
            expect(padded[3]).toEqual([]);
            expect(padded[4]).toEqual([]);
        });

        it('never drops lines from a config that already has enough', () => {
            const lines: WidgetItem[][] = [
                [{ id: 'a', type: 'model' }],
                [{ id: 'b', type: 'git-branch' }],
                [{ id: 'c', type: 'version' }],
                [{ id: 'd', type: 'session-cost' }],
                [{ id: 'e', type: 'terminal-width' }],
                [{ id: 'f', type: 'free-memory' }]
            ];
            const result = ensureMinimumLines(lines, 5);

            expect(result).toHaveLength(6);
            expect(result).toBe(lines); // returned unchanged
        });

        it('is idempotent', () => {
            const once = ensureMinimumLines([[{ id: 'a', type: 'model' }]], 5);
            const twice = ensureMinimumLines(once, 5);
            expect(twice).toEqual(once);
        });
    });

    it('keeps an existing 3-line config intact and exposes optional 4th and 5th lines', async () => {
        const { settingsPath, configDir } = getSettingsPaths();
        fs.mkdirSync(configDir, { recursive: true });

        // Mirrors a real user config: three current lines, current version.
        const existing = {
            version: CURRENT_VERSION,
            lines: [
                [{ id: 'l1', type: 'context-bar' }],
                [{ id: 'l2', type: 'session-usage', color: 'yellow' }],
                [{ id: 'l3', type: 'weekly-usage', color: 'brightCyan' }]
            ]
        };
        fs.writeFileSync(settingsPath, JSON.stringify(existing), 'utf-8');

        const settings = await loadSettings();

        // The three configured lines are preserved exactly.
        expect(settings.lines[0]).toEqual(existing.lines[0]);
        expect(settings.lines[1]).toEqual(existing.lines[1]);
        expect(settings.lines[2]).toEqual(existing.lines[2]);

        // 4th and 5th lines are exposed for editing, and they are empty (optional / hidden).
        expect(settings.lines).toHaveLength(MIN_LINE_COUNT);
        expect(settings.lines[3]).toEqual([]);
        expect(settings.lines[4]).toEqual([]);

        // Loading does NOT rewrite the file: the on-disk config still has 3 lines.
        const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as { lines: unknown[] };
        expect(onDisk.lines).toHaveLength(3);
        expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
});
