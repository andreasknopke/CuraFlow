import { Moon, Sun, SunDim } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useThemeMode } from '@/components/ThemeModeProvider';
import { DAY_BRIGHTNESS_STEPS } from '@/theme/themeMode';
import type { ThemeMode } from '@/theme/themeMode';
import { cn } from '@/lib/utils';

const MODE_LABELS: Record<ThemeMode, string> = {
    light: 'Hell',
    dark: 'Dunkel',
    system: 'System',
};

/**
 * Sun/moon control for the header: switches between light, dark and system, and
 * — in light mode — adjusts how bright the white surfaces are. Reduces glare on
 * a ward monitor without forcing the whole UI into dark mode.
 */
export default function ThemeToggle() {
    const { mode, brightness, resolvedMode, setMode, setBrightness } = useThemeMode();
    const isDark = resolvedMode === 'dark';

    const brightnessLabel = DAY_BRIGHTNESS_STEPS.find((step) => step.value === brightness)?.label ?? `${brightness} %`;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-slate-500 hover:bg-slate-100"
                    data-testid="theme-toggle-button"
                    aria-label={isDark ? 'Dunkles Design aktiv' : 'Helles Design aktiv'}
                    title={`Design: ${MODE_LABELS[mode]}${isDark ? '' : ` · Helligkeit: ${brightnessLabel}`}`}
                >
                    {isDark ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
                </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Design</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={mode} onValueChange={(value) => { setMode(value as ThemeMode); }}>
                    <DropdownMenuRadioItem value="light" data-testid="theme-mode-light">
                        <Sun className="mr-2 h-4 w-4" />
                        Hell
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark" data-testid="theme-mode-dark">
                        <Moon className="mr-2 h-4 w-4" />
                        Dunkel
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="system" data-testid="theme-mode-system">
                        <SunDim className="mr-2 h-4 w-4" />
                        System
                    </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>

                <DropdownMenuSeparator />

                <DropdownMenuLabel className={cn(isDark && 'text-slate-400')}>
                    Helligkeit (Tag)
                </DropdownMenuLabel>
                {DAY_BRIGHTNESS_STEPS.map((step) => (
                    <DropdownMenuItem
                        key={step.value}
                        data-testid={`theme-brightness-${step.value}`}
                        // Brightness only affects the light palette; in dark mode
                        // the control stays visible but inactive, so the menu
                        // does not jump between modes.
                        disabled={isDark}
                        onSelect={() => { setBrightness(step.value); }}
                        className={cn('justify-between', !isDark && brightness === step.value && 'font-semibold')}
                    >
                        <span>{step.label}</span>
                        <span className="text-xs text-slate-400">{step.value} %</span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
