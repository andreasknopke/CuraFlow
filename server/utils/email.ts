import nodemailer from 'nodemailer';
import type { SentMessageInfo, Transporter } from 'nodemailer';

/**
 * Email sending utility with multiple provider support.
 *
 * Priority order:
 *   1. BREVO_API_KEY → sends via Brevo HTTP API (works on Railway/serverless)
 *   2. SMTP_HOST + SMTP_USER + SMTP_PASS → sends via SMTP (works locally / on VPS)
 *
 * Brevo setup (recommended for Railway):
 *   - Sign up at https://www.brevo.com (free: 300 emails/day)
 *   - Add & verify your sender domain/email
 *   - Set BREVO_API_KEY env var on Railway
 *   - Optionally set SMTP_FROM for the sender address
 *
 * SMTP setup (for local dev or VPS):
 *   - SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
 *   - Optional: SMTP_FROM, SMTP_SECURE
 */

export interface EmailAttachment {
  filename: string;
  content?: string | Buffer;
}

interface EmailOptions {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: EmailAttachment[];
}

interface BrevoPayload {
  sender: { name: string; email: string };
  to: { email: string }[];
  subject: string;
  htmlContent?: string;
  textContent?: string;
  attachment?: { name: string; content: string | undefined }[];
}

interface BrevoResult {
  messageId?: string;
  message?: string;
  code?: string;
  [key: string]: unknown;
}

interface SendResult {
  messageId?: string;
  provider: string;
}

// ==================== Brevo HTTP API ====================

async function sendViaBrevo({ to, subject, text, html, attachments }: EmailOptions): Promise<SendResult> {
  const apiKey = process.env.BREVO_API_KEY;
  const fromRaw = process.env.SMTP_FROM || process.env.BREVO_FROM || 'CuraFlow <noreply@curaflow.de>';

  // Parse "Name <email>" format
  let senderName = 'CuraFlow';
  let senderEmail = 'noreply@curaflow.de';
  const match = fromRaw.match(/^(.+?)\s*<(.+?)>$/);
  if (match) {
    senderName = match[1].trim();
    senderEmail = match[2].trim();
  } else if (fromRaw.includes('@')) {
    senderEmail = fromRaw.trim();
    senderName = senderEmail.split('@')[0];
  }

  // Build recipients array
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => ({ email: email.trim() }));

  const payload: BrevoPayload = {
    sender: { name: senderName, email: senderEmail },
    to: recipients,
    subject,
    ...(html && { htmlContent: html }),
    ...(text && { textContent: text }),
  };

  // Brevo supports attachments as base64
  if (attachments && attachments.length > 0) {
    payload.attachment = attachments
      .map((a) => ({
        name: a.filename,
        content: a.content
          ? typeof a.content === 'string'
            ? Buffer.from(a.content).toString('base64')
            : a.content.toString('base64')
          : undefined,
      }))
      .filter((a) => a.content);
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey || '',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const result = (await response.json()) as BrevoResult;

  if (!response.ok) {
    const errMsg = result.message || result.code || JSON.stringify(result);
    console.error(`[Email/Brevo] Fehler ${response.status}:`, errMsg);
    throw new Error(`Brevo API Fehler: ${errMsg}`);
  }

  // Empfängeradresse wird bewusst NICHT geloggt (personenbezogene Daten); die
  // messageId genügt zur Nachverfolgung beim Anbieter.
  console.log(`[Email/Brevo] Gesendet: ${result.messageId}`);
  return { messageId: result.messageId, provider: 'brevo' };
}

// ==================== SMTP (Nodemailer) ====================

let transporter: Transporter | null = null;

/**
 * Whether SMTP TLS certificate verification is disabled (Finding S6).
 *
 * Default is the legacy permissive behaviour (`true` ⇒ `rejectUnauthorized:
 * false`) so existing deployments on shared hosting with self-signed certs
 * keep working. Operators with a valid certificate should set
 * `SMTP_ALLOW_INSECURE_TLS=0` to enforce strict verification.
 */
function smtpAllowsInsecureTls(): boolean {
  const flag = (process.env.SMTP_ALLOW_INSECURE_TLS ?? '').trim().toLowerCase();
  // Explicit opt-out of insecure TLS: "0", "false", "no", "off".
  return !(flag === '0' || flag === 'false' || flag === 'no' || flag === 'off');
}

