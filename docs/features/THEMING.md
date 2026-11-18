# Feature: Design (Hell / Dunkel / Tageshelligkeit)

**Status:** Implementiert
**Erstellungsdatum:** 2026-11-16

---

## 1. Zusammenfassung

Kopfzeile → Sonne/Mond-Symbol öffnet ein Menü mit zwei unabhängigen
Einstellungen:

| Einstellung | Werte | Wirkung |
|---|---|---|
| Design | Hell · Dunkel · System | Schaltet die neutrale Palette um |
| Helligkeit (Tag) | 100 % · 95 % · 90 % · 85 % | Wie hell die weißen Flächen im hellen Design sind |

„System" folgt `prefers-color-scheme` und reagiert live auf einen Wechsel der
Betriebssystem-Einstellung. Die Helligkeitsstufen wirken nur im hellen Design;
im dunklen Design bleiben sie sichtbar, aber deaktiviert, damit das Menü nicht
zwischen den Modi springt.

Die Einstellung liegt **pro Gerät** in `localStorage` (`curaflow.theme`) und
wird vor dem ersten Paint angewandt. Sie bewusst nicht auf dem Benutzerkonto:
das Konto kommt erst nach einem API-Roundtrip, was bei jedem Laden kurz das
falsche Design zeigen würde.

---

## 2. Wie das Theme aufgebaut ist

Es gibt **zwei** Farbschichten:

1. **Neutrale Palette** — `white`, `slate-50 … slate-950` sowie die
   shadcn-Token (`--background`, `--border`, …). Sie läuft über CSS-Variablen
   (`--cf-*` in `src/index.css`) und wird in `tailwind.config.js` als
   `hsl(var(--cf-…) / <alpha-value>)` eingebunden.
2. **Semantische Farben** — Rot, Amber, Emerald, Blau, Indigo, die
   Dienstfarben aus den Farbeinstellungen. Sie bleiben **literal** und werden
   in keinem Theme umgefärbt: sie tragen Bedeutung (Urlaub, Krank, genehmigt,
   abgelehnt, welcher Dienst).

Dadurch genügt eine Stelle, um ein Theme zu definieren, statt ~1000
Utility-Klassen zu ändern.

### 2.1 Warum `bg-surface` statt `bg-white`

`text-white` wird auf farbigen Flächen verwendet (Chips, rote Buttons) und muss
überall weiß bleiben. Ein pauschales Überschreiben von `white` würde diese
Texte im dunklen Design unlesbar machen. Deshalb gilt:

- `bg-white` → **`bg-surface`** (themed) — 83 Dateien, mechanisch ersetzt.
- `text-white`, `border-white` bleiben literal.

**Regel für neuen Code:** Hintergründe immer `bg-surface` / `bg-slate-*`,
niemals `bg-white`. `text-white` nur auf farbigen Flächen.

### 2.2 Tageshelligkeit

`--cf-bg-brightness` (Zahl 85–100) skaliert die Helligkeit der hellen Flächen:

```css
--cf-surface: 210 20% calc(var(--cf-bg-brightness) * 1%);
--cf-slate-200: 214 32% calc(var(--cf-bg-brightness) * 1% - 9%);
```

**Wichtig: feste Abstände, keine Faktoren.** Die Stufen liegen eine feste Zahl
Prozentpunkte unter der Fläche, nicht einen Bruchteil davon. Mit
`brightness * 0.91` bleibt das *Verhältnis* gleich, aber der *Unterschied*
schrumpft mit — bei 85 % war jeder Abstand um 15 % kleiner, und die ganze
neutrale Hierarchie (Kartenrahmen, Trennlinien, gedämpfte Zeilen) wurde matschig,
genau wenn jemand zum Entlasten der Augen abdunkelt. Mit festen Abständen
(2 / 4 / 9 / 16 Punkte) sind die Abstände bei 100 / 95 / 90 / 85 % identisch, und
bei 100 % kommen exakt die alten Werte heraus.

Alle neutralen Flächen nutzen denselben Farbton (210 20 % bzw. 210 40 %), damit
das Dimmen die Farbe nicht verschiebt — sonst wirkt die Seite grau, während die
Karten bläulich bleiben.

### 2.3 Gitterlinien im Wochenplan

`--cf-grid-line` ist ein **eigenes** Token (Tailwind: `border-grid`), nicht
`border-slate-100`:

```css
/* hell */
--cf-grid-line: 214 30% calc(var(--cf-bg-brightness) * 1% - 12%);
/* dunkel */
--cf-grid-line: 218 18% 25%;
```

Die Zellgrenzen lagen vorher bei `border-slate-100` — auf weißem Grund ein
Kontrast von **1,05–1,10 : 1**, also praktisch die Hintergrundfarbe. Zusätzlich
war die Linie *blauer* als die Fläche (40 % statt 20 % Sättigung) und wirkte
dadurch wie ein Farbfehler statt wie eine Linie.

