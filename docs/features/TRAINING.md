# Feature: Weiterbildungsplanung (Training)

> Die vollständige Dokumentation dieses Features ist in [VACATION.md](./VACATION.md#feature-weiterbildungsplanung-training) enthalten, da Urlaub und Weiterbildung dieselbe Kalenderkomponente teilen.

---

## Kurzreferenz

| Datei | Funktion |
|---|---|
| `src/pages/Training.jsx` | Seiten-Einstiegspunkt (~699 Zeilen) |
| `src/components/training/TrainingOverview.jsx` | Übersicht aller Mitarbeitenden × Modalitäten |
| `src/components/training/TransferToSchedulerDialog.jsx` | Übernahme in den Dienstplan |
| `src/components/vacation/DoctorYearView.jsx` | Jahresansicht (geteilt mit Vacation) |

## Besonderheiten

- Weiterbildungseinträge sind `shift_entries` mit `section = 'Rotationen'`
- Modalitäten werden dynamisch aus `workplaces` (Kategorie-Filter) geladen
- `TransferToSchedulerDialog` erstellt Batch-Einträge über `/api/atomic/batch`

## Spiegelmodus (Mirror Mode)

Der Weiterbildungs-Rotationsplaner kann den Dienstplan **spiegeln** (Tenant-Weiche `SystemSetting`
`training_rotation_mirror`, Admin-Einstellungen). Aktiv wird die Arbeitsstelle jeder aktiven Rotation als
materialisierte `ShiftEntry`-Zeile (`rotation_mirror = 1`) in den Scheduler geschrieben — der Rotationsplaner
bleibt die Quelle der Wahrheit (ADR-0007).

- **Server-Sync**: reiner Planner `planRotationMirrorRows`
  (`server/utils/rotationMirrorPlan.ts`) + Engine `syncTrainingRotationMirror`
  (`server/utils/rotationMirror.ts`, Reconcile in einer Transaktion). Trigger:
  Rotations-Änderung (`replaceTrainingRotationRange`, `TrainingRotation`-Writes
  und Positions-Umbenennung), Schreiben der Weiche `training_rotation_mirror`
  selbst (`syncMirrorAfterSettingWrite`), jeder `ShiftEntry`-Write (Registry;
  synchronisiert das ganze Fenster für alle Ärzte, weil eine manuelle Zeile eine
  fremde Spiegelzeile verdrängen kann) sowie der Safety-Net-Endpoint
  `POST /api/rotation-mirror/sync` (Fenster ≤ 3 Jahre). Der Regler-Schreibvorgang
  schaltet den Modus sofort wirksam: Ein materialisiert die aktuellen
  Rotationen, Aus löscht alle `rotation_mirror = 1` Zeilen.
- **Verdrängung/Entfernung**: Eine gespiegelte Zeile wird **nicht** geplant, wenn
  ein Override existiert, der Arzt manuell (anderswo) eingeteilt ist, eine
  blockierende Abwesenheit hat (und der Arbeitsplatz keine Überlappung erlaubt),
  nicht verfügbar ist (Stellenplan/Vertrag) oder die Zelle manuell belegt/gesperrt
  ist — letzteres nur bei **Einzelbelegung** (`allows_multiple`, wie im Frontend:
  Arbeitsplatz-Flag vor Kategorie, `Rotationen` standardmäßig mehrfach belegbar).
  Entfernt man die Ursache (z. B. **Frei aufheben**, auch einer zentralen
  Abwesenheit), erzeugt der nächste Sync die Zeile neu.
- **Client**: Gespiegelte Zeilen sind abgeleitete Daten — `findOccupyingShift`/`otherShiftsOnDate`
  (`src/components/schedule/placement/decide.ts`) schließen sie aus; der Sentinel
  (`server/repos/shiftEntryRepo.ts`) überspringt sie. Ein bewusstes Entfernen (Chip-Wegklicken)
  erzeugt ein `TrainingRotationMirrorOverride`; eine Rotation-Änderung leert die Overrides
  für den betroffenen Arzt/Zeitraum. Ein Bearbeiten eines Spiegel-Chips wandelt die Zeile in
  eine manuelle Zeile um (`rotation_mirror = 0`), damit die Bearbeitung gewinnt.
- **Aus**: Schaltet den Modus aus, löscht der nächste Sync (bzw. sofort der
  Weichen-Trigger) alle `rotation_mirror = 1` Zeilen.

## Test-Szenarien

Vollständige Szenarien: [VACATION.md – Weiterbildung](./VACATION.md#test-szenarien--weiterbildung)

### T-TRG-03: Übersicht aller Mitarbeitenden

```
Aktion: Ansicht auf "Übersicht" umschalten
Erwartet:
  - Tabelle: Mitarbeitende × Monate
  - Weiterbildungstage (CT, MRT etc.) farblich markiert
  - Summen je Mitarbeiter und je Modalität sichtbar
```

### T-TRG-04: Modalitäten dynamisch erweitern

```
Aktion: Neuen Arbeitsbereich (Kategorie 'Rotationen', Name 'PET-CT') anlegen
Erwartet:
  - Training-Page zeigt neuen Reiter/Tab 'PET-CT'
  - Einträge können für neue Modalität erstellt werden
```
