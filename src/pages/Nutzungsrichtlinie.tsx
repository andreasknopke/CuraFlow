import { Link } from 'react-router-dom';

/**
 * IT- und Datenschutz-Nutzungsrichtlinie — CuraFlow.
 *
 * Verbindliche Regelungen für alle Beschäftigten, die CuraFlow nutzen.
 * Dient zugleich als Nachweis der Unterweisung nach Art. 32 DSGVO / § 26 BDSG.
 * Der verbindliche Quelltext liegt in `docs/datenschutz/Nutzungsrichtlinie.md`;
 * diese Seite spiegelt dessen Inhalt für die Anwendung wider.
 */
export default function NutzungsrichtliniePage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <header className="mb-8">
          <h1 className="text-3xl font-bold">IT- und Datenschutz-Nutzungsrichtlinie</h1>
          <p className="mt-2 text-sm text-slate-500">
            Verbindliche Regelungen für alle Beschäftigten, die CuraFlow nutzen
          </p>
        </header>

        <div className="space-y-8">
          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">1. Geltungsbereich und Zweck</h2>
            <p className="leading-relaxed text-slate-700">
              CuraFlow ist ein webbasiertes Dienstplanungs- und
              Personalverwaltungssystem für Krankenhäuser. Es verarbeitet
              personenbezogene Daten von Beschäftigten (Stamm-, Kontakt-,
              Beschäftigungs-, Dienstplan-, Abwesenheits- und Wunschdaten,
              Qualifikationen, Zeitkonten) — jedoch keine Patientendaten.
            </p>
            <p className="mt-3 leading-relaxed text-slate-700">
              Diese Richtlinie gilt für jede Nutzung von CuraFlow, unabhängig vom
              verwendeten Endgerät. Wer CuraFlow nutzt, verpflichtet sich zur
              Einhaltung dieser Richtlinie sowie der allgemeinen Datenschutz- und
              IT-Regelungen des Hauses.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">2. Grundregeln im Umgang mit personenbezogenen Daten</h2>
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              <li>Vertraulichkeit: Daten ausschließlich für dienstliche Zwecke verarbeiten.</li>
              <li>Datenminimierung: nur die Daten einsehen, die für die Aufgabe nötig sind.</li>
              <li>Richtigkeit: unrichtige Daten korrigieren bzw. melden.</li>
              <li>Keine Privatnutzung personenbezogener Daten.</li>
              <li>Ausdrucke auf das Minimum beschränken und sicher entsorgen.</li>
            </ul>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">3. Zugangsdaten und Authentifizierung</h2>
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              <li>Zugangsdaten sind personengebunden und dürfen nicht weitergegeben werden.</li>
              <li>Passwort geheim halten (mind. 12 Zeichen); bei Verdacht sofort ändern.</li>
              <li>Zwei-Faktor-Authentifizierung nutzen, sofern eingerichtet oder angeordnet.</li>
              <li>Beim Verlassen des Arbeitsplatzes den Rechner sperren oder abmelden.</li>
              <li>Ungewöhnliche Anmeldeversuche oder Aktivitäten unverzüglich dem IT-Betrieb melden.</li>
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              <strong>Automatisches Abmelden:</strong> CuraFlow meldet nach einer
              Zeit der Inaktivität automatisch ab. Die Zeitspanne ist im Konto
              („Automatisches Abmelden konfigurieren") wählbar: 15 Minuten,
              30 Minuten, 1 Stunde oder Aussetzen für den laufenden Tag. Standard
              ist 15 Minuten. Längere Zeitspannen sind nur an Einzelarbeitsplätzen
              zulässig.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">4. Besonders schützenswerte Daten (Gesundheitsdaten, Art. 9 DSGVO)</h2>
            <p className="leading-relaxed text-slate-700">
              Abwesenheitsdaten (z. B. Krankheit, Mutterschutz,
              Beschäftigungsverbot) sind Gesundheitsdaten nach Art. 9 DSGVO und
              genießen besonderen Schutz. Sie sind streng vertraulich zu
              behandeln und dürfen nur von Personen eingesehen werden, die sie
              zur konkreten Aufgabenwahrnehmung benötigen. Gesundheitsbezogene
              Angaben dürfen nicht ausgehängt, offen sichtbar gemacht oder an
              Unbeteiligte weitergegeben werden.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">5. Rollen und Berechtigungen</h2>
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              <li>Jeder Nutzer erhält nur die Rechte, die er für seine Aufgabe benötigt.</li>
              <li>Höhere Berechtigungen ausschließlich über die zuständige Stelle beantragen.</li>
              <li>Berechtigungen bei Aufgaben-, Abteilungswechsel oder Ausscheiden anpassen.</li>
              <li>Daten nur im Rahmen der zugewiesenen Rolle und des Aufgabenbereichs verarbeiten.</li>
            </ul>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">6. Verhalten am Arbeitsplatz und mobile Nutzung</h2>
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              <li>Bildschirminhalte mit personenbezogenen Daten nur dienstlich erforderlich teilen.</li>
              <li>Exporte und Screenshots nur an dienstlich zulässigen, geschützten Orten speichern.</li>
              <li>Beim E-Mail-Versand auf korrekte Empfänger und minimalen Umfang achten.</li>
              <li>Für den Heimzugriff gelten diese Regeln unverändert.</li>
            </ul>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">7. Meldepflichten</h2>
            <p className="leading-relaxed text-slate-700">
              Datenschutzvorfälle — insbesondere Verlust von Zugangsdaten,
              versehentliche Offenlegung personenbezogener Daten, Fehlversand oder
              unbefugte Zugriffe — sind unverzüglich dem IT-Betrieb und der
              Datenschutzbeauftragten (datenschutz@kliniksued-rostock.de) zu
              melden.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">8. Unterweisung und Verpflichtung</h2>
            <p className="leading-relaxed text-slate-700">
              Diese Richtlinie wird vor bzw. bei erstmaliger Nutzung ausgehändigt
              und die Kenntnisnahme bestätigt. Die Unterweisung erfolgt einmalig
              bei Aufnahme der Tätigkeit, wird regelmäßig (empfohlen: jährlich)
              sowie anlassbezogen aufgefrischt. Verstöße können arbeitsrechtliche
              Konsequenzen haben.
            </p>
          </section>

          <div className="rounded-lg border border-slate-200 bg-surface p-6 text-sm">
            <Link to="/datenschutz" className="font-medium text-indigo-600 hover:underline">
              Zur Datenschutzerklärung →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
