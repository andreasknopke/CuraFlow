// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TwoFactorLoginStep from '../TwoFactorLoginStep';

describe('TwoFactorLoginStep', () => {
  it('renders the TOTP method by default when available', () => {
    render(
      <TwoFactorLoginStep
        methods={['totp', 'email']}
        onSubmit={vi.fn()}
        onSendEmailCode={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('two-factor-step')).toBeInTheDocument();
    expect(screen.getByText('Authenticator-App')).toBeInTheDocument();
    expect(screen.getByText('E-Mail-Code')).toBeInTheDocument();
  });

  it('shows an error when the code is incomplete', async () => {
    const onSubmit = vi.fn();
    render(
      <TwoFactorLoginStep
        methods={['totp']}
        onSubmit={onSubmit}
        onSendEmailCode={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId('two-factor-submit'));
    await waitFor(() => {
      expect(screen.getByText(/6-stelligen Code/i)).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('calls onCancel', () => {
    const onCancel = vi.fn();
    render(
      <TwoFactorLoginStep
        methods={['totp']}
        onSubmit={vi.fn()}
        onSendEmailCode={vi.fn()}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByText('Abbrechen'));
    expect(onCancel).toHaveBeenCalled();
  });
});
