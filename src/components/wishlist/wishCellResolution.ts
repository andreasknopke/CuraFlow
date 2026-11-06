import { format } from 'date-fns';
import { isWishOnDate } from '@/utils/wishRange';
import type { WishRequest } from '@/types';

/** Thick red diagonal line drawn over a service colour to mark an avoided service. */
export const AVOID_STRIKE_STYLE = {
    backgroundImage: 'linear-gradient(to top right, transparent calc(50% - 1.5px), #dc2626 calc(50% - 1.5px), #dc2626 calc(50% + 1.5px), transparent calc(50% + 1.5px))',
} as const;

/**
 * Mehrere Dienstwünsche am selben Tag: der Platz wird in gleich breite
 * Farbsegmente geteilt (harte Stopps, kein Verlauf), damit alle Dienste
 * erkennbar sind. Ein einzelner Wunsch ergibt `undefined` — dann bleibt es bei
 * der einfarbigen Fläche.
 */
export const buildServiceColorStripes = (colors: ReadonlyArray<string>): string | undefined => {
    const usable = colors.filter((color) => typeof color === 'string' && color.length > 0);
    if (usable.length < 2) return undefined;

    const step = 100 / usable.length;
    const stops = usable.map((color, index) => {
        const from = (index * step).toFixed(4);
        const to = ((index + 1) * step).toFixed(4);
        return `${color} ${from}% ${to}%`;
    });
    return `linear-gradient(90deg, ${stops.join(', ')})`;
};

/**
 * Alle Dienstwünsche eines Tages, die die Zelle einfärben sollen.
 *
 * Abgelehnte Wünsche bleiben außen vor (sie sind keine Planungsabsicht mehr),
 * „Kein Dienst“ ebenfalls — es hat keine Dienstfarbe und gewinnt in der
 * Auflösung ohnehin.
 */
export const collectDayServiceWishes = (
    wishes: WishRequest[],
    dateValue: string | Date,
): WishRequest[] => wishes.filter((wish) => (
    (wish.type === 'service' || wish.type === 'avoid_service')
    && Boolean(wish.position)
    && wish.status !== 'rejected'
    && isWishOnDate(wish, dateValue)
));

/**
 * Restrict wishes to the "Ansichtsfilter" selection above the wishlist.
 *
 * An empty selection means "Alle anzeigen": every wish stays visible. Once a
 * service is selected, only wishes for that service remain — including the
 * matching "Dienst vermeiden" wish, which carries the same position.
 * "Kein Dienst" has no position and is therefore hidden while filtering.
 */
export const filterWishesByService = (
    wishes: WishRequest[],
    serviceFilters?: string[] | null,
): WishRequest[] => {
    if (!serviceFilters || serviceFilters.length === 0) return wishes;
    return wishes.filter(
        (wish) => (wish.type === 'service' || wish.type === 'avoid_service')
            && wish.position != null
            && serviceFilters.includes(wish.position),
    );
};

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
