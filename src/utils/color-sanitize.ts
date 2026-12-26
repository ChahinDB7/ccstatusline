import type { WidgetItem } from '../types/Widget';

import {
    DEFAULT_COLOR_TIERS,
    getColorForPercent,
    parseColorTiers
} from './color-tiers';
import { getWidget } from './widgets';

function isCustomColor(value: string | undefined): boolean {
    if (!value) {
        return false;
    }

    return value.startsWith('ansi256:') || value.startsWith('hex:');
}

function isIncompatibleForLevel(value: string | undefined, nextLevel: 0 | 1 | 2 | 3): boolean {
    if (!isCustomColor(value)) {
        return false;
    }

    if (nextLevel === 2) {
        return Boolean(value?.startsWith('hex:'));
    }

    if (nextLevel === 3) {
        return Boolean(value?.startsWith('ansi256:'));
    }

    return true;
}

function resetWidgetForegroundToDefault(widget: WidgetItem, nextWidget: WidgetItem): WidgetItem {
    if (widget.type === 'separator' || widget.type === 'flex-separator') {
        return nextWidget;
    }

    const widgetImpl = getWidget(widget.type);
    if (!widgetImpl) {
        return nextWidget;
    }

    return {
        ...nextWidget,
        color: widgetImpl.getDefaultColor()
    };
}

function sanitizeTierColors(widget: WidgetItem, nextLevel: 0 | 1 | 2 | 3): WidgetItem {
    const tiers = parseColorTiers(widget.colorTiers?.tiers);
    if (!widget.colorTiers || !tiers?.some(tier => isIncompatibleForLevel(tier.color, nextLevel))) {
        return widget;
    }

    return {
        ...widget,
        colorTiers: {
            ...widget.colorTiers,
            tiers: tiers.map(tier => isIncompatibleForLevel(tier.color, nextLevel)
                ? { ...tier, color: getColorForPercent(DEFAULT_COLOR_TIERS, tier.min) ?? tier.color }
                : tier)
        }
    };
}

export function hasCustomWidgetColors(lines: WidgetItem[][]): boolean {
    return lines.some(line => line.some(widget => isCustomColor(widget.color)
        || isCustomColor(widget.backgroundColor)
        || parseColorTiers(widget.colorTiers?.tiers)?.some(tier => isCustomColor(tier.color))));
}

export function sanitizeLinesForColorLevel(lines: WidgetItem[][], nextLevel: 0 | 1 | 2 | 3): WidgetItem[][] {
    return lines.map(line => line.map((widget) => {
        let nextWidget: WidgetItem = sanitizeTierColors({ ...widget }, nextLevel);

        if (isIncompatibleForLevel(widget.color, nextLevel)) {
            nextWidget = resetWidgetForegroundToDefault(widget, nextWidget);
        }

        if (isIncompatibleForLevel(widget.backgroundColor, nextLevel)) {
            nextWidget = {
                ...nextWidget,
                backgroundColor: undefined
            };
        }

        return nextWidget;
    }));
}
