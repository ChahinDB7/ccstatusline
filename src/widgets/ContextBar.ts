import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { areColorTiersEnabled } from '../utils/color-tiers';
import { getContextWindowMetrics } from '../utils/context-window';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';
import { makeUsageProgressBar } from '../utils/usage';

import {
    getColorTiersKeybind,
    renderColorTiersEditor
} from './shared/color-tiers-editor';

type DisplayMode = 'progress' | 'progress-short';

function getDisplayMode(item: WidgetItem): DisplayMode {
    return item.metadata?.display === 'progress' ? 'progress' : 'progress-short';
}

function formatTokens(n: number): string {
    const k = Math.round(n / 1000);
    if (k < 1000) {
        return `${k}k`;
    }
    const m = Math.round(n / 100000) / 10;
    return Number.isInteger(m) ? `${m}m` : `${m.toFixed(1)}m`;
}

interface ContextUsage {
    used: number;
    total: number;
    percent: number;
}

function getContextUsage(context: RenderContext): ContextUsage | null {
    if (context.isPreview) {
        return { used: 50000, total: 200000, percent: 25 };
    }

    const contextWindowMetrics = getContextWindowMetrics(context.data);

    let total = contextWindowMetrics.windowSize;
    let used = contextWindowMetrics.contextLengthTokens;

    if (used === null && context.tokenMetrics) {
        used = context.tokenMetrics.contextLength;
    }

    if (total === null && context.tokenMetrics) {
        const modelIdentifier = getModelContextIdentifier(context.data?.model);
        total = getContextConfig(modelIdentifier).maxTokens;
    }

    if (used === null || total === null || total <= 0) {
        return null;
    }

    return {
        used,
        total,
        percent: Math.max(0, Math.min(100, (used / total) * 100))
    };
}

export class ContextBarWidget implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Shows context usage as a progress bar'; }
    getDisplayName(): string { return 'Context Bar'; }
    getCategory(): string { return 'Context'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const mode = getDisplayMode(item);
        const modifiers: string[] = [];

        if (mode === 'progress-short') {
            modifiers.push('short bar');
        }
        if (areColorTiersEnabled(item)) {
            modifiers.push('color tiers');
        }

        return {
            displayText: this.getDisplayName(),
            modifierText: modifiers.length > 0 ? `(${modifiers.join(', ')})` : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action !== 'toggle-progress') {
            return null;
        }

        const currentMode = getDisplayMode(item);
        const nextMode: DisplayMode = currentMode === 'progress-short' ? 'progress' : 'progress-short';

        return {
            ...item,
            metadata: {
                ...(item.metadata ?? {}),
                display: nextMode
            }
        };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const displayMode = getDisplayMode(item);
        const barWidth = displayMode === 'progress' ? 22 : 11;

        const usage = getContextUsage(context);

        if (!usage) {
            return null;
        }

        const { used, total, percent } = usage;
        return `${makeUsageProgressBar(percent, barWidth)} ${formatTokens(used)}/${formatTokens(total)} (${Math.round(percent)}%)`;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'p', label: '(p)rogress toggle', action: 'toggle-progress' },
            getColorTiersKeybind()
        ];
    }

    renderEditor(props: WidgetEditorProps): React.ReactElement {
        return renderColorTiersEditor(props);
    }

    getColorTierPercent(context: RenderContext): number | null {
        return getContextUsage(context)?.percent ?? null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
