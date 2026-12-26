import { z } from 'zod';

import {
    ColorTierSchema,
    type ColorTier
} from '../types/ColorTiers';
import type { WidgetItem } from '../types/Widget';

import { isForegroundColor } from './colors';

export const DEFAULT_COLOR_TIERS: readonly ColorTier[] = [
    { min: 0, max: 24, color: 'green' },
    { min: 25, max: 49, color: 'brightYellow' },
    { min: 50, max: 74, color: 'orange' },
    { min: 75, max: 100, color: 'red' }
];

const ColorTierListSchema = z.array(ColorTierSchema).min(1);

export function getDefaultColorTiers(): ColorTier[] {
    return DEFAULT_COLOR_TIERS.map(tier => ({ ...tier }));
}

// Tiers have to run from 0 to 100 in order, with no gaps or overlaps, and every
// color has to exist. Returns null if any of that is off.
export function parseColorTiers(value: unknown): ColorTier[] | null {
    const result = ColorTierListSchema.safeParse(value);
    if (!result.success) {
        return null;
    }

    let nextMin = 0;
    for (const tier of result.data) {
        if (tier.min !== nextMin || tier.max < tier.min || !isForegroundColor(tier.color)) {
            return null;
        }
        nextMin = tier.max + 1;
    }

    return nextMin === 101 ? result.data : null;
}

export function areColorTiersEnabled(item: WidgetItem): boolean {
    return item.colorTiers?.enabled === true;
}

export function getColorTiers(item: WidgetItem): ColorTier[] {
    return parseColorTiers(item.colorTiers?.tiers) ?? getDefaultColorTiers();
}

export function hasInvalidColorTiers(item: WidgetItem): boolean {
    const tiers = item.colorTiers?.tiers;
    return tiers !== undefined && parseColorTiers(tiers) === null;
}

export function getColorForPercent(tiers: readonly ColorTier[], percent: number): string | undefined {
    const rounded = Math.max(0, Math.min(100, Math.round(percent)));
    return tiers.find(tier => rounded >= tier.min && rounded <= tier.max)?.color;
}
