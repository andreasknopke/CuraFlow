/**
 * CuraFlow — Beschriftung der Einträge im Mitarbeiterplan.
 *
 * Die Matrix hat eine schmale Spalte pro Tag, deshalb trägt jeder Chip genau
 * eine Information. Welche, entscheidet der Planer unter „Ansicht anpassen":
 *
 * - `abbreviation` — Kürzel des Dienstes („RFr"), Abwesenheits-Code („U")
 * - `timeslot`     — Name des gewählten Zeitfensters („Früh")
 * - `time`         — genaue Arbeitszeit („07:00-14:00")
 *
 * Anders als `ScheduleTimeDisplayMode` (das eine Zusatzzeile *neben* einem
 * Namen ergänzt) ersetzt diese Einstellung die Beschriftung selbst. Die
 * Rückfallregel ist trotzdem dieselbe wie in Wochenplan und Dienstbesetzung —
 * `resolveScheduleTimeLabel` — damit eine fehlende Zeitfenster-Angabe nicht
 * zu einem leeren Chip führt.
 *
 * Die Einstellung ist eine Anzeigepräferenz des Benutzers, kein Planungsdatum:
 * sie liegt am Profil (`app_users.staff_plan_chip_label_mode`), damit sie auf
 * jedem Gerät gilt, und wird lokal gespiegelt — wie die Zeitangabe des
 * Wochenplans.
 *
 * @module utils/staffPlanChipLabel
 */

import {
  isStaffPlanChipLabelMode,
  type StaffPlanChipLabelMode,
} from '@/types/schedule';
import { resolveScheduleTimeLabel, isPlaceholderTimeslotLabel } from '@/utils/scheduleTimeDisplay';
import type { PreferenceStorage } from '@/utils/scheduleTimeDisplay';

/** Die Auswahl im Menü „Ansicht anpassen". */
export const STAFF_PLAN_CHIP_LABEL_OPTIONS: ReadonlyArray<{
  value: StaffPlanChipLabelMode;
  label: string;
}> = [
  { value: 'abbreviation', label: 'Dienstkürzel' },
  { value: 'timeslot', label: 'Zeitfenster' },
  { value: 'time', label: 'Genaue Zeit' },
];

/** localStorage-Schlüssel der Anzeigepräferenz. */
export const STAFF_PLAN_CHIP_LABEL_STORAGE_KEY = 'radioplan_staffPlanChipLabelMode';

/** Rückfall, wenn nichts gespeichert ist: das bisherige Verhalten. */
export const DEFAULT_STAFF_PLAN_CHIP_LABEL_MODE: StaffPlanChipLabelMode = 'abbreviation';

export interface StaffPlanChipLabelInput {
  mode: StaffPlanChipLabelMode;
  /** Kurzform des Eintrags, inklusive Abwesenheits-Codes („RFr", „U"). */
  abbreviation: string;
  /** Name des gewählten Zeitfensters, falls vorhanden. */
  timeslotLabel?: string | null;
  /** „07:00-14:00", falls bekannt. */
  timeRange?: string | null;
}

/**
 * Die Beschriftung eines Chips.
 *
 * Fällt auf das Kürzel zurück, wenn der gewünschte Wert fehlt: ein Dienst ohne
 * Zeitfenster soll trotzdem erkennbar bleiben, statt als leerer Chip zu
 * erscheinen. Abwesenheiten haben weder Zeitfenster noch Zeit und zeigen
 * deshalb immer ihren Code.
 *
 * Sonderfall „Zeitfenster": heißt das gewählte Fenster nur „Standard" (der
 * automatisch angelegte Platzhalter), gibt es nichts zu benennen. Der Chip
 * ersetzt das Kürzel durch die Zusatzinfo — fehlt sie, ist das Kürzel die
 * einzige nützliche Angabe. Anders im Wochenplan, der die Zusatzinfo *neben*
 * den Namen stellt: dort ist die Uhrzeit der ehrlichere Ersatz.
 */
export const resolveStaffPlanChipLabel = ({
  mode,
  abbreviation,
  timeslotLabel,
  timeRange,
}: StaffPlanChipLabelInput): string => {
  if (mode === 'abbreviation') return abbreviation;

  if (mode === 'timeslot' && isPlaceholderTimeslotLabel(timeslotLabel)) return abbreviation;

  const detail = resolveScheduleTimeLabel(mode, timeRange, timeslotLabel);
  return detail || abbreviation;
};

const getDefaultStorage = (): PreferenceStorage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/**
 * Liest die Beschriftungsart.
 *
 * Reihenfolge wie bei den übrigen Anzeige-Einstellungen: Wert aus dem
 * Benutzerprofil, dann der lokale Spiegel. Unlesbares fällt auf den Default.
 */
export const readStaffPlanChipLabelMode = (
  userValue?: unknown,
  storage: PreferenceStorage | null = getDefaultStorage(),
): StaffPlanChipLabelMode => {
  if (isStaffPlanChipLabelMode(userValue)) return userValue;

  try {
    const stored: unknown = JSON.parse(storage?.getItem(STAFF_PLAN_CHIP_LABEL_STORAGE_KEY) ?? 'null');
    if (isStaffPlanChipLabelMode(stored)) return stored;
  } catch {
    // Unlesbarer Wert — Default verwenden.
  }
  return DEFAULT_STAFF_PLAN_CHIP_LABEL_MODE;
};

export const writeStaffPlanChipLabelMode = (
  mode: StaffPlanChipLabelMode,
  storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
  try {
    storage?.setItem(STAFF_PLAN_CHIP_LABEL_STORAGE_KEY, JSON.stringify(mode));
  } catch {
    // Speichern ist optional; die Ansicht funktioniert auch ohne.
  }
};
