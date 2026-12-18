import { cn } from '@/lib/utils';
import type { HoursSegment, HoursTone } from '@/components/wishlist/wishlistHours';

/**
 * Colours for the compact hours labels:
 * worked stays grey, wished is a light green, planned a dark green.
 */
export const HOURS_TONE_CLASSES: Record<HoursTone, string> = {
    worked: 'text-slate-500',
    planned: 'text-emerald-700',
    wished: 'text-emerald-400',
    weekends: 'text-slate-400',
    target: 'text-indigo-600',
};

interface HoursSegmentsProps {
    segments: HoursSegment[];
    /** Applies to the wrapping element; tones are set per segment. */
    className?: string;
    /** Optional test id for the wrapping element (one per period label). */
    testId?: string;
    /** Wraps the segments in muted parentheses, e.g. `June (95h+15h)`. */
    parentheses?: boolean;
}

/** Renders a period's hours as coloured, tightly joined segments. */
export default function HoursSegments({ segments, className, testId, parentheses = false }: HoursSegmentsProps) {
    return (
        <span className={cn('tabular-nums', className)} data-testid={testId}>
            {parentheses && <span className="font-normal text-slate-400">(</span>}
            <span className="inline-flex items-baseline gap-1">
                {segments.map((segment) => (
                    <span
                        key={segment.key}
                        className={cn(
                            'font-medium',
                            HOURS_TONE_CLASSES[segment.tone],
                            segment.glue && '-ml-1',
                        )}
                        data-tone={segment.tone}
                    >
                        {segment.text}
                    </span>
                ))}
            </span>
            {parentheses && <span className="font-normal text-slate-400">)</span>}
        </span>
    );
}
