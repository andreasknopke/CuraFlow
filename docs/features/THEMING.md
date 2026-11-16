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
```

Alle neutralen Flächen nutzen denselben Farbton (210 20 % bzw. 210 40 %), damit
das Dimmen die Farbe nicht verschiebt — sonst wirkt die Seite grau, während die
Karten bläulich bleiben.

---

## 3. Dateien

| Zweck | Datei |
|---|---|
| Reine Logik, Speicherformat, Anwenden aufs DOM | `src/theme/themeMode.ts` |
| Context + Provider | `src/components/ThemeModeProvider.tsx` |
| Sonne/Mond-Menü | `src/components/ThemeToggle.tsx` |
| Palette-Token | `src/index.css` (`:root`, `.dark`) |
| Palette → Tailwind | `tailwind.config.js` (`colors.surface`, `colors.slate`) |

---

## 4. Tests

| Test | Prüft |
|---|---|
| `src/theme/__tests__/themeMode.test.ts` | Auflösung von `system`, Clamping der Helligkeit, Parser für gespeicherte Werte |
| `src/components/__component_tests__/ThemeToggle.test.tsx` | `dark`-Klasse wird gesetzt/entfernt, Auswahl wird gespeichert, Helligkeit wird beim ersten Render angewandt, defekter Speicher fällt auf Defaults zurück |

---

## 5. Bekannte Grenzen

- Das Theme gilt für die **Department-App** (`index.html`). Die Master-App
  (`master.html`) hat eine eigene Wurzel und bleibt hell.
- Inline gesetzte Farben (Dienstfarben aus den Farbeinstellungen, Zellfarben
  im Wochenplan) werden nicht transformiert. Das ist gewollt: eine
  konfigurierte Dienstfarbe soll in jedem Theme dieselbe bleiben.
