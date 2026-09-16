/**
 * CoWork is retired — the widget must stay inert.
 *
 * The kill switch lives in `src/lib/coworkStatus.ts` and is enforced by an
 * early return in `CoWorkWidget`. If someone re-mounts `<CoWorkWidget />`
 * (it was removed from `Layout.tsx` and `MasterLayout.tsx`), these tests fail
 * instead of the browser silently polling the (retired) `/api/auth/cowork*`
 * endpoints and loading a Jitsi iframe without a server behind it.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const coworkApi = vi.hoisted(() => ({
  listCoworkInvites: vi.fn(),
  listCoworkContacts: vi.fn(),
  getJitsiToken: vi.fn(),
}));

vi.mock('@/api/client', () => ({ api: coworkApi }));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'u-1', email: 'admin@curaflow.local', role: 'admin' },
  }),
}));

vi.mock('@/master/MasterAuthProvider', () => ({
  useMasterAuth: () => ({ isAuthenticated: false, user: null }),
}));

import CoWorkWidget from '@/components/CoWorkWidget';
import { COWORK_ENABLED } from '@/lib/coworkStatus';

describe('COWORK_ENABLED', () => {
  it('is hard-off', () => {
    expect(COWORK_ENABLED).toBe(false);
  });
});

describe('CoWorkWidget (retired)', () => {
  it('renders nothing', () => {
    const { container } = render(<CoWorkWidget />);

    expect(container).toBeEmptyDOMElement();
  });

  it('issues no CoWork or Jitsi request', () => {
    render(<CoWorkWidget />);

    expect(coworkApi.listCoworkInvites).not.toHaveBeenCalled();
    expect(coworkApi.listCoworkContacts).not.toHaveBeenCalled();
    expect(coworkApi.getJitsiToken).not.toHaveBeenCalled();
  });
});
