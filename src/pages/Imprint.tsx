import { Link } from 'react-router-dom';

/**
 * Impressum (Anbieterkennzeichnung, § 5 DDG).
 *
 * Öffentlich erreichbar — kein Login erforderlich. Alle Angaben, die noch
 * nicht verbindlich geklärt sind, sind als `[PLATZHALTER: …]` markiert und
 * müssen vor dem Produktivbetrieb durch die jeweils zuständige Stelle
 * (Betreiber, Geschäftsführung, Rechtsabteilung) ausgefüllt werden.
 */
export default function ImprintPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <header className="mb-8">
          <h1 className="text-3xl font-bold">Impressum</h1>
          <p className="mt-2 text-sm text-slate-500">
            Angaben gemäß § 5 Digitale-Dienste-Gesetz (DDG)
          </p>
        </header>

        <div className="space-y-8">
          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Anbieter / Betreiber</h2>
            <p className="leading-relaxed">
              Klinikum Südstadt Rostock
              <br />
              Südring 81
              <br />
              18059 Rostock
              <br />
              Deutschland
            </p>
            <p className="mt-3 text-sm text-slate-600">
              Telefon: +49 (0)381 4401 -0
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Vertretungsberechtigt</h2>
            <p className="leading-relaxed text-slate-700">
              [PLATZHALTER: Vertretungsberechtigte Person(en), z.&nbsp;B.
              Geschäftsführung / Klinikleitung — Name und Funktion eintragen]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Kontakt</h2>
            <p className="leading-relaxed">
              Klinikum Südstadt Rostock
              <br />
              Südring 81, 18059 Rostock
              <br />
              Telefon: +49 (0)381 4401 -0
            </p>
            <p className="mt-3 text-sm text-slate-600">
              E-Mail: [PLATZHALTER: zentrale Kontaktadresse des Betreibers]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Technischer Ansprechpartner</h2>
            <p className="leading-relaxed">
              Christian Knopke
              <br />
              OWC Open Work Consulting GmbH
              <br />
              Göthestraße 28
              <br />
              18209 Bad Doberan
              <br />
              E-Mail: christian.knopke@opnwork.de
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Register &amp; Steuer</h2>
            <p className="leading-relaxed text-slate-700">
              Handelsregister: [PLATZHALTER: Amtsgericht, HRB-Nummer]
              <br />
              Umsatzsteuer-Identifikationsnummer: [PLATZHALTER: USt-IdNr.]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Haftung für Inhalte</h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Als Diensteanbieter sind wir für eigene Inhalte auf diesen Seiten
              nach den allgemeinen Gesetzen verantwortlich. Eine Haftung für
              fremde Inhalte übernehmen wir erst ab dem Zeitpunkt, zu dem uns
              eine konkrete Rechtsverletzung bekannt ist.
            </p>
          </section>

          <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm">
            <Link to="/datenschutz" className="font-medium text-indigo-600 hover:underline">
              Zur Datenschutzerklärung →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
