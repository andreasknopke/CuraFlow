import { format } from 'date-fns';
import { isWishOnDate } from '@/utils/wishRange';
import type { WishRequest } from '@/types';

/** Thick red diagonal line drawn over a service colour to mark an avoided service. */
export const AVOID_STRIKE_STYLE = {
    backgroundImage: 'linear-gradient(to top right, transparent calc(50% - 1.5px), #dc2626 calc(50% - 1.5px), #dc2626 calc(50% + 1.5px), transparent calc(50% + 1.5px))',
} as const;

/**
 * Resolve which wish is displayed for a doctor/date cell in the month
 * overview. A global "Kein Dienst" wish takes precedence, followed by a
 * service-specific avoidance wish, then a positive service wish.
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

    const avoidedServiceWish = doctorDateWishes.find(
        (w) => w.type === 'avoid_service' && w.position != null
            && (activeList.length === 0 || activeList.includes(w.position)),
    );
    if (avoidedServiceWish) return avoidedServiceWish;

    if (activeList.length === 0) {
        return doctorDateWishes.find((w) => w.type === 'service') || doctorDateWishes[0];
    }

    return doctorDateWishes.find((w) => w.type === 'service' && w.position != null && activeList.includes(w.position));
};
