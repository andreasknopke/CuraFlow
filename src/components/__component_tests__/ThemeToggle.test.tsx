import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ThemeToggle from '@/components/ThemeToggle';
import { ThemeModeProvider } from '@/components/ThemeModeProvider';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import { THEME_STORAGE_KEY } from '@/theme/themeMode';

function renderToggle() {
    return renderWithProviders(
        <ThemeModeProvider>
            <ThemeToggle />
        </ThemeModeProvider>,
        { withAuthProvider: false, withToaster: false },
    );
}

/** The `dark` class the whole palette keys off. */
const documentIsDark = () => document.documentElement.classList.contains('dark');

describe('ThemeToggle', () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.classList.remove('dark');
        document.documentElement.style.removeProperty('--cf-bg-brightness');
    });

    it('starts in the OS preference when nothing is stored', async () => {
        renderToggle();

        // jsdom reports no dark preference, so the light file is expected.
        expect(documentIsDark()).toBe(false);
        expect(await screen.findByTestId('theme-toggle-button')).toBeInTheDocument();
    });

    it('switches to dark and remembers the choice', async () => {
        const user = userEvent.setup();
        renderToggle();

        await user.click(await screen.findByTestId('theme-toggle-button'));
        await user.click(await screen.findByTestId('theme-mode-dark'));

        await waitFor(() => { expect(documentIsDark()).toBe(true); });
        expect(JSON.parse(window.localStorage.getItem(THEME_STORAGE_KEY) ?? '{}')).toMatchObject({
            mode: 'dark',
        });
    });

    it('switches back to light', async () => {
        const user = userEvent.setup();
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ mode: 'dark', brightness: 100 }));
        renderToggle();

        await waitFor(() => { expect(documentIsDark()).toBe(true); });

        await user.click(screen.getByTestId('theme-toggle-button'));
        await user.click(await screen.findByTestId('theme-mode-light'));

        await waitFor(() => { expect(documentIsDark()).toBe(false); });
    });

    it('applies the stored brightness on the first render', async () => {
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ mode: 'light', brightness: 85 }));
        renderToggle();

        await waitFor(() => {
            expect(document.documentElement.style.getPropertyValue('--cf-bg-brightness')).toBe('85');
        });
    });

    it('changes the day brightness from the menu', async () => {
        const user = userEvent.setup();
        renderToggle();

        await user.click(await screen.findByTestId('theme-toggle-button'));
        await user.click(await screen.findByTestId('theme-brightness-90'));

        await waitFor(() => {
            expect(document.documentElement.style.getPropertyValue('--cf-bg-brightness')).toBe('90');
        });
        expect(JSON.parse(window.localStorage.getItem(THEME_STORAGE_KEY) ?? '{}')).toMatchObject({
            brightness: 90,
        });
    });

    it('leaves the brightness control inactive in dark mode', async () => {
        const user = userEvent.setup();
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ mode: 'dark', brightness: 100 }));
        renderToggle();

        await user.click(await screen.findByTestId('theme-toggle-button'));

        // Brightness only shapes the light palette, so the steps are disabled.
        expect(await screen.findByTestId('theme-brightness-90')).toHaveAttribute('aria-disabled', 'true');
    });

    it('falls back to the defaults when the stored payload is corrupt', async () => {
        window.localStorage.setItem(THEME_STORAGE_KEY, 'not-json');
        renderToggle();

        expect(await screen.findByTestId('theme-toggle-button')).toBeInTheDocument();
        expect(documentIsDark()).toBe(false);
    });
});
