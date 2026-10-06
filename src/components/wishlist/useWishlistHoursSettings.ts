import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';
import {
    DEFAULT_WISHLIST_HOURS_SETTINGS,
    parseWishlistHoursSettings,
    serializeWishlistHoursSettings,
} from '@/components/wishlist/wishlistHours';
import type { WishlistHoursSettings } from '@/components/wishlist/wishlistHours';

/**
 * Shared state for the optional hours summary in the Wunschkiste.
 *
 * Used by both the year view (per employee) and the month overview (all staff)
 * so a single user preference drives both. Persisted in
 * `app_users.wish_hours_display`.
 */
export function useWishlistHoursSettings() {
    const [settings, setSettings] = useState<WishlistHoursSettings>(DEFAULT_WISHLIST_HOURS_SETTINGS);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            try {
                const user = await api.me() as Record<string, unknown> | null;
                const stored = user?.wish_hours_display;
                if (!cancelled && stored !== undefined && stored !== null) {
                    setSettings(parseWishlistHoursSettings(stored));
                }
            } catch (e) {
                console.error('Could not load wish hours settings', e);
            }
        };
        load();
        return () => { cancelled = true; };
    }, []);

    const update = useCallback(async (next: WishlistHoursSettings) => {
        setSettings(next);
        try {
            await api.updateMe({ data: { wish_hours_display: serializeWishlistHoursSettings(next) } });
        } catch (e) {
            console.error('Could not save wish hours settings', e);
        }
    }, []);

    return { settings, update };
}
