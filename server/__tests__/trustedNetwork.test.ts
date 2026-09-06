/**
 * Unit tests for trusted-network (hospital LAN) detection used by the 2FA
 * login bypass. Pure functions, no DB or Express needed.
 */
import { describe, it, expect } from 'vitest';
import {
  parseTrustedNetworks,
  isTrustedNetworkIp,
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
