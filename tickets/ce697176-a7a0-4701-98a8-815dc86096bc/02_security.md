# Security & Redaction

- Ticket: #ce697176-a7a0-4701-98a8-815dc86096bc — Scrollen im Popup nicht möglich
- Stage: `security`
- Status: `done`
- Bearbeiter: Security-Bot (ai)
- Provider/Modell: `openai_local` / `gemma-4`
- Gestartet: 2026-08-14 08:17:02
- Beendet: 2026-08-14 08:17:14
- Dauer: 11012 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

### Coding-Prompt

Fix the scrolling issue in the 'Rotation Planner' popup. On macOS (specifically identified on MacBook Air), users are unable to scroll down, preventing the full text from being readable. Review the CSS overflow properties, height constraints, and the implementation of the scrollable container within the popup to ensure compatibility with macOS/WebKit-based browsers.

### Redigierte Beschreibung

Beim Popup im Rotationsplaner, um die Rotationen in den Wochenplan zu übertragen, kann man nicht runterscrollen und der Text ist nicht bis zu Ende lesbar (am Macbook Air)

--- Automatisch übermittelte Informationen ---
{
  "system": "CuraFlow",
  "url": "https://cf.coolify.[REDACTED_DOMAIN].de",
  "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/[REDACTED_IPV4] Safari/537.36",
  "platform": "MacIntel",
  "language": "de-DE",
  "screen": "1470x956",
  "timestamp": "2026-08-14T08:16:57.862Z",
  "appVersion": "1.0.0",
  "referrer": "",
  "userId": "[REDACTED_UUID]",
  "userEmail": "[REDACTED_EMAIL]",
  "userName": "[REDACTED_NAME]",
  "reporterName": "[REDACTED_NAME]",
  "reporterEmail": "[REDACTED_EMAIL]",
  "tenant": "[REDACTED_TENANT_ID]"
}

## Coding-Prompt (redacted)

```
Fix the scrolling issue in the 'Rotation Planner' popup. On macOS (specifically identified on MacBook Air), users are unable to scroll down, preventing the full text from being readable. Review the CSS overflow properties, height constraints, and the implementation of the scrollable container within the popup to ensure compatibility with macOS/WebKit-based browsers.
```

## Redacted Description

```
Beim Popup im Rotationsplaner, um die Rotationen in den Wochenplan zu übertragen, kann man nicht runterscrollen und der Text ist nicht bis zu Ende lesbar (am Macbook Air)

--- Automatisch übermittelte Informationen ---
{
  "system": "CuraFlow",
  "url": "https://cf.coolify.[REDACTED_DOMAIN].de",
  "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/[REDACTED_IPV4] Safari/537.36",
  "platform": "MacIntel",
  "language": "de-DE",
  "screen": "1470x956",
  "timestamp": "2026-08-14T08:16:57.862Z",
  "appVersion": "1.0.0",
  "referrer": "",
  "userId": "[REDACTED_UUID]",
  "userEmail": "[REDACTED_EMAIL]",
  "userName": "[REDACTED_NAME]",
  "reporterName": "[REDACTED_NAME]",
  "reporterEmail": "[REDACTED_EMAIL]",
  "tenant": "[REDACTED_TENANT_ID]"
}
```

## Vollstaendiges Output-Payload

