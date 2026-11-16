import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info, Network, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

/**
 * Response of `GET /api/auth/connection-info` (server/utils/trustedNetwork.ts).
 * Declared here because this panel is the only consumer.
 */
interface ConnectionDiagnosticsPayload {
  clientIp: string;
  trustedProxyChain: string[];
  socketRemoteAddress: string | null;
  forwardedFor: string | null;
  realIp: string | null;
  cfConnectingIp: string | null;
  trustProxy: unknown;
  trustedNetworks: {
    configured: string | null;
    enabled: boolean;
    networkCount: number;
  };
  matchedNetwork: string | null;
  matched: boolean;
  verdict: 'direct' | 'forwarded' | 'forwarding-ignored';
  warnings: string[];
}

const VERDICT_LABEL: Record<ConnectionDiagnosticsPayload['verdict'], string> = {
  direct: 'Direktverbindung – keine Weiterleitung erkannt',
  // Deliberately not "echte Client-IP": with a NAT boundary in front of the
  // proxy the evaluated address identifies the site's egress, not the device.
  forwarded: 'Über Proxy – die weitergereichte Adresse wird verwendet',
  'forwarding-ignored': 'Über Proxy – die weitergereichte Adresse wird NICHT verwendet',
};

function Fact({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`text-sm text-slate-800 break-all ${mono ? 'font-mono' : ''}`}>{value}</dd>
    </div>
  );
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '–';
  if (typeof value === 'function') return 'Funktion';
  return String(value);
}

/**
 * Shows which address the server evaluates for the trusted-network decision,
 * so a broken proxy chain can be spotted from the browser. Deliberately a
 * diagnostic view: it reports the request's own facts and never changes them.
 */
export default function ConnectionDiagnostics() {
  const { data, isFetching, refetch } = useQuery<ConnectionDiagnosticsPayload>({
    queryKey: ['connection-info'],
    queryFn: async () =>
      (await api.request('/api/auth/connection-info')) as ConnectionDiagnosticsPayload,
    staleTime: 0,
    retry: 0,
  });

  return (
    <div className="space-y-6" data-testid="connection-diagnostics-panel">
      <div className="bg-surface p-6 rounded-lg shadow-sm border border-slate-200">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-100 rounded-lg">
              <Network className="w-5 h-5 text-slate-600" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Verbindungsdiagnose</h3>
              <p className="text-sm text-slate-500">
                Welche Adresse der Server für diesen Aufruf auswertet – Netzwerk oder extern
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            data-testid="connection-diagnostics-refresh"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${isFetching ? 'animate-spin' : ''}`} />
            Aktualisieren
          </Button>
        </div>

        {!data ? (
          <p className="text-sm text-slate-400">
            {isFetching ? 'Wird ermittelt…' : 'Keine Daten verfügbar.'}
          </p>
        ) : (
          <div className="space-y-6">
            {/* Verdict */}
            <div
              className={`flex items-start gap-3 rounded-lg border p-4 ${
                data.matched
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-amber-50 border-amber-200'
              }`}
              data-testid="connection-diagnostics-verdict"
            >
              {data.matched ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p
                  className={`font-semibold ${data.matched ? 'text-emerald-800' : 'text-amber-800'}`}
                  data-testid="connection-diagnostics-classification"
                >
                  {data.matched ? 'Als intern erkannt' : 'Als extern eingestuft'}
                </p>
                <p className="text-sm text-slate-600">{VERDICT_LABEL[data.verdict]}</p>
                {data.matchedNetwork && (
                  <p className="text-xs text-slate-500">
                    Treffer auf Netz: <span className="font-mono">{data.matchedNetwork}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Facts */}
            <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
              <Fact label="Ausgewertete Client-IP" value={data.clientIp || '–'} />
              <Fact label="TCP-Peer (Rohverbindung)" value={formatValue(data.socketRemoteAddress)} />
              <Fact
                label="X-Forwarded-For (roh)"
                value={formatValue(data.forwardedFor)}
              />
              <Fact label="X-Real-IP (roh)" value={formatValue(data.realIp)} />
              <Fact
                label="Von Express vertraute Kette"
                value={data.trustedProxyChain.length > 0 ? data.trustedProxyChain.join(' → ') : '–'}
              />
              <Fact label="trust proxy" value={formatValue(data.trustProxy)} />
              <div className="md:col-span-2">
                <dt className="text-xs uppercase tracking-wide text-slate-400">
                  TRUSTED_NETWORKS
                </dt>
                <dd className="text-sm text-slate-800 flex flex-wrap items-center gap-2 mt-1">
                  <span className="font-mono break-all">
                    {data.trustedNetworks.configured ?? 'nicht gesetzt'}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      data.trustedNetworks.enabled
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                    }
                  >
                    {data.trustedNetworks.enabled
                      ? `${data.trustedNetworks.networkCount} Netz(e) aktiv`
                      : 'Erkennung deaktiviert'}
                  </Badge>
                </dd>
              </div>
            </dl>

            {/* Findings */}
            {data.warnings.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-2">
                {data.warnings.map((warning) => (
                  <div key={warning} className="flex items-start gap-2 text-sm text-slate-600">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>{warning}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 flex items-start gap-3">
        <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <div className="text-sm text-slate-600 space-y-1">
          <p>
            <strong>Lesart:</strong> Unterscheiden sich „Ausgewertete Client-IP“ und
            „TCP-Peer“, steht mindestens ein Proxy dazwischen. Entscheidend ist, ob unter
            „Ausgewertete Client-IP“ die Adresse <em>dieses</em> Rechners aus dem Kliniknetz
            steht – nur dann greift <span className="font-mono">TRUSTED_NETWORKS</span>.
          </p>
          <p>
            Der Login-Vorteil gilt im Kliniknetz für alle Rollen <strong>außer
            Super-Administratoren</strong>; für diese ist der zweite Faktor immer
            erforderlich. Außerhalb des Netzes kann ein Benutzer seinem Browser für
            eine begrenzte Zeit vertrauen; das verwaltet er selbst unter „Vertraute
            Geräte“ im Kontomenü.
          </p>
        </div>
      </div>
    </div>
  );
}
