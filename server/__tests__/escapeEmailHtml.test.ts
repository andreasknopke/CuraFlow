/**
 * Unit tests for the HTML escaper used by the transactional e-mail templates.
 *
 * Invitation, temporary-password and certificate-reminder mails interpolate
 * user-controlled names into HTML, so every such value must be escaped before
 * it reaches the body.
 */
import { describe, expect, it } from 'vitest';
import { escapeEmailHtml } from '../utils/email.js';

describe('escapeEmailHtml', () => {
  it('neutralizes every HTML metacharacter', () => {
    expect(escapeEmailHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });

  it('escapes ampersands first so entities are not double-decoded', () => {
    expect(escapeEmailHtml('a & b')).toBe('a &amp; b');
    expect(escapeEmailHtml('&lt;')).toBe('&amp;lt;');
  });

  it('escapes single quotes', () => {
    expect(escapeEmailHtml("O'Brien")).toBe('O&#39;Brien');
  });

  it('treats null, undefined and numbers as text', () => {
    expect(escapeEmailHtml(null)).toBe('');
    expect(escapeEmailHtml(undefined)).toBe('');
    expect(escapeEmailHtml(42)).toBe('42');
  });

  it('leaves plain text untouched', () => {
    expect(escapeEmailHtml('Dr. Müller-Lüdenscheidt')).toBe('Dr. Müller-Lüdenscheidt');
  });
});
