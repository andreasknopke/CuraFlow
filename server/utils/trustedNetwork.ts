/**
 * Trusted-network detection for the two-factor login bypass.
 *
 * The hospital LAN is identified by the *client IP* the server sees, matched
 * against a configurable CIDR allow-list (`TRUSTED_NETWORKS`, comma-separated,
 * e.g. "10.0.0.0/8,192.168.1.0/24"). Detection is server-side only: a
 * client-supplied flag would be trivially forgeable and is never trusted.
 *
 * IMPORTANT (deployment): this relies on `req.ip` being the real client
 * address. Behind a reverse proxy (Coolify/Traefik/Railway) that requires the
 * proxy to set X-Forwarded-For and `trust proxy` to be configured, and the
 * origin must NOT be reachable directly (otherwise XFF could be spoofed).
 */
import type { Request } from 'express';

export interface TrustedNetworksConfig {
  /** Parsed IPv4 networks as { base, mask } 32-bit integers. */
  networks: Array<{ base: number; mask: number }>;
  /** True when at least one network is configured. */
  enabled: boolean;
}

function parseIpv4(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

/** Normalise an IP string: strip IPv6-mapped IPv4 prefix, trim brackets. */
function normalizeIp(raw: string): string {
  let ip = (raw || '').trim();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const mapped = ip.match(/^::ffff:(.+)$/i);
  if (mapped) ip = mapped[1];
  return ip;
}

function parseCidr(cidr: string): { base: number; mask: number } | null {
  const [ipPart, prefixPart] = cidr.trim().split('/');
  const ip = normalizeIp(ipPart);
  const base = parseIpv4(ip);
  if (base === null) return null;
  const prefix = prefixPart === undefined ? 32 : Number(prefixPart);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { base: (base & mask) >>> 0, mask };
}

/**
 * Parse the TRUSTED_NETWORKS env var. Invalid entries are ignored (fail-closed:
 * a malformed entry never widens access). Returns enabled=false when unset.
 */
export function parseTrustedNetworks(value: string | undefined = process.env.TRUSTED_NETWORKS): TrustedNetworksConfig {
  if (!value || !value.trim()) return { networks: [], enabled: false };
  const networks = value
    .split(',')
    .map((entry) => parseCidr(entry))
    .filter((n): n is { base: number; mask: number } => n !== null);
  return { networks, enabled: networks.length > 0 };
}

/** Check whether an IP falls inside any configured network. */
export function isTrustedNetworkIp(
  rawIp: string,
  config: TrustedNetworksConfig = parseTrustedNetworks(),
): boolean {
  if (!config.enabled) return false;
  const ip = parseIpv4(normalizeIp(rawIp));
  if (ip === null) return false;
  return config.networks.some((net) => ((ip & net.mask) >>> 0) === net.base);
}

/** Resolve the client IP for a request and test it against the allow-list. */
export function isTrustedNetworkRequest(req: Request): boolean {
  return isTrustedNetworkIp(req.ip ?? '');
}