-12 Punkte unter der Fläche ergeben gemessen **1,34–1,42 : 1** über alle
Helligkeitsstufen. Im Dunkelmodus liegt die Linie *über* der Fläche (25 % gegen
13 %), weil dort „heller" die sichtbare Richtung ist.

Verwendet in: Zelle (`DroppableCell`), Tages-Spalte, Zeilenbeschriftung,
Zeilen- und Kopfzeilentrenner. `--border` (Karten, Inputs) ist bewusst getrennt:
ein Kartenrahmen darf schwächer sein als eine Gitterlinie.

Gemessene Kontraste:

| Element | Hell 100 % | Hell 85 % | Dunkel |
|---|---|---|---|
| Gitterlinie ↔ Zelle | 1,34 | 1,43 | 1,53 |
| Gitterlinie ↔ Zelle (Zeilen-Tönung) | 1,31 | 1,56 | 1,51 |
| Kartenrahmen ↔ Karte | 1,24 | 1,31 | 1,62 |

Vorher: Gitterlinie 1,05–1,10 (hell), Kartenrahmen 1,11 (dunkel — die
shadcn-Grautöne `0 0% 14.9%` lagen auf derselben Helligkeit wie die Kartenfläche
und wurden deshalb ebenfalls auf die bläuliche Skala gezogen).

### 2.4 Vom Planer konfigurierte Farben („Farben anpassen")

Bereichs- und Arbeitsplatzfarben liegen in `ColorSetting` als **Pastellfläche
plus dunkle Schrift** — richtig für das helle Design, im dunklen das hellste
Element auf dem Bildschirm. Deshalb werden sie **nicht** als aufgelöste Farbe
aufs Element geschrieben, sondern als CSS-Variablen:

| Klasse | Verwendung | Hell | Dunkel |
|---|---|---|---|
| `cf-tint` | Bereichskopf, Zeilenbeschriftung, Springer-Chips | konfigurierte Farbe (100 %) | dieselbe Farbe mit 18 % Alpha auf dunklem Grund, Schrift Richtung Weiß |
| `cf-tint-wash` | Zellen-/Zeilentönung | konfigurierte Farbe mit `--cf-tint-strength` (20 % bzw. 30 %) | 10 % Alpha, Schrift Richtung Weiß |

```
--cf-tint-bg        konfigurierte Hintergrundfarbe
--cf-tint-text      konfigurierte Schriftfarbe (optional)
--cf-tint-strength  nur Wash: Alpha im hellen Design, z. B. 20%
```

Die Regel steht in `src/index.css`; die Verdrahtung im Wochenplan macht
`tintProps()` in `ScheduleBoard.tsx`. Weil die Rohwerte unverändert im Modell
bleiben, exportiert die PDF-Ausgabe weiterhin die konfigurierte Farbe.

Gemessen im Browser (berechnete Farben):

| Element | Hell (Fläche / Schrift) | Dunkel (Fläche / Schrift) |
|---|---|---|
| Bereichskopf, eingebaute Palette | lum 231 / 53 | lum 37 / 231 |
| Bereichskopf, konfiguriert | lum 232 / 58 | lum 56 / 192 |
| Springer-Chip | lum 242 / 78 | lum 58 / 198 |
| „Verfügbar"-Zone | lum 250 / 10 | lum 33 / 245 |

Vor der Korrektur blieben die Flächen im dunklen Design bei lum 231–250 — bei
einer Seite mit lum 18.

Die **eingebaute** Palette (`STATIC_SECTIONS`, `SECTION_CONFIG`) nutzt stattdessen
Tailwind-Klassen mit `dark:`-Variante, z. B.
`bg-blue-100 text-blue-900 dark:bg-blue-400/15 dark:text-blue-100`.

### 2.5 Semantische Farben (Rot, Amber, Grün, …)

Die neutrale Palette ist über CSS-Variablen themebar; die **semantischen** Farben
sind es bewusst nicht — sie tragen Bedeutung (Urlaub, Krank, genehmigt,
abgelehnt, welcher Dienst) und müssen ihren Farbton behalten. Ihre Schattierungen
gehen aber von einer **hellen** Fläche aus: `bg-amber-50` ist ein Fast-Weiß,
`text-red-700` ein dunkles Rot. Im Dunkelmodus ergab das genau das, was in den
Screenshots kaputt aussah: ein helles Panel mit unlesbarer dunkler Schrift.

