/**
 * CuraFlow — Kompakte Uhrzeiten für Plan- und Wunschansichten
 *
 * In einer Tabellenzelle oder einem Chip ist "07:00-14:00" zu breit: eine volle
 * Stunde braucht kein ":00", und eine einstellige Stunde keine führende Null.
 * Aus "07:00-14:00" wird "7-14", aus "07:00-14:30" wird "7-14:30". Minuten
 * bleiben also erhalten, sie fallen nur weg, wenn sie null sind.
 *
 * Bewusst eine reine Formatierung ohne Zeitfenster-Wissen: sie gilt für
 * Zeitfenster, für individuell gesetzte Start-/Endzeiten eines Eintrags und für
 * die Wunschkiste gleichermaßen.
 *
 * @module utils/timeRange
 */

/**
 * Eine Uhrzeit kompakt: `07:00` → `7`, `10:30` → `10:30`, `07:00:00` → `7`.
 * Unbekannte oder unvollständige Werte ergeben `''`.
 */
export const formatCompactTime = (value?: string | null): string => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return '';

  const hours = String(Number(match[1]));
  const minutes = Number(match[2]);
  return minutes === 0 ? hours : `${hours}:${String(minutes).padStart(2, '0')}`;
};

/**
 * Ein Zeitraum kompakt: `('07:00', '14:00')` → `7-14`,
 * `('08:30', '16:00')` → `8:30-16`. Fehlt eine der beiden Zeiten, ist das
 * Ergebnis `''` — eine halbe Angabe wäre irreführend.
 */
export const formatCompactTimeRange = (
  start?: string | null,
  end?: string | null,
): string => {
  const from = formatCompactTime(start);
  const to = formatCompactTime(end);
  if (!from || !to) return '';
  return `${from}-${to}`;
};