```json
{
  "redacted_text": "Beim Popup im Rotationsplaner, um die Rotationen in den Wochenplan zu übertragen, kann man nicht runterscrollen und der Text ist nicht bis zu Ende lesbar (am Macbook Air)\n\n--- Automatisch übermittelte Informationen ---\n{\n  \"system\": \"CuraFlow\",\n  \"url\": \"https://cf.coolify.[REDACTED_DOMAIN].de\",\n  \"userAgent\": \"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/[REDACTED_IPV4] Safari/537.36\",\n  \"platform\": \"MacIntel\",\n  \"language\": \"de-DE\",\n  \"screen\": \"1470x956\",\n  \"timestamp\": \"2026-08-14T08:16:57.862Z\",\n  \"appVersion\": \"1.0.0\",\n  \"referrer\": \"\",\n  \"userId\": \"[REDACTED_UUID]\",\n  \"userEmail\": \"[REDACTED_EMAIL]\",\n  \"userName\": \"[REDACTED_NAME]\",\n  \"reporterName\": \"[REDACTED_NAME]\",\n  \"reporterEmail\": \"[REDACTED_EMAIL]\",\n  \"tenant\": \"[REDACTED_TENANT_ID]\"\n}",
  "coding_prompt": "Fix the scrolling issue in the 'Rotation Planner' popup. On macOS (specifically identified on MacBook Air), users are unable to scroll down, preventing the full text from being readable. Review the CSS overflow properties, height constraints, and the implementation of the scrollable container within the popup to ensure compatibility with macOS/WebKit-based browsers.",
  "findings": [
    {
      "type": "PII",
      "note": "The full name of the user/reporter 'bjoern.kalkbrenner' was present in the unredacted fields."
    },
    {
      "type": "PII",
      "note": "The specific tenant ID and User ID (UUID) are sensitive identifiers for the system environment."
    },
    {
      "type": "PII",
      "note": "The URL contains a specific sub-domain/hospital identifier (kliniksued-rostock.de) which could be considered sensitive organizational data."
    }
  ],
  "open_questions": [
    {
      "question": "Is it permissible to include the specific hospital/domain name in the technical documentation/tickets?"
    }
  ],
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n### Coding-Prompt\n\nFix the scrolling issue in the 'Rotation Planner' popup. On macOS (specifically identified on MacBook Air), users are unable to scroll down, preventing the full text from being readable. Review the CSS overflow properties, height constraints, and the implementation of the scrollable container within the popup to ensure compatibility with macOS/WebKit-based browsers.\n\n### Redigierte Beschreibung\n\nBeim Popup im Rotationsplaner, um die Rotationen in den Wochenplan zu übertragen, kann man nicht runterscrollen und der Text ist nicht bis zu Ende lesbar (am Macbook Air)\n\n--- Automatisch übermittelte Informationen ---\n{\n  \"system\": \"CuraFlow\",\n  \"url\": \"https://cf.coolify.[REDACTED_DOMAIN].de\",\n  \"userAgent\": \"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/[REDACTED_IPV4] Safari/537.36\",\n  \"platform\": \"MacIntel\",\n  \"language\": \"de-DE\",\n  \"screen\": \"1470x956\",\n  \"timestamp\": \"2026-08-14T08:16:57.862Z\",\n  \"appVersion\": \"1.0.0\",\n  \"referrer\": \"\",\n  \"userId\": \"[REDACTED_UUID]\",\n  \"userEmail\": \"[REDACTED_EMAIL]\",\n  \"userName\": \"[REDACTED_NAME]\",\n  \"reporterName\": \"[REDACTED_NAME]\",\n  \"reporterEmail\": \"[REDACTED_EMAIL]\",\n  \"tenant\": \"[REDACTED_TENANT_ID]\"\n}",
  "_artifacts": [
    {
      "kind": "redacted_description",
      "filename": "redacted_description.md",
      "content": "Beim Popup im Rotationsplaner, um die Rotationen in den Wochenplan zu übertragen, kann man nicht runterscrollen und der Text ist nicht bis zu Ende lesbar (am Macbook Air)\n\n--- Automatisch übermittelte Informationen ---\n{\n  \"system\": \"CuraFlow\",\n  \"url\": \"https://cf.coolify.[REDACTED_DOMAIN].de\",\n  \"userAgent\": \"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/[REDACTED_IPV4] Safari/537.36\",\n  \"platform\": \"MacIntel\",\n  \"language\": \"de-DE\",\n  \"screen\": \"1470x956\",\n  \"timestamp\": \"2026-08-14T08:16:57.862Z\",\n  \"appVersion\": \"1.0.0\",\n  \"referrer\": \"\",\n  \"userId\": \"[REDACTED_UUID]\",\n  \"userEmail\": \"[REDACTED_EMAIL]\",\n  \"userName\": \"[REDACTED_NAME]\",\n  \"reporterName\": \"[REDACTED_NAME]\",\n  \"reporterEmail\": \"[REDACTED_EMAIL]\",\n  \"tenant\": \"[REDACTED_TENANT_ID]\"\n}"
    },
    {
      "kind": "coding_prompt",
      "filename": "coding_prompt.md",
      "content": "Fix the scrolling issue in the 'Rotation Planner' popup. On macOS (specifically identified on MacBook Air), users are unable to scroll down, preventing the full text from being readable. Review the CSS overflow properties, height constraints, and the implementation of the scrollable container within the popup to ensure compatibility with macOS/WebKit-based browsers."
    }
  ]
}
```
