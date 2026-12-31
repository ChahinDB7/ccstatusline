import {
    describe,
    expect,
    it
} from 'vitest';

import defaultConfig from '../../../default_config/settings.json';
import {
    CURRENT_VERSION,
    SettingsSchema
} from '../../types/Settings';
import { hasInvalidColorTiers } from '../color-tiers';
import { BROKEN_SETTINGS_WARNING_ID } from '../config';
import { isKnownWidgetType } from '../widgets';

// default_config/settings.json gets replaced whenever the defaults change, so
// these check that the file is usable, not what layout it holds.
describe('default_config/settings.json', () => {
    const parsed = SettingsSchema.parse(defaultConfig);

    // A setting added after the template was saved gets its schema default, so
    // parsed can hold more than the file. It must never hold less.
    it('loses nothing when parsed, so there are no misspelled keys', () => {
        expect(parsed).toMatchObject(defaultConfig);
    });

    it('is on the current settings version', () => {
        expect(defaultConfig.version).toBe(CURRENT_VERSION);
    });

    it('has no leftover update message', () => {
        expect(parsed.updatemessage).toBeUndefined();
    });

    // defaults:save right after a broken file was replaced would pick this up
    it('is not the broken-file warning layout', () => {
        expect(parsed.lines.flat().map(item => item.id)).not.toContain(BROKEN_SETTINGS_WARNING_ID);
    });

    it('only uses known widgets and valid color tiers', () => {
        const items = parsed.lines.flat();

        expect(items.filter(item => !isKnownWidgetType(item.type))).toEqual([]);
        expect(items.filter(item => hasInvalidColorTiers(item))).toEqual([]);
    });
});
