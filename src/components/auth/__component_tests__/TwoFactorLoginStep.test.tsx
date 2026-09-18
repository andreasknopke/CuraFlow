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

  it('offers device trust, preselected, and passes it to onSubmit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <TwoFactorLoginStep
        methods={['totp']}
        onSubmit={onSubmit}
        onSendEmailCode={vi.fn()}
        onCancel={vi.fn()}
        rememberDays={30}
      />,
    );

    const checkbox = screen.getByTestId('two-factor-remember-device');
    expect(checkbox).toHaveAttribute('data-state', 'checked');
    expect(screen.getByText(/Diesem Gerät 30 Tage vertrauen/)).toBeInTheDocument();

    // Enter a full code and submit.
    fireEvent.change(screen.getByTestId('two-factor-code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('two-factor-submit'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('123456', 'totp', true));
  });

  it('sends rememberDevice=false when the user unchecks it', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <TwoFactorLoginStep
        methods={['totp']}
        onSubmit={onSubmit}
        onSendEmailCode={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('two-factor-remember-device'));
    fireEvent.change(screen.getByTestId('two-factor-code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByTestId('two-factor-submit'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('654321', 'totp', false));
  });
});
