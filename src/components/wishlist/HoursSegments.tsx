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
    /**
     * `inline` renders every segment on one line. `stacked` places the target
     * below the scheduled hours with a rule between them (ist/soll), so the
     * ratio neither wraps nor needs parentheses in a narrow column.
     */
    layout?: 'inline' | 'stacked';
}

function renderSegment(segment: HoursSegment) {
    return (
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
    );
}

/** Renders a period's hours as coloured, tightly joined segments. */
export default function HoursSegments({
    segments,
    className,
    testId,
    parentheses = false,
    layout = 'inline',
}: HoursSegmentsProps) {
    if (layout === 'stacked') {
        const targetIndex = segments.findIndex((segment) => segment.key === 'target');
        if (targetIndex === -1) {
            return (
                <span className={cn('tabular-nums whitespace-nowrap', className)} data-testid={testId}>
                    <span className="inline-flex items-baseline gap-1">{segments.map(renderSegment)}</span>
                </span>
            );
        }

        const numerator = segments.slice(0, targetIndex);
        const target = segments[targetIndex];
        const trailing = segments.slice(targetIndex + 1);
        // The inline form prefixes the target with `/`; the stacked form puts
        // it under a rule, so the slash would be a second divider.
        const targetText = target.text.replace(/^\//, '');

        return (
            <span
                className={cn('inline-flex flex-col items-stretch leading-none tabular-nums whitespace-nowrap', className)}
                data-testid={testId}
            >
                <span className="inline-flex items-baseline justify-end gap-1">
                    {numerator.map(renderSegment)}
                </span>
                <span className="my-px block border-t border-slate-300" aria-hidden="true" />
                <span className="inline-flex items-baseline justify-end gap-1">
                    <span
                        className={cn('font-medium', HOURS_TONE_CLASSES[target.tone])}
                        data-tone={target.tone}
                    >
                        {targetText}
                    </span>
                    {trailing.map(renderSegment)}
                </span>
            </span>
        );
    }

    return (
        <span className={cn('tabular-nums', className)} data-testid={testId}>
            {parentheses && <span className="font-normal text-slate-400">(</span>}
            <span className="inline-flex items-baseline gap-1">
                {segments.map(renderSegment)}
            </span>
            {parentheses && <span className="font-normal text-slate-400">)</span>}
        </span>
    );
}
