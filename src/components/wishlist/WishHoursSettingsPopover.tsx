import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
    HOURS_METRIC_LABELS,
    HOURS_PERIOD_LABELS,
    HOURS_METRIC_TOOLTIPS,
} from '@/components/wishlist/wishlistHours';
import type { HoursMetric, HoursPeriod, WishlistHoursSettings } from '@/components/wishlist/wishlistHours';

const METRICS: HoursMetric[] = ['worked', 'planned', 'wished', 'weekends', 'target'];
const PERIODS: HoursPeriod[] = ['week', 'month', 'both'];

interface WishHoursSettingsPopoverProps {
    settings: WishlistHoursSettings;
    onChange: (next: WishlistHoursSettings) => void;
}

/**
 * Gear for the optional hours summary in the Wunschkiste. Shared by the year
 * view and the month overview so the trigger is in the same place in both.
 */
export default function WishHoursSettingsPopover({ settings, onChange }: WishHoursSettingsPopoverProps) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    variant={settings.enabled ? 'default' : 'outline'}
                    size="sm"
                    className="h-8 gap-2"
                    data-testid="wishlist-hours-settings-trigger"
                >
                    <Clock className="w-4 h-4" />
                    <span className="hidden sm:inline">Stunden</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 space-y-3">
                <label className="flex items-center justify-between gap-2 text-sm font-medium cursor-pointer select-none">
                    Stunden anzeigen
                    <input
                        type="checkbox"
                        checked={settings.enabled}
                        onChange={(e) => { onChange({ ...settings, enabled: e.target.checked }); }}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        data-testid="wishlist-hours-enabled"
                    />
                </label>

                {settings.enabled && (
                    <>
                        <div className="space-y-1 border-t border-slate-100 pt-2">
                            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Zeitraum</div>
                            {PERIODS.map((period) => (
                                <label key={period} className="flex items-center gap-2 text-sm cursor-pointer select-none">
                                    <input
                                        type="radio"
                                        name="wishlist-hours-period"
                                        checked={settings.period === period}
                                        onChange={() => { onChange({ ...settings, period }); }}
                                        className="border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                        data-testid={`wishlist-hours-period-${period}`}
                                    />
                                    {HOURS_PERIOD_LABELS[period]}
                                </label>
                            ))}
                        </div>

                        <div className="space-y-1 border-t border-slate-100 pt-2">
                            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Kennzahlen</div>
                            {METRICS.map((metric) => (
                                <label
                                    key={metric}
                                    className="flex items-center gap-2 text-sm cursor-pointer select-none"
                                    title={HOURS_METRIC_TOOLTIPS[metric]}
                                >
                                    <input
                                        type="checkbox"
                                        checked={settings.metrics[metric]}
                                        onChange={(e) => { onChange({
                                            ...settings,
                                            metrics: { ...settings.metrics, [metric]: e.target.checked },
                                        }); }}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                        data-testid={`wishlist-hours-metric-${metric}`}
                                    />
                                    {HOURS_METRIC_LABELS[metric]}
                                </label>
                            ))}
                        </div>
                    </>
                )}
            </PopoverContent>
        </Popover>
    );
}
