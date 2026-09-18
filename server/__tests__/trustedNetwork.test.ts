/**
 * Unit tests for trusted-network (hospital LAN) detection used by the 2FA
 * login bypass. Pure functions, no DB or Express needed.
 */
import { describe, it, expect } from 'vitest';
import {
  parseTrustedNetworks,
  isTrustedNetworkIp,
  findTrustedNetworkMatch,
  describeConnectionFacts,
} from '../utils/trustedNetwork.js';

describe('parseTrustedNetworks', () => {
  it('is disabled when the env var is unset or empty', () => {
    expect(parseTrustedNetworks(undefined).enabled).toBe(false);
    expect(parseTrustedNetworks('').enabled).toBe(false);
    expect(parseTrustedNetworks('   ').enabled).toBe(false);
  });

  it('parses a single CIDR', () => {
    const config = parseTrustedNetworks('10.0.0.0/8');
    expect(config.enabled).toBe(true);
    expect(config.networks).toHaveLength(1);
  });

  it('parses a comma-separated list', () => {
    const config = parseTrustedNetworks('10.0.0.0/8, 192.168.1.0/24');
    expect(config.networks).toHaveLength(2);
  });

  it('ignores malformed entries (fail-closed)', () => {
    const config = parseTrustedNetworks('10.0.0.0/8, not-an-ip, 192.168.1.0/33');
    expect(config.networks).toHaveLength(1);
  });
});

describe('isTrustedNetworkIp', () => {
  const config = parseTrustedNetworks('10.0.0.0/8,192.168.1.0/24');

  it('matches an IP inside a configured /8', () => {
    expect(isTrustedNetworkIp('10.20.30.40', config)).toBe(true);
  });

  it('matches an IP inside a configured /24', () => {
    expect(isTrustedNetworkIp('192.168.1.7', config)).toBe(true);
  });

  it('does not match an IP outside the networks', () => {
    expect(isTrustedNetworkIp('8.8.8.8', config)).toBe(false);
    expect(isTrustedNetworkIp('192.168.2.7', config)).toBe(false);
  });

  it('does not match when no networks are configured', () => {
    const disabled = parseTrustedNetworks(undefined);
    expect(isTrustedNetworkIp('10.0.0.1', disabled)).toBe(false);
  });

  it('handles an IPv6-mapped IPv4 address', () => {
    expect(isTrustedNetworkIp('::ffff:10.0.0.5', config)).toBe(true);
  });

  it('does not match a non-IPv4 address', () => {
    expect(isTrustedNetworkIp('2001:db8::1', config)).toBe(false);
    expect(isTrustedNetworkIp('', config)).toBe(false);
  });

  it('treats a bare IP as a /32 exact match', () => {
    const exact = parseTrustedNetworks('203.0.113.5');
    expect(isTrustedNetworkIp('203.0.113.5', exact)).toBe(true);
    expect(isTrustedNetworkIp('203.0.113.6', exact)).toBe(false);
  });
});

describe('findTrustedNetworkMatch', () => {
  it('returns the matching CIDR, not just a boolean', () => {
    const config = parseTrustedNetworks('10.0.0.0/8,192.168.1.0/24');
    expect(findTrustedNetworkMatch('192.168.1.7', config)).toBe('192.168.1.0/24');
  });

  it('returns null when nothing matches or nothing is configured', () => {
    const config = parseTrustedNetworks('10.0.0.0/8');
    expect(findTrustedNetworkMatch('8.8.8.8', config)).toBeNull();
    expect(findTrustedNetworkMatch('10.0.0.1', parseTrustedNetworks(undefined))).toBeNull();
  });
});

