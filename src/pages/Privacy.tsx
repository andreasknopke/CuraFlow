import { Link } from 'react-router-dom';

/**
 * Datenschutzerklärung (Art. 13/14 DSGVO).
 *
 * Öffentlich erreichbar — kein Login erforderlich. CuraFlow verarbeitet
 * Beschäftigtendaten (und teilweise Gesundheitsdaten) im Krankenhausumfeld.
 * Alle noch nicht abschließend geklärten Punkte sind als `[PLATZHALTER: …]`
 * markiert und vor dem Produktivbetrieb mit der zuständigen Stelle
 * (Datenschutzbeauftragte/r, Personalabteilung) abzustimmen.
 */
export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <header className="mb-8">
          <h1 className="text-3xl font-bold">Datenschutzerklärung</h1>
          <p className="mt-2 text-sm text-slate-500">
            Informationen zur Verarbeitung personenbezogener Daten in CuraFlow
          </p>
        </header>

        <div className="space-y-8">
          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">1. Verantwortlicher</h2>
            <p className="leading-relaxed">
              Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO)
              ist:
            </p>
            <p className="mt-2 leading-relaxed">
              Klinikum Südstadt Rostock
              <br />
              Eigenbetrieb der Hanse- und Universitätsstadt Rostock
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

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">2. Datenschutzbeauftragte/r</h2>
            <p className="leading-relaxed">
              E-Mail: datenschutz@kliniksued-rostock.de
            </p>
            <p className="mt-3 text-sm text-slate-600">
              [PLATZHALTER: Name und Kontaktdaten der/des bestellten
              Datenschutzbeauftragten, sofern eine Benennung nach Art. 37 DSGVO
              erfolgt ist]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">
              3. Zweck und Kategorien der verarbeiteten Daten
            </h2>
            <p className="leading-relaxed text-slate-700">
              CuraFlow ist eine Anwendung zur Dienstplanung und
              Personalverwaltung im Krankenhaus. Verarbeitet werden Daten der
              Beschäftigten, insbesondere:
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
              <li>Stammdaten (Name, Kontaktdaten, E-Mail-Adresse)</li>
              <li>Dienstpläne, Schichten, An- und Abwesenheiten</li>
              <li>Qualifikationen und Zertifikate</li>
              <li>Dienstwünsche und Urlaubs-/Abwesenheitsanträge</li>
              <li>
                Protokolldaten (u.&nbsp;a. Anmeldevorgänge, Änderungen an
                Planungsdaten — ohne Klarnamen, pseudonymisiert über interne IDs)
              </li>
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Einige der verarbeiteten Daten (z.&nbsp;B. Abwesenheitsarten wie
              „krank") können Gesundheitsdaten im Sinne von Art. 9 DSGVO
              darstellen.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">4. Rechtsgrundlagen</h2>
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              <li>Art. 6 Abs. 1 lit. b DSGVO (Vertragserfüllung)</li>
              <li>Art. 6 Abs. 1 lit. c DSGVO (rechtliche Verpflichtung)</li>
              <li>
                Art. 88 DSGVO i.&nbsp;V.&nbsp;m. § 26 BDSG
                (Beschäftigtendatenschutz)
              </li>
              <li>
                § 3 Abs. 2 Nr. 1 Arbeitsschutzgesetz (ArbSchG) i.&nbsp;V.&nbsp;m.
                Tarifvertrag (TV-Ärzte/VKA, TVöD-K)
              </li>
              <li>
                Art. 9 Abs. 2 lit. b DSGVO i.&nbsp;V.&nbsp;m. § 22 Abs. 1 Nr. 1
                lit. b BDSG (Gesundheitsdaten)
              </li>
            </ul>
            <p className="mt-3 text-sm text-slate-600">
              [PLATZHALTER: abschließende Festlegung der Rechtsgrundlagen durch
              den/die Datenschutzbeauftragte/n und die Personalabteilung]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">5. Hosting und Empfänger</h2>
            <p className="leading-relaxed text-slate-700">
              Die Daten werden auf Servern im Krankenhaus (lokale Infrastruktur)
              verarbeitet und nicht an Dritte außerhalb des Klinikums übermittelt.
            </p>
            <p className="mt-3 text-sm text-slate-600">
              [PLATZHALTER: vollständige Liste der Auftragsverarbeiter gemäß
              Art. 28 DSGVO — Hosting, E-Mail-Versand, Wartung/Support]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">6. Speicherdauer</h2>
            <p className="leading-relaxed text-slate-700">
              Personenbezogene Daten werden nur so lange gespeichert, wie es für
              die genannten Zwecke erforderlich ist. Für Protokolldaten und
              Planungsdaten gelten die im Lösch- und Aufbewahrungskonzept
              festgelegten Fristen.
            </p>
            <p className="mt-3 text-sm text-slate-600">
              [PLATZHALTER: konkrete Aufbewahrungsfristen je Datenkategorie —
              siehe vorlaeufiges_loeschkonzept.md]
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">7. Ihre Rechte</h2>
            <p className="text-slate-700">Sie haben das Recht auf:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
              <li>Auskunft (Art. 15 DSGVO)</li>
              <li>Berichtigung (Art. 16 DSGVO)</li>
              <li>Löschung (Art. 17 DSGVO)</li>
              <li>Einschränkung der Verarbeitung (Art. 18 DSGVO)</li>
              <li>Datenübertragbarkeit (Art. 20 DSGVO)</li>
              <li>Widerspruch (Art. 21 DSGVO)</li>
            </ul>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Zur Ausübung Ihrer Rechte wenden Sie sich an die in Abschnitt 2
              genannte Kontaktstelle. Zudem besteht ein Beschwerderecht bei der
              zuständigen Aufsichtsbehörde.
            </p>
          </section>

          <section className="rounded-lg border border-slate-200 bg-surface p-6">
            <h2 className="mb-3 text-lg font-semibold">8. Beschwerderecht</h2>
            <p className="leading-relaxed text-slate-700">
              [PLATZHALTER: zuständige Datenschutz-Aufsichtsbehörde für
              Mecklenburg-Vorpommern mit Kontaktdaten]
            </p>
          </section>

          <div className="rounded-lg border border-slate-200 bg-surface p-6 text-sm">
            <Link to="/nutzungsrichtlinie" className="font-medium text-indigo-600 hover:underline">
              Zur IT- und Datenschutz-Nutzungsrichtlinie →
            </Link>
            <span className="mx-2 text-slate-300">|</span>
            <Link to="/impressum" className="font-medium text-indigo-600 hover:underline">
              Zum Impressum →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
