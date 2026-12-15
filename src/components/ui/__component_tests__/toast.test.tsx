// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ToastProvider, ToastViewport, Toast } from '@/components/ui/toast';

/**
 * Regression: the mobile header (burger + user icons) was only partly
 * clickable. The radix toast viewport is `fixed top-0 z-[100] w-full` and even
 * without any toast it spanned the top of the screen, swallowing taps meant
 * for the app header underneath.
 */
describe('toast viewport is click-through', () => {
  it('does not intercept pointer events on the fixed viewport', () => {
    const { container } = render(
      <>
        <ToastProvider data-testid="toast-provider" />
        <ToastViewport data-testid="toast-viewport" />
      </>,
    );

    for (const testId of ['toast-provider', 'toast-viewport']) {
      const overlay = container.querySelector(`[data-testid="${testId}"]`);
      expect(overlay).not.toBeNull();
      expect(overlay?.className).toContain('pointer-events-none');
      expect(overlay?.className).toContain('fixed');
    }
  });

  it('keeps individual toasts clickable', () => {
    const { container } = render(<Toast open>Hinweis</Toast>);

    const toast = container.firstElementChild as HTMLElement | null;
    expect(toast).not.toBeNull();
    expect(toast?.className).toContain('pointer-events-auto');
  });
});
