import * as fs from 'fs';
import * as path from 'path';

import { getClaudeConfigDir } from './claude-settings';
import { parseJsonlLine } from './jsonl-lines';

// How long after /rc we still treat it as connecting, and how long we wait
const CONNECT_WINDOW_MS = 3000;
const CONNECT_WAIT_MS = 5000;
const POLL_MS = 100;
const TRANSCRIPT_TAIL_BYTES = 64 * 1024;

interface LocalCommandEntry {
    type?: string;
    subtype?: string;
    content?: string;
    timestamp?: string;
}

interface SessionRegistryEntry {
    sessionId?: unknown;
    startedAt?: unknown;
    bridgeSessionId?: unknown;
}

function readRegistryEntry(filePath: string): SessionRegistryEntry | null {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as SessionRegistryEntry | null;
    } catch {
        return null;
    }
}

// Registry file of the Claude Code process that ran us. Without CLAUDE_PID,
// take the newest process that has this session id.
function findRegistryEntry(sessionsDir: string, sessionId: string): SessionRegistryEntry | null {
    const claudePid = process.env.CLAUDE_PID;
    if (claudePid) {
        const own = readRegistryEntry(path.join(sessionsDir, `${claudePid}.json`));
        if (own?.sessionId === sessionId) {
            return own;
        }
    }

    let fileNames: string[];
    try {
        fileNames = fs.readdirSync(sessionsDir);
    } catch {
        return null;
    }

    return fileNames
        .filter(fileName => fileName.endsWith('.json'))
        .map(fileName => readRegistryEntry(path.join(sessionsDir, fileName)))
        .filter(entry => entry?.sessionId === sessionId)
        .sort((a, b) => Number(b?.startedAt ?? 0) - Number(a?.startedAt ?? 0))[0] ?? null;
}

/**
 * The status line payload has nothing about Remote Control, so read Claude
 * Code's registry of running processes (<config dir>/sessions/<pid>.json).
 * bridgeSessionId is set there while Remote Control is on and null after a
 * disconnect. The registry is undocumented, so if anything looks off we
 * report "not connected".
 */
export function isRemoteControlConnected(sessionId: string | undefined): boolean {
    if (!sessionId) {
        return false;
    }

    const entry = findRegistryEntry(path.join(getClaudeConfigDir(), 'sessions'), sessionId);
    return typeof entry?.bridgeSessionId === 'string' && entry.bridgeSessionId !== '';
}

// Transcripts get big and we only care about the last few lines
function readTailLines(filePath: string): string[] {
    const fd = fs.openSync(filePath, 'r');
    try {
        const { size } = fs.fstatSync(fd);
        const buffer = Buffer.alloc(Math.min(size, TRANSCRIPT_TAIL_BYTES));
        const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, size - buffer.length);
        return buffer.toString('utf-8', 0, bytesRead).split('\n');
    } finally {
        fs.closeSync(fd);
    }
}

// True if the last Remote Control command ran just now and wasn't a disconnect
function isConnecting(transcriptPath: string): boolean {
    let lines: string[];
    try {
        lines = readTailLines(transcriptPath);
    } catch {
        return false;
    }

    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (!line?.includes('"local_command"')) {
            continue;
        }

        const entry = parseJsonlLine(line) as LocalCommandEntry | null;
        if (entry?.type !== 'system' || entry.subtype !== 'local_command') {
            continue;
        }
        if (entry.content?.includes('Remote Control disconnected')) {
            return false;
        }
        if (entry.content?.startsWith('<command-name>/remote-control</command-name>')) {
            return Date.now() - Date.parse(entry.timestamp ?? '') < CONNECT_WINDOW_MS;
        }
    }

    return false;
}

/**
 * Claude Code runs the status line right after /rc, about a second before
 * Remote Control is up, and doesn't run it again until the next refresh. In
 * that case hold the render until the connection shows up in the registry.
 */
export async function waitForRemoteControl(
    sessionId: string | undefined,
    transcriptPath: string | undefined,
    waitMs = CONNECT_WAIT_MS
): Promise<void> {
    if (!sessionId || !transcriptPath || isRemoteControlConnected(sessionId) || !isConnecting(transcriptPath)) {
        return;
    }

    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline && !isRemoteControlConnected(sessionId)) {
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
}
