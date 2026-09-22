/**
 * Master-Frontend login must support the two-factor step.
 *
 * A super-admin has 2FA enforced server-side, so /api/auth/login returns a
 * pending token (requiresTwoFactor) instead of a session. The master login has
 * to collect the second factor and exchange it for a real JWT — otherwise the
 * super-admin can only reach the master app indirectly via a tenant login.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const apiMock = vi.hoisted(() => ({
  me: vi.fn(),
  login: vi.fn(),
  verifyTwoFactorLogin: vi.fn(),
  sendTwoFactorEmailCode: vi.fn(),
  setToken: vi.fn(),
  updatePresence: vi.fn(),
}));

vi.mock('@/api/client', () => ({ api: apiMock }));

import MasterAuthProvider from '@/master/MasterAuthProvider';
import MasterLogin from '@/master/pages/MasterLogin';

const ADMIN = { id: 'u-1', email: 'super@curaflow.local', role: 'admin' };

function renderLogin() {
  return render(
    <MasterAuthProvider>
      <MasterLogin />
    </MasterAuthProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  // jsdom refuses real navigation; capture the redirect target instead.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, href: '', origin: 'http://localhost', pathname: '/master/login' },
  });
  apiMock.me.mockRejectedValue(new Error('unauthorized'));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('MasterLogin two-factor flow', () => {
  it('shows the second-factor step when the password is accepted but 2FA is pending', async () => {
    apiMock.login.mockResolvedValue({
      requiresTwoFactor: true,
      twoFactorToken: 'pending-token',
      methods: ['totp'],
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText('E-Mail'), { target: { value: 'super@curaflow.local' } });
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }));

    await waitFor(() => {
      expect(screen.getByTestId('two-factor-step')).toBeInTheDocument();
    });
    // No session established yet: the pending token must not be stored as JWT.
    expect(apiMock.setToken).not.toHaveBeenCalled();
  });

  it('exchanges the code for a session and redirects to the master app', async () => {
    apiMock.login.mockResolvedValue({
      requiresTwoFactor: true,
      twoFactorToken: 'pending-token',
      methods: ['totp'],
    });
    apiMock.verifyTwoFactorLogin.mockResolvedValue({ token: 'session-jwt', user: ADMIN });

    renderLogin();

    fireEvent.change(screen.getByLabelText('E-Mail'), { target: { value: 'super@curaflow.local' } });
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }));
    await waitFor(() => expect(screen.getByTestId('two-factor-step')).toBeInTheDocument());

    const codeInput = screen.getByTestId('two-factor-code');
    // InputOTP is a controlled segmented input; drive it through onChange.
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('two-factor-submit'));

    await waitFor(() => {
      expect(apiMock.verifyTwoFactorLogin).toHaveBeenCalledWith('pending-token', '123456', 'totp', true);
    });
    await waitFor(() => {
      expect(window.location.href).toBe('/master/');
    });
  });

  it('logs in directly when 2FA is not enabled', async () => {
    apiMock.login.mockResolvedValue({ token: 'session-jwt', user: ADMIN });

    renderLogin();

    fireEvent.change(screen.getByLabelText('E-Mail'), { target: { value: 'super@curaflow.local' } });
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }));

    await waitFor(() => {
      expect(window.location.href).toBe('/master/');
    });
    expect(apiMock.verifyTwoFactorLogin).not.toHaveBeenCalled();
  });
});
