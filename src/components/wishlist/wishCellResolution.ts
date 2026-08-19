import { format } from 'date-fns';
import { isWishOnDate } from '@/utils/wishRange';
import type { WishRequest } from '@/types';

/**
 * Resolve which wish is displayed for a doctor/date cell in the month
 * overview. A "Kein Dienst" (no_service) wish takes precedence over a
 * service wish on the same day: it is the stronger statement and matches
 * how the scheduler / Dienstplan display these days.
 *
 * `activeTypes` accepts a single position (legacy) or a list of positions
 * (multi-select service chips above the calendar).
 */
export const resolveWishForCell = (
    wishes: WishRequest[],
    doctorId: string,
    date: Date,
    activeTypes?: string | string[] | null,
): WishRequest | undefined => {
    const activeList = Array.isArray(activeTypes)
        ? activeTypes
        : activeTypes != null
            ? [activeTypes]
            : [];

    const dateStr = format(date, 'yyyy-MM-dd');
    const doctorDateWishes = wishes.filter(
        (w) => w.doctor_id === doctorId && isWishOnDate(w, dateStr),
    );

    // "Kein Dienst" (no_service) wins over a service wish — either global
    // (no position) or for one of the active positions/tabs.
    const noServiceWish = doctorDateWishes.find(
        (w) => w.type === 'no_service'
            && (!w.position || activeList.length === 0 || activeList.includes(w.position)),
    );
    if (noServiceWish) return noServiceWish;

    if (activeList.length === 0) {
        return doctorDateWishes.find((w) => w.type === 'service') || doctorDateWishes[0];
    }

    return doctorDateWishes.find((w) => w.type === 'service' && w.position != null && activeList.includes(w.position));
};
