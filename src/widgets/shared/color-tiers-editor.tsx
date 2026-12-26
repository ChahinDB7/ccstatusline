import {
    Box,
    Text,
    useInput
} from 'ink';
import React, { useState } from 'react';

import { getColorLevelString } from '../../types/ColorLevel';
import type { ColorTier } from '../../types/ColorTiers';
import type {
    CustomKeybind,
    WidgetEditorProps
} from '../../types/Widget';
import {
    areColorTiersEnabled,
    getColorTiers,
    getDefaultColorTiers,
    hasInvalidColorTiers
} from '../../utils/color-tiers';
import {
    applyColors,
    getAvailableColorsForUI,
    getColorDisplayName
} from '../../utils/colors';
import { makeUsageProgressBar } from '../../utils/usage';

export const EDIT_COLOR_TIERS_ACTION = 'edit-color-tiers';

const SAMPLE_BAR_WIDTH = 11;

export function getColorTiersKeybind(): CustomKeybind {
    return { key: 't', label: '(t) color tiers', action: EDIT_COLOR_TIERS_ACTION, highlight: true };
}

export function renderColorTiersEditor(props: WidgetEditorProps): React.ReactElement {
    return <ColorTiersEditor {...props} />;
}

function cycleColor(current: string, direction: 1 | -1): string {
    const colors = getAvailableColorsForUI().map(color => color.value).filter(Boolean);
    const index = colors.indexOf(current);
    // A custom ansi256 or hex color isn't in the list, so start from the nearest end
    const nextIndex = index === -1
        ? (direction === 1 ? 0 : colors.length - 1)
        : (index + direction + colors.length) % colors.length;
    return colors[nextIndex] ?? current;
}

const ColorTiersEditor: React.FC<WidgetEditorProps> = ({ widget, onComplete, onCancel, settings }) => {
    const [enabled, setEnabled] = useState(() => areColorTiersEnabled(widget));
    const [tiers, setTiers] = useState<ColorTier[]>(() => getColorTiers(widget));
    const [selectedIndex, setSelectedIndex] = useState(0);

    const colorLevel = getColorLevelString(settings?.colorLevel);
    const hasForegroundOverride = Boolean(settings?.overrideForegroundColor && settings.overrideForegroundColor !== 'none');

    const changeSelectedColor = (direction: 1 | -1) => {
        setTiers(prev => prev.map((tier, index) => index === selectedIndex
            ? { ...tier, color: cycleColor(tier.color, direction) }
            : tier));
    };

    useInput((input, key) => {
        if (key.return) {
            onComplete({ ...widget, colorTiers: { enabled, tiers } });
        } else if (key.escape) {
            onCancel();
        } else if (key.upArrow) {
            setSelectedIndex(prev => (prev - 1 + tiers.length) % tiers.length);
        } else if (key.downArrow) {
            setSelectedIndex(prev => (prev + 1) % tiers.length);
        } else if (key.leftArrow) {
            changeSelectedColor(-1);
        } else if (key.rightArrow) {
            changeSelectedColor(1);
        } else if (input === ' ') {
            setEnabled(prev => !prev);
        } else if (input === 'r' && !key.ctrl) {
            setTiers(getDefaultColorTiers());
            setSelectedIndex(0);
        }
    });

    return (
        <Box flexDirection='column'>
            <Box>
                <Text bold>Color Tiers </Text>
                <Text bold color={enabled ? 'green' : 'red'}>{enabled ? '[ON]' : '[OFF]'}</Text>
            </Box>
            <Text dimColor>Space on/off, ↑↓ select tier, ←→ change color, (r)eset to defaults, Enter apply, ESC cancel</Text>
            <Box marginTop={1} flexDirection='column'>
                {tiers.map((tier, index) => {
                    const isSelected = index === selectedIndex;
                    const sample = `${makeUsageProgressBar(tier.max, SAMPLE_BAR_WIDTH)} ${getColorDisplayName(tier.color)}`;
                    return (
                        <Box key={tier.min}>
                            <Box width={3}>
                                <Text color='green'>{isSelected ? '▶ ' : '  '}</Text>
                            </Box>
                            <Box width={9}>
                                <Text color={isSelected ? 'green' : undefined}>{`${tier.min}-${tier.max}%`}</Text>
                            </Box>
                            <Text>{applyColors(sample, tier.color, undefined, false, colorLevel)}</Text>
                        </Box>
                    );
                })}
            </Box>
            <Box marginTop={1} flexDirection='column'>
                <Text dimColor>
                    {enabled
                        ? 'The color follows how full the context is.'
                        : 'Off: the widget keeps its color from Edit Colors.'}
                </Text>
                {hasInvalidColorTiers(widget) && (
                    <Text color='yellow'>⚠ The tiers in settings.json are not valid, so the defaults are used. Enter replaces them.</Text>
                )}
                {hasForegroundOverride && (
                    <Text color='yellow'>⚠ The global foreground override is active and wins over color tiers.</Text>
                )}
            </Box>
        </Box>
    );
};
