import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import ConnectionDiagnostics from '@/components/admin/ConnectionDiagnostics';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: { request: mocks.apiRequest },
  db: {},
}));

/** Base payload of GET /api/auth/connection-info. */
function payload(overrides: Record<string, unknown> = {}) {
  return {
    clientIp: '10.10.240.26',
    trustedProxyChain: ['10.10.240.26'],
    socketRemoteAddress: '172.18.0.1',
    forwardedFor: '10.10.240.26',
    realIp: null,
    cfConnectingIp: null,
    trustProxy: 1,
    trustedNetworks: {
      configured: '10.10.240.0/24',
      enabled: true,
      networkCount: 1,
    },
    matchedNetwork: '10.10.240.0/24',
    matched: true,
    verdict: 'forwarded',
    warnings: [],
    ...overrides,
  };
}

function render() {
  return renderWithProviders(<ConnectionDiagnostics />, {
    withAuthProvider: false,
    withToaster: false,
  });
}

describe('ConnectionDiagnostics', () => {
  beforeEach(() => {
    mocks.apiRequest.mockReset();
  });

  it('reports the request as internal and shows the evaluated address', async () => {
    mocks.apiRequest.mockResolvedValue(payload());

    render();

    // Await the rendered verdict, not the static panel shell: the panel mounts
    // before the query resolves.
    expect(await screen.findByTestId('connection-diagnostics-classification')).toHaveTextContent(
      'Als intern erkannt',
    );
    // Wording must not claim "echte Client-IP": a NAT boundary can replace it.
    expect(screen.getByText('Über Proxy – die weitergereichte Adresse wird verwendet')).toBeInTheDocument();
    expect(screen.getByText('Treffer auf Netz:')).toBeInTheDocument();
    // The address legitimately appears several times (evaluated IP, peer chain,
    // raw header), so assert presence rather than uniqueness.
    expect(screen.getAllByText('10.10.240.26').length).toBeGreaterThan(0);
  });

  it('reports the request as external when the evaluated address is not in the allow-list', async () => {
    mocks.apiRequest.mockResolvedValue(
      payload({
        clientIp: '172.18.0.1',
        trustProxy: false,
        trustedProxyChain: [],
        matched: false,
        matchedNetwork: null,
        verdict: 'forwarding-ignored',
        warnings: [
          'Der Aufruf kam über einen Proxy (Weiterleitungs-Header sind vorhanden), aber die App wertet sie nicht aus.',
        ],
      }),
    );

    render();

    expect(await screen.findByTestId('connection-diagnostics-classification')).toHaveTextContent(
      'Als extern eingestuft',
    );
    expect(screen.getByText(/wertet sie nicht aus/)).toBeInTheDocument();
  });

  it('shows that the detection is disabled when TRUSTED_NETWORKS is unset', async () => {
    mocks.apiRequest.mockResolvedValue(
      payload({
        matched: false,
        matchedNetwork: null,
        trustedNetworks: { configured: null, enabled: false, networkCount: 0 },
        warnings: [
          'TRUSTED_NETWORKS ist nicht gesetzt. Die Erkennung ist deaktiviert und stuft jeden Aufruf als extern ein (fail-closed).',
        ],
      }),
    );

    render();

    expect(await screen.findByText('nicht gesetzt')).toBeInTheDocument();
    expect(screen.getByText('Erkennung deaktiviert')).toBeInTheDocument();
  });

  it('surfaces the proxy chain in reading order', async () => {
    mocks.apiRequest.mockResolvedValue(
      payload({
        forwardedFor: '203.0.113.9, 10.10.240.26',
        trustedProxyChain: ['203.0.113.9', '10.10.240.26'],
      }),
    );

    render();

    expect(await screen.findByText('203.0.113.9 → 10.10.240.26')).toBeInTheDocument();
  });

  it('shows the NAT warning for a private peer with a public evaluated address', async () => {
    // Production observation: hospital LAN client behind NAT.
    mocks.apiRequest.mockResolvedValue(
      payload({
        clientIp: '195.50.166.45',
        socketRemoteAddress: '::ffff:10.0.1.17',
        forwardedFor: '195.50.166.45',
        trustedProxyChain: ['195.50.166.45'],
        matched: false,
        matchedNetwork: null,
        warnings: [
          'Der TCP-Peer (::ffff:10.0.1.17) ist eine private Adresse, die ausgewertete Client-IP (195.50.166.45) eine öffentliche. Zwischen Endgerät und Proxy liegt damit eine NAT-Stufe.',
        ],
      }),
    );

    render();

    expect(await screen.findByText(/NAT-Stufe/)).toBeInTheDocument();
    expect(screen.getByTestId('connection-diagnostics-classification')).toHaveTextContent(
      'Als extern eingestuft',
    );
  });
});
