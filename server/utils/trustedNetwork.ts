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
  networks: Array<{ base: number; mask: number; cidr: string }>;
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

/**
 * True for addresses that are not globally routable: RFC 1918 private ranges,
 * loopback, link-local and the RFC 6598 carrier-grade NAT block.
 *
 * Used by the diagnostics to distinguish "the peer is an internal address from
 * further inside the network" from "the peer is a public address", which is
 * what reveals a NAT boundary between the end device and the first proxy.
 */
function isPrivateIpv4(rawIp: string): boolean {
  const ip = parseIpv4(normalizeIp(rawIp));
  if (ip === null) return false;
  const inRange = (base: string, maskBits: number): boolean => {
    const baseValue = parseIpv4(base);
    if (baseValue === null) return false;
    const mask = maskBits === 0 ? 0 : (0xffffffff << (32 - maskBits)) >>> 0;
    return ((ip & mask) >>> 0) === ((baseValue & mask) >>> 0);
  };
  return inRange('10.0.0.0', 8)
    || inRange('172.16.0.0', 12)
    || inRange('192.168.0.0', 16)
    || inRange('127.0.0.0', 8)
    || inRange('169.254.0.0', 16)
    || inRange('100.64.0.0', 10);
}

function parseCidr(cidr: string): { base: number; mask: number; cidr: string } | null {
  const [ipPart, prefixPart] = cidr.trim().split('/');
  const ip = normalizeIp(ipPart);
  const base = parseIpv4(ip);
  if (base === null) return null;
  const prefix = prefixPart === undefined ? 32 : Number(prefixPart);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  // Keep the normalised entry so diagnostics can show which rule matched.
  return { base: (base & mask) >>> 0, mask, cidr: `${ip}/${prefix}` };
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
    .filter((n): n is { base: number; mask: number; cidr: string } => n !== null);
  return { networks, enabled: networks.length > 0 };
}

/**
 * Return the configured CIDR that contains `rawIp`, or null when the address
 * is outside every network (or no network is configured).
 */
export function findTrustedNetworkMatch(
  rawIp: string,
  config: TrustedNetworksConfig = parseTrustedNetworks(),
): string | null {
  if (!config.enabled) return null;
  const ip = parseIpv4(normalizeIp(rawIp));
  if (ip === null) return null;
  const match = config.networks.find((net) => ((ip & net.mask) >>> 0) === net.base);
  return match ? match.cidr : null;
}

/** Check whether an IP falls inside any configured network. */
export function isTrustedNetworkIp(
  rawIp: string,
  config: TrustedNetworksConfig = parseTrustedNetworks(),
): boolean {
  return findTrustedNetworkMatch(rawIp, config) !== null;
}

/** Resolve the client IP for a request and test it against the allow-list. */
export function isTrustedNetworkRequest(req: Request): boolean {
  return isTrustedNetworkIp(req.ip ?? '');
}

// ─── Connection diagnostics ──────────────────────────────────────────────────
//
// Everything below exists to answer one operational question: *which address
// does the server actually evaluate* when it decides "internal vs. external"?
//
// The answer depends entirely on how many proxies sit in front of the app and
// whether `trust proxy` matches that number. When it does not, `req.ip` is a
// proxy or container address instead of the client, and EVERY request looks
// internal — which silently defeats the 2FA bypass. Comparing the values below
// makes that visible without guessing.

/**
 * How the client address was resolved:
 *  - `direct`              no forwarding headers → the TCP peer is the client
 *  - `forwarded`           headers present and trusted → `clientIp` came from them
 *  - `forwarding-ignored`  headers present but NOT trusted → `clientIp` is the
 *                          proxy, the real client is only in the header
 */
export type ConnectionVerdict = 'direct' | 'forwarded' | 'forwarding-ignored';

export interface ConnectionDiagnostics {
  /** The address the trusted-network decision is based on. */
  clientIp: string;
  /** Indirect addresses Express trusted, left-to-right; empty when it trusts none. */
  trustedProxyChain: string[];
  /** Raw TCP peer address — the proxy's own address when one is in front. */
  socketRemoteAddress: string | null;
  /** Raw forwarding headers as received. */
  forwardedFor: string | null;
  realIp: string | null;
  cfConnectingIp: string | null;
  /** Effective `trust proxy` setting of the Express app. */
  trustProxy: unknown;
  trustedNetworks: {
    /** Raw env value; null when the variable is unset. */
    configured: string | null;
    enabled: boolean;
    networkCount: number;
  };
  /** The configured CIDR that contains `clientIp`, or null. */
  matchedNetwork: string | null;
  /** Whether `clientIp` is trusted (this is what gates the 2FA bypass). */
  matched: boolean;
  verdict: ConnectionVerdict;
  /** Plain-language findings that need attention, empty when everything fits. */
  warnings: string[];
}

/** Raw request facts needed to describe the connection. */
export interface ConnectionFacts {
  ip?: string;
  trustedProxyChain?: string[];
  socketRemoteAddress?: string | null;
  forwardedFor?: string | null;
  realIp?: string | null;
  cfConnectingIp?: string | null;
  trustProxy?: unknown;
  /** Raw TRUSTED_NETWORKS value; defaults to the env var. */
  trustedNetworksRaw?: string | null;
  config?: TrustedNetworksConfig;
}

