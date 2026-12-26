import { z } from 'zod';

// One slot of the 0-100% range. Both ends are included.
export const ColorTierSchema = z.object({
    min: z.number().int().min(0).max(100),
    max: z.number().int().min(0).max(100),
    color: z.string()
});

// People edit this by hand. tiers stays unknown here so a typo in it can't fail
// the whole settings file, which would reset everything to defaults.
// parseColorTiers() does the real check.
export const ColorTiersSchema = z.object({
    enabled: z.boolean().catch(false),
    tiers: z.unknown().optional()
});

export type ColorTier = z.infer<typeof ColorTierSchema>;
export type ColorTiers = z.infer<typeof ColorTiersSchema>;