`src/index.css` (Block „Semantic colours in the dark theme") paart die beiden
deshalb in einem Rutsch:

| Was | Im Dunkelmodus |
|---|---|
| `bg-*-50` / `bg-*-100` (auch mit Alpha) | durchscheinende Tönung desselben Farbtons, 9 % bzw. 15 % |
| `text-*-600 … -900` | derselbe Farbton, 35 % Richtung Weiß gehoben |
| `border-*-100` / `-200` | Tönung desselben Farbtons, 18 % bzw. 26 % |

Warum ein zentraler Block und nicht `dark:` an jeder Stelle: Es gibt **~1000**
solcher Klassen im Code. Der Block steht bewusst **außerhalb** jedes `@layer` —
Tailwind legt Utilities in `@layer utilities` ab, und eine ungelayerte Regel
gewinnt gegen jede gelayerte, unabhängig von der Spezifität. So gilt die Regel
für bestehenden und neuen Code gleichermaßen.

**Nicht** angefasst: `bg-*-500/-600` (farbige Buttons behalten ihre satte Füllung
und weiße Schrift), `text-white`, Inline-Farben (Wunsch-Streifen, konfigurierte
Dienstfarben über `--cf-tint-*`) und die Druckausgabe (`@media screen`).

Nebenwirkung, die man kennen sollte: an einzelnen Stellen gesetzte
`dark:bg-*`-Varianten werden von diesem Block überschrieben (er gewinnt). Sie
bleiben als Absichtserklärung im Code, sind aber nicht mehr wirksam.

Gemessen im Browser an den betroffenen Panels:

| | Hell | Dunkel |
|---|---|---|
| hellste Fläche | lum 255 | lum **47** |
| schlechtester Textkontrast | 3,07 : 1\* | **6,53 : 1** |

\* `text-amber-600` auf `bg-amber-50` — schon vor dem Darkmode so, nicht
Gegenstand dieser Änderung.

### 2.6 Mitarbeiter-Chips (Rollenfarben)

Ein Chip steht für eine Person und trägt deren **Rollenfarbe** — wieder ein
konfiguriertes Pastellpaar, also derselbe Fall wie 2.4. Der Chip bekommt deshalb
`cf-tint` und die Variablen; die rohen Farben bleiben nur für Verbraucher
erhalten, die eine echte Farbe brauchen (Verlaufsstreifen, PDF).

**Wichtig:** Ein Inline-`backgroundColor` schlägt die Klasse und würde den Chip
im hellen Design festnageln. Deshalb entfernt `resolveChipPaint()`
(`src/utils/colorTint.ts`) es, sobald Tint-Variablen vorhanden sind, und liefert
nur diese. Genau dieser Fehler ließ die Chips im Dunkelmodus grell.

Betroffene Stellen: `DraggableShift` (Zellen-Chip, Drag-Klon), `DraggableDoctor`
(Seitenleiste), `useCellRenderers` (beide Drag-Klone), die Verfügbar-Chips und
der Springer-Chip (`SPRINGER_CHIP_COLOR`).

### 2.7 Uhrzeit auf dem Chip

Die Uhrzeit erbt die **Vordergrundfarbe des Chips** (`opacity-80`) statt eines
festen Slate-Tons. Ein fester Ton wäre in genau einem der beiden Themes falsch:
heller Text auf hellem Chip (die Chips waren ja pastell) oder dunkler Text auf
dunklem Chip. Da die Chipfarbe in beiden Themes passt, passt die geerbte
Schrift mit.

Gemessener Kontrast (WCAG-Verhältnis):

| Chip | Hell | Dunkel |
|---|---|---|
| Rollenfarbe (getintet) | 7,15 : 1 | 5,70 : 1 |
| Wunschfarbe (literal, Streifen) | 6,37 : 1 | 6,37 : 1 |

---

## 3. Dateien

| Zweck | Datei |
|---|---|
| Reine Logik, Speicherformat, Anwenden aufs DOM | `src/theme/themeMode.ts` |
| Context + Provider | `src/components/ThemeModeProvider.tsx` |
| Sonne/Mond-Menü | `src/components/ThemeToggle.tsx` |
| Palette-Token | `src/index.css` (`:root`, `.dark`) |
| Palette → Tailwind | `tailwind.config.js` (`colors.surface`, `colors.slate`) |
| Tint-Helfer (`tintProps`, `chipColorStyle`, `resolveChipPaint`) | `src/utils/colorTint.ts` |

---

## 4. Tests

| Test | Prüft |
|---|---|
| `src/theme/__tests__/themeMode.test.ts` | Auflösung von `system`, Clamping der Helligkeit, Parser für gespeicherte Werte |
| `src/components/__component_tests__/ThemeToggle.test.tsx` | `dark`-Klasse wird gesetzt/entfernt, Auswahl wird gespeichert, Helligkeit wird beim ersten Render angewandt, defekter Speicher fällt auf Defaults zurück |
| `src/components/schedule/__component_tests__/ScheduleBoardSectionTint.test.tsx` | Bereichs- und Arbeitsplatzfarben landen als `cf-tint`/`cf-tint-wash` samt Variablen am Element; eingebaute Palette nutzt die `dark:`-Variante |
| `src/utils/__tests__/colorTint.test.ts` | `resolveChipPaint` entfernt die literale Fläche eines getinteten Chips; literale Farben bleiben unberührt |

---

## 5. Bekannte Grenzen

- Das Theme gilt für die **Department-App** (`index.html`). Die Master-App
  (`master.html`) hat eine eigene Wurzel und bleibt hell.
- Inline gesetzte Farben (Dienstfarben aus den Farbeinstellungen, Zellfarben
  im Wochenplan) werden nicht transformiert. Das ist gewollt: eine
  konfigurierte Dienstfarbe soll in jedem Theme dieselbe bleiben.