/**
 * Pure evaluation of the connection facts. Kept free of Express types so the
 * decision logic is unit-testable without a request object.
 */
export function describeConnectionFacts(facts: ConnectionFacts): ConnectionDiagnostics {
  const rawNetworks = facts.trustedNetworksRaw !== undefined
    ? facts.trustedNetworksRaw
    : (process.env.TRUSTED_NETWORKS ?? null);
  const config = facts.config ?? parseTrustedNetworks(rawNetworks ?? undefined);
  const clientIp = String(facts.ip ?? '');
  const trustedProxyChain = Array.isArray(facts.trustedProxyChain) ? [...facts.trustedProxyChain] : [];
  const socketRemoteAddress = facts.socketRemoteAddress ?? null;
  const forwardedFor = facts.forwardedFor ?? null;
  const realIp = facts.realIp ?? null;
  const cfConnectingIp = facts.cfConnectingIp ?? null;

  const headersPresent = Boolean(forwardedFor || realIp || cfConnectingIp);
  const verdict: ConnectionVerdict = !headersPresent
    ? 'direct'
    : trustedProxyChain.length === 0
      ? 'forwarding-ignored'
      : 'forwarded';

  const matchedNetwork = findTrustedNetworkMatch(clientIp, config);

  const warnings: string[] = [];
  if (!config.enabled) {
    warnings.push(
      'TRUSTED_NETWORKS ist nicht gesetzt. Die Erkennung ist deaktiviert und stuft jeden Aufruf als extern ein (fail-closed).',
    );
  }
  if (verdict === 'forwarding-ignored') {
    warnings.push(
      'Der Aufruf kam über einen Proxy (Weiterleitungs-Header sind vorhanden), aber die App wertet sie nicht aus. Geprüft wird die Proxy-Adresse statt des echten Clients.',
    );
  }
  if (verdict === 'forwarded' && socketRemoteAddress && clientIp && socketRemoteAddress !== clientIp) {
    // A private peer with a public evaluated address means a NAT boundary sits
    // between the end device and the first proxy. The end device's own address
    // is rewritten on the way out and never reaches the server, so trusting the
    // internal range can never match — the public egress address is the only
    // usable value. Reported as its own case because the generic "a proxy is in
    // front" message hides this and invites exactly the wrong configuration.
    if (isPrivateIpv4(socketRemoteAddress) && !isPrivateIpv4(clientIp)) {
      warnings.push(
        `Der TCP-Peer (${socketRemoteAddress}) ist eine private Adresse, die ausgewertete Client-IP (${clientIp}) eine öffentliche. Zwischen Endgerät und Proxy liegt damit eine NAT-Stufe: Die Adresse des Endgeräts (z. B. im Kliniknetz) erreicht den Server nicht. TRUSTED_NETWORKS muss deshalb auf die öffentliche Ausgangsadresse gesetzt werden, nicht auf das interne Netz.`,
      );
    } else {
      warnings.push(
        `Der TCP-Peer (${socketRemoteAddress}) unterscheidet sich von der verwendeten Client-IP (${clientIp}). Zwischen Client und App steht mindestens ein Proxy.`,
      );
    }
  }
  // A proxy appends the address it received the request from, so the raw header
  // holds one entry per proxy. Express only keeps the entries it is configured
  // to trust, so a longer raw header means the chain is not covered and the
  // evaluated address may be an intermediate proxy rather than the client.
  const forwardedForEntryCount = forwardedFor
    ? forwardedFor.split(',').map((entry) => entry.trim()).filter(Boolean).length
    : 0;
  if (verdict === 'forwarded' && forwardedForEntryCount > trustedProxyChain.length) {
    warnings.push(
      `X-Forwarded-For enthält ${forwardedForEntryCount} Adressen, vertraut wird aber nur ${trustedProxyChain.length}. "trust proxy" passt damit nicht zur Anzahl der Proxies — die ausgewertete Adresse kann ein Proxy statt des Clients sein.`,
    );
  }

  return {
    clientIp,
    trustedProxyChain,
    socketRemoteAddress,
    forwardedFor,
    realIp,
    cfConnectingIp,
    trustProxy: facts.trustProxy ?? null,
    trustedNetworks: {
      configured: rawNetworks && rawNetworks.trim() ? rawNetworks.trim() : null,
      enabled: config.enabled,
      networkCount: config.networks.length,
    },
    matchedNetwork,
    matched: matchedNetwork !== null,
    verdict,
    warnings,
  };
}

/** Collect the connection facts of a live request. */
export function describeConnection(req: Request): ConnectionDiagnostics {
  const header = (name: string): string | null => {
    const value = req.headers?.[name];
    if (Array.isArray(value)) return value.join(', ');
    return typeof value === 'string' ? value : null;
  };

  return describeConnectionFacts({
    ip: req.ip,
    trustedProxyChain: req.ips,
    socketRemoteAddress: req.socket?.remoteAddress ?? null,
    forwardedFor: header('x-forwarded-for'),
    realIp: header('x-real-ip'),
    cfConnectingIp: header('cf-connecting-ip'),
    trustProxy: req.app?.get?.('trust proxy'),
  });
}