export function smtpRejectUnauthorized(): boolean {
  // rejectUnauthorized is the inverse of "allows insecure".
  return !smtpAllowsInsecureTls();
}

/**
 * Escape a value for interpolation into the HTML part of an e-mail.
 *
 * Display names are user- or admin-controlled. Unescaped, they let an account
 * holder inject markup into mail sent from a trusted sender (phishing content
 * inside a genuine CuraFlow message).
 */
export function escapeEmailHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resetTransporter(): void {
  transporter = null;
}

export function getTransporter(): Transporter | null {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587');
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    console.warn('[Email] SMTP nicht konfiguriert (SMTP_HOST, SMTP_USER, SMTP_PASS erforderlich)');
    return null;
  }

  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === 'true'
    : port === 465;

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    // Port 587: use STARTTLS upgrade; Port 465: direct TLS
    ...(!secure && { requireTLS: true }),
    tls: {
      // TLS verification is opt-in strict by default via SMTP_ALLOW_INSECURE_TLS
      // (Finding S6). Historically this was hardcoded `rejectUnauthorized: false`
      // to tolerate self-signed certs on shared hosting (e.g. ALL-INKL). That
      // disabled verification for everyone, including deployments with valid
      // certificates, making SMTP blind to MITM. We keep the permissive
      // behaviour as the default to avoid breaking existing operators, but
      // expose SMTP_ALLOW_INSECURE_TLS=0 so deployments with valid certs can
      // enforce verification, and warn loudly when verification is disabled.
      rejectUnauthorized: smtpRejectUnauthorized(),
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });

  if (smtpAllowsInsecureTls()) {
    console.warn('[Email] SMTP TLS certificate verification is DISABLED (SMTP_ALLOW_INSECURE_TLS default). Set SMTP_ALLOW_INSECURE_TLS=0 to enforce verification with a valid certificate.');
  }
  console.log(`[Email] SMTP Transporter konfiguriert: ${host}:${port} (secure=${secure}, STARTTLS=${!secure})`);
  return transporter;
}

async function sendViaSMTP({ to, subject, text, html, attachments }: EmailOptions): Promise<SendResult> {
  const transport = getTransporter();
  if (!transport) {
    throw new Error('SMTP nicht konfiguriert. Bitte SMTP_HOST, SMTP_USER, SMTP_PASS als Umgebungsvariablen setzen.');
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;

  const info = (await transport.sendMail({
    from,
    to,
    subject,
    text,
    html,
    attachments,
  })) as SentMessageInfo;

  // Empfängeradresse wird bewusst NICHT geloggt (personenbezogene Daten); die
  // messageId genügt zur Nachverfolgung beim Mailserver.
  console.log(`[Email/SMTP] Gesendet: ${info.messageId}`);
  return { ...info, provider: 'smtp' };
}

// ==================== Unified sendEmail ====================

/**
 * Send an email. Automatically uses Brevo (HTTP) if BREVO_API_KEY is set,
 * otherwise falls back to SMTP.
 *
 * @param opts - { to, subject, text, html, attachments }
 * @returns send result with messageId and provider
 */
export async function sendEmail(opts: EmailOptions): Promise<SendResult> {
  // Prefer Brevo on serverless/Railway (SMTP ports often blocked)
  if (process.env.BREVO_API_KEY) {
    return sendViaBrevo(opts);
  }

  // Fall back to SMTP
  return sendViaSMTP(opts);
}

interface EmailProviderInfo {
  provider: string;
  configured: boolean;
  from?: string;
  host?: string;
  port?: string;
  note: string;
}

/**
 * Get info about the configured email provider.
 * Useful for diagnostics / admin UI.
 */
export function getEmailProviderInfo(): EmailProviderInfo {
  if (process.env.BREVO_API_KEY) {
    return {
      provider: 'brevo',
      configured: true,
      from: process.env.SMTP_FROM || process.env.BREVO_FROM || 'noreply@curaflow.de',
      note: 'HTTP API – funktioniert auf Railway',
    };
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      provider: 'smtp',
      configured: true,
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT || '587',
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      note: 'SMTP – funktioniert nicht auf Railway (Ports blockiert)',
    };
  }
  return { provider: 'none', configured: false, note: 'Weder BREVO_API_KEY noch SMTP konfiguriert' };
}
