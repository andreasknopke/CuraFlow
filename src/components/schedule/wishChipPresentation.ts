/**
 * CuraFlow — wish marker on the "Verfügbar" chip of the Wochenplan
 *
 * The row is the only place where the planner sees, at a glance, what an
 * employee wished for that day. A flat green/red background hid *which* service
 * was meant, so the chip now carries the same service colour as the Wunschkiste
 * and draws the red diagonal for an avoidance wish.
 *
 * Several wishes on one day share the chip: the background becomes equal
 * vertical segments (one per wish) instead of picking one of them arbitrarily.
 * The hover text always names every wish, so the colour is a hint and never the
 * only information.
 *
 * @module components/schedule/wishChipPresentation
 */

/** A background/foreground pair, matching `ResolvedColor` in utils/scheduleColors. */
export interface WishChipColor {
  bg: string;
  text: string;
}

/** The wish fields the chip needs. Accepts a full `WishRequest`. */
export interface WishChipWish {
  type?: string | null;
  position?: string | null;
  status?: string | null;
  priority?: string | null;
  reason?: string | null;
}

export interface WishChipPresentation {
  /** Chip background/foreground; `null` keeps the role colour. */
  style: { backgroundColor: string; color: string; backgroundImage?: string } | null;
  /** Red diagonal over the chip: something about this day is to be avoided. */
  showStrike: boolean;
  /** Outline so the chip still reads as "has a wish" in a printed plan. */
  ringClass: string;
  /** Hover text; always lists every wish of that day. */
  title: string;
}

/** Red is reserved for "kein Dienst" — same rule as in the Wunschkiste. */
export const NO_SERVICE_WISH_COLOR: WishChipColor = { bg: '#fee2e2', text: '#991b1b' };

const STATUS_LABELS: Record<string, string> = {
  pending: 'ausstehend',
  noted: 'vermerkt',
  approved: 'genehmigt',
  rejected: 'abgelehnt',
  cancellation_requested: 'Storno angefragt',
};

const RING_BY_TYPE: Record<string, string> = {
  service: 'ring-1 ring-green-500',
  avoid_service: 'ring-1 ring-rose-500',
  no_service: 'ring-1 ring-red-500',
};

interface WishSegment {
  color: WishChipColor;
  strike: boolean;
  label: string;
  ringClass: string;
}

const wishLabel = (wish: WishChipWish): string => {
  if (wish.type === 'avoid_service') return `Dienst vermeiden: ${wish.position ?? 'Dienst'}`;
  if (wish.type === 'no_service') return 'Kein Dienst';
  return `Dienstwunsch: ${wish.position ?? 'Beliebiger Dienst'}`;
};

const segmentFor = (wish: WishChipWish, colorFor: (position: string | null | undefined) => WishChipColor): WishSegment => {
  const type = String(wish.type ?? 'service');
  if (type === 'no_service') {
    return { color: NO_SERVICE_WISH_COLOR, strike: true, label: wishLabel(wish), ringClass: RING_BY_TYPE.no_service };
  }
  return {
    color: colorFor(wish.position),
    strike: type === 'avoid_service',
    label: wishLabel(wish),
    ringClass: RING_BY_TYPE[type] ?? RING_BY_TYPE.service,
  };
};

/**
 * Equal vertical stripes, one per wish. Hard colour stops (no fade) keep the
 * boundary readable at chip size; a single wish stays a plain background.
 */
const buildStripedBackground = (colors: ReadonlyArray<string>): string | undefined => {
  if (colors.length < 2) return undefined;
  const step = 100 / colors.length;
  const stops = colors.map((color, index) => {
    const from = (index * step).toFixed(4);
    const to = ((index + 1) * step).toFixed(4);
    return `${color} ${from}% ${to}%`;
  });
  return `linear-gradient(90deg, ${stops.join(', ')})`;
};

/**
 * @param name      Employee name, first line of the hover text.
 * @param wishes    All wishes of this employee on that day, already filtered
 *                  to non-rejected ones.
 * @param colorFor  Service colour resolver (see `resolveWishServiceColor`).
 */
export const resolveWishChipPresentation = (
  name: string,
  wishes: ReadonlyArray<WishChipWish> = [],
  colorFor: (position: string | null | undefined) => WishChipColor,
): WishChipPresentation => {
  if (wishes.length === 0) {
    return { style: null, showStrike: false, ringClass: '', title: name };
  }

  const segments = wishes.map((wish) => segmentFor(wish, colorFor));
  const [primary] = segments;

  return {
    style: {
      backgroundColor: primary.color.bg,
      color: primary.color.text,
      backgroundImage: buildStripedBackground(segments.map((segment) => segment.color.bg)),
    },
    showStrike: segments.some((segment) => segment.strike),
    ringClass: primary.ringClass,
    title: [
      name,
      ...segments.map((segment, index) => {
        const status = STATUS_LABELS[String(wishes[index].status ?? 'pending')];
        return status ? `${segment.label} (${status})` : segment.label;
      }),
      ...wishes.flatMap((wish) => [
        ...(wish.priority === 'high' ? ['Hohe Priorität'] : []),
        ...(wish.reason ? [`Grund: ${wish.reason}`] : []),
      ]),
    ].join('\n'),
  };
};