describe('describeConnectionFacts', () => {
  /** Builds facts from one raw TRUSTED_NETWORKS value so both stay consistent. */
  const factsFor = (
    rawNetworks: string,
    overrides: Partial<Parameters<typeof describeConnectionFacts>[0]> = {},
  ) =>
    describeConnectionFacts({
      ip: '10.10.240.26',
      trustedNetworksRaw: rawNetworks,
      config: parseTrustedNetworks(rawNetworks),
      ...overrides,
    });

  const LAN = '10.10.240.0/24';

  it('classifies a request without forwarding headers as direct', () => {
    const result = factsFor(LAN, { socketRemoteAddress: '10.10.240.26' });

    expect(result.verdict).toBe('direct');
    expect(result.matched).toBe(true);
    expect(result.matchedNetwork).toBe('10.10.240.0/24');
  });

  it('reports a trusted forwarded address and keeps the raw chain', () => {
    const result = factsFor(LAN, {
      socketRemoteAddress: '172.18.0.1',
      forwardedFor: '10.10.240.26',
      trustedProxyChain: ['10.10.240.26'],
      trustProxy: 1,
    });

    expect(result.verdict).toBe('forwarded');
    expect(result.matched).toBe(true);
    expect(result.forwardedFor).toBe('10.10.240.26');
  });

  it('flags headers that the app does not trust (proxy address evaluated)', () => {
    const result = factsFor(LAN, {
      ip: '172.18.0.1',
      socketRemoteAddress: '172.18.0.1',
      forwardedFor: '10.10.240.26',
      trustedProxyChain: [],
    });

    expect(result.verdict).toBe('forwarding-ignored');
    // The real client is in the header, but the decision runs on the proxy address.
    expect(result.matched).toBe(false);
    expect(result.warnings.some((w) => w.includes('wertet sie nicht aus'))).toBe(true);
  });

  it('warns when the forwarded chain is longer than what trust proxy covers', () => {
    // Two proxies in front: the raw header carries the client AND proxy1, but
    // Express trusts a single hop and therefore evaluates proxy1.
    const result = factsFor(LAN, {
      ip: '10.10.240.26',
      socketRemoteAddress: '172.18.0.1',
      forwardedFor: '203.0.113.9, 10.10.240.26',
      trustedProxyChain: ['10.10.240.26'],
      trustProxy: 1,
    });

    expect(result.verdict).toBe('forwarded');
    expect(result.warnings.some((w) => w.includes('nicht zur Anzahl der Proxies'))).toBe(true);
  });

  it('does not warn when the chain length matches the configured hops', () => {
    const result = factsFor(LAN, {
      socketRemoteAddress: '172.18.0.1',
      forwardedFor: '10.10.240.26',
      trustedProxyChain: ['10.10.240.26'],
      trustProxy: 1,
    });

    expect(result.warnings.some((w) => w.includes('nicht zur Anzahl der Proxies'))).toBe(false);
  });

  it('warns when TRUSTED_NETWORKS is unset', () => {
    const result = factsFor('');

    expect(result.trustedNetworks.configured).toBeNull();
    expect(result.trustedNetworks.enabled).toBe(false);
    expect(result.matched).toBe(false);
    expect(result.warnings.some((w) => w.includes('nicht gesetzt'))).toBe(true);
  });

  it('reports the raw configured networks and their count', () => {
    const result = factsFor('10.10.240.0/24, 10.20.0.0/16');

    expect(result.trustedNetworks.configured).toBe('10.10.240.0/24, 10.20.0.0/16');
    expect(result.trustedNetworks.networkCount).toBe(2);
    expect(result.trustedNetworks.enabled).toBe(true);
  });

  it('keeps a malformed configuration visible instead of hiding it', () => {
    const result = factsFor('kaputt');

    expect(result.trustedNetworks.configured).toBe('kaputt');
    expect(result.trustedNetworks.networkCount).toBe(0);
    expect(result.trustedNetworks.enabled).toBe(false);
    expect(result.matched).toBe(false);
  });

  it('explains the NAT case: private peer with a public evaluated address', () => {
    // Observed in production: a client on 10.10.240.26 in the hospital LAN, a
    // proxy on a private 10.0.1.17, and an evaluated address of 195.50.166.45.
    const result = factsFor('', {
      ip: '195.50.166.45',
      socketRemoteAddress: '::ffff:10.0.1.17',
      forwardedFor: '195.50.166.45',
      trustedProxyChain: ['195.50.166.45'],
      trustProxy: 1,
    });

    expect(result.verdict).toBe('forwarded');
    expect(result.matched).toBe(false);

    const natWarning = result.warnings.find((w) => w.includes('NAT-Stufe'));
    expect(natWarning).toBeDefined();
    expect(natWarning).toContain('10.0.1.17');
    expect(natWarning).toContain('195.50.166.45');
    // The generic "a proxy is in front" message would hide the actual problem.
    expect(result.warnings.some((w) => w.includes('steht mindestens ein Proxy'))).toBe(false);
  });

  it('does not report NAT when the peer itself is public', () => {
    const result = factsFor(LAN, {
      socketRemoteAddress: '203.0.113.7',
      forwardedFor: '10.10.240.26',
      trustedProxyChain: ['10.10.240.26'],
      trustProxy: 1,
    });

    expect(result.warnings.some((w) => w.includes('NAT-Stufe'))).toBe(false);
  });

  it('treats carrier-grade NAT addresses as private', () => {
    const result = factsFor('', {
      ip: '195.50.166.45',
      socketRemoteAddress: '100.64.12.9',
      forwardedFor: '195.50.166.45',
      trustedProxyChain: ['195.50.166.45'],
      trustProxy: 1,
    });

    expect(result.warnings.some((w) => w.includes('NAT-Stufe'))).toBe(true);
  });
});
