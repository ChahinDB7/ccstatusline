import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import defaultConfig from '../../default_config/settings.json';
import {
    CURRENT_VERSION,
    MIN_LINE_COUNT,
    SettingsSchema,
    SettingsSchema_v1,
    type Settings
} from '../types/Settings';
import type { WidgetItem } from '../types/Widget';

import {
    migrateConfig,
    needsMigration
} from './migrations';
import { upgradeLegacyWidgetTypes } from './widgets';

// Use fs.promises directly (always available in modern Node.js)
const readFile = fs.promises.readFile;
const writeFile = fs.promises.writeFile;
const mkdir = fs.promises.mkdir;

const DEFAULT_SETTINGS_PATH = path.join(os.homedir(), '.config', 'ccstatusline', 'settings.json');

let settingsPath = DEFAULT_SETTINGS_PATH;

export const BROKEN_SETTINGS_WARNING_ID = 'broken-settings-warning';

export function initConfigPath(filePath?: string): void {
    settingsPath = filePath ? path.resolve(filePath) : DEFAULT_SETTINGS_PATH;
}

export function getConfigPath(): string {
    return settingsPath;
}

export function isCustomConfigPath(): boolean {
    return settingsPath !== DEFAULT_SETTINGS_PATH;
}

/**
 * Pads the status lines up to `minimum` entries with empty lines so the editor
 * always offers that many slots. Existing lines are kept as-is and extra lines
 * are never dropped, so a config with more lines keeps all of them. Empty lines
 * render nothing, so this never changes what the status line actually shows.
 */
export function ensureMinimumLines(lines: WidgetItem[][], minimum: number = MIN_LINE_COUNT): WidgetItem[][] {
    if (lines.length >= minimum) {
        return lines;
    }
    const padded = [...lines];
    while (padded.length < minimum) {
        padded.push([]);
    }
    return padded;
}

interface SettingsPaths {
    configDir: string;
    settingsPath: string;
    settingsBackupPath: string;
}

function getSettingsPaths(): SettingsPaths {
    const configDir = path.dirname(settingsPath);
    const parsedPath = path.parse(settingsPath);
    const backupBaseName = parsedPath.ext
        ? `${parsedPath.name}.bak`
        : `${parsedPath.base}.bak`;

    return {
        configDir,
        settingsPath,
        settingsBackupPath: path.join(configDir, backupBaseName)
    };
}

async function writeSettingsJson(settings: unknown, paths: SettingsPaths): Promise<void> {
    await mkdir(paths.configDir, { recursive: true });
    await writeFile(paths.settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
}

async function backupBadSettings(paths: SettingsPaths): Promise<boolean> {
    try {
        const content = await readFile(paths.settingsPath, 'utf-8');
        await writeFile(paths.settingsBackupPath, content, 'utf-8');
        console.error(`Bad settings backed up to ${paths.settingsBackupPath}`);
        return true;
    } catch (error) {
        console.error('Failed to backup bad settings:', error);
        return false;
    }
}

// existsSync() is also false for a dangling link or a folder we can't open.
// Those are broken, not missing, so they must not get the default_config layout.
function isMissing(filePath: string): boolean {
    try {
        fs.lstatSync(filePath);
        return false;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT';
    }
}

function prepareLines(settings: Settings): Settings {
    return {
        ...settings,
        lines: ensureMinimumLines(upgradeLegacyWidgetTypes(settings.lines))
    };
}

async function writeNewSettings(settings: Settings, paths: SettingsPaths): Promise<Settings> {
    try {
        await writeSettingsJson(settings, paths);
        console.error(`Default settings written to ${paths.settingsPath}`);
    } catch (error) {
        console.error('Failed to write default settings:', error);
    }

    return prepareLines(settings);
}

// What a new install starts with: default_config/settings.json. The build puts
// that file inside dist/, so rebuild after changing it.
async function writeDefaultSettings(paths: SettingsPaths): Promise<Settings> {
    return await writeNewSettings(SettingsSchema.parse(defaultConfig), paths);
}

// Shown for a broken settings file. Deliberately not the default_config layout:
// it's the plain built-in one with a red warning on top, so it's easy to spot.
// Keep the warning short, an 80 column terminal only has room for 40 characters.
function getBrokenFileSettings(warningText: string): Settings {
    const builtIn = SettingsSchema.parse({});
    const warning: WidgetItem = {
        id: BROKEN_SETTINGS_WARNING_ID,
        type: 'custom-text',
        color: 'brightWhite',
        backgroundColor: 'bgRed',
        bold: true,
        customText: warningText
    };

    // Drop the last empty line so the line count stays the same
    return { ...builtIn, lines: [[warning], ...builtIn.lines.slice(0, -1)] };
}

async function recoverWithDefaults(paths: SettingsPaths): Promise<Settings> {
    const fileName = path.basename(paths.settingsPath);

    // Never overwrite a file that could not be copied first
    if (!await backupBadSettings(paths))
        return prepareLines(getBrokenFileSettings(`BROKEN ${fileName}, backup failed`));

    const backupName = path.basename(paths.settingsBackupPath);
    return await writeNewSettings(getBrokenFileSettings(`BROKEN ${fileName}, see ${backupName}`), paths);
}

export async function loadSettings(): Promise<Settings> {
    const paths = getSettingsPaths();

    try {
        if (isMissing(paths.settingsPath))
            return await writeDefaultSettings(paths);

        const content = await readFile(paths.settingsPath, 'utf-8');
        let rawData: unknown;

        try {
            rawData = JSON.parse(content);
        } catch {
            // If we can't parse the JSON, backup and write defaults
            console.error('Failed to parse settings.json, backing up and using defaults');
            return await recoverWithDefaults(paths);
        }

        // Check if this is a v1 config (no version field)
        const hasVersion = typeof rawData === 'object' && rawData !== null && 'version' in rawData;
        if (!hasVersion) {
            // Parse as v1 to validate before migration
            const v1Result = SettingsSchema_v1.safeParse(rawData);
            if (!v1Result.success) {
                console.error('Invalid v1 settings format:', v1Result.error);
                return await recoverWithDefaults(paths);
            }

            // Migrate v1 to current version and save the migrated settings back to disk
            rawData = migrateConfig(rawData, CURRENT_VERSION);
            await writeSettingsJson(rawData, paths);
        } else if (needsMigration(rawData, CURRENT_VERSION)) {
            // Handle migrations for versioned configs (v2+) and save the migrated settings back to disk
            rawData = migrateConfig(rawData, CURRENT_VERSION);
            await writeSettingsJson(rawData, paths);
        }

        // At this point, data should be in current format with version field
        // Parse with main schema which will apply all defaults
        const result = SettingsSchema.safeParse(rawData);
        if (!result.success) {
            console.error('Failed to parse settings:', result.error);
            return await recoverWithDefaults(paths);
        }

        return prepareLines(result.data);
    } catch (error) {
        // Any other error, backup and write defaults
        console.error('Error loading settings:', error);
        return await recoverWithDefaults(paths);
    }
}

export async function saveSettings(settings: Settings): Promise<void> {
    const paths = getSettingsPaths();

    // Always include version when saving
    const settingsWithVersion = {
        ...settings,
        version: CURRENT_VERSION
    };

    await writeSettingsJson(settingsWithVersion, paths);

    // Sync widget hooks to Claude settings
    try {
        const { syncWidgetHooks } = await import('./hooks');
        await syncWidgetHooks(settings);
    } catch { /* ignore hook sync failures */ }
}
