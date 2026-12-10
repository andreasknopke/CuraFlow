import * as React from 'react';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { usePushNotifications, type PushStatus, type PushUnavailableReason } from '@/hooks/usePushNotifications';
import type { PushTestResult } from '@/types';

const STATUS_HINTS: Partial<Record<PushStatus, string>> = {
  denied: 'Benachrichtigungen sind in den Browser-Einstellungen blockiert.',
};

const UNAVAILABLE_HINTS: Record<PushUnavailableReason, string> = {
  server: 'Push ist auf dem Server nicht eingerichtet (fehlende VAPID-Schlüssel).',
  account: 'Diesem Konto ist kein Mitarbeiterprofil zugeordnet und es hat keine Freigabe-Berechtigung.',
  device: 'Push-Status konnte auf diesem Gerät nicht geladen werden. Seite neu laden.',
};

function describeDelivery(result: PushTestResult): string {
  const parts = [`${result.delivered} von ${result.subscriptions} Abonnement(s) zugestellt`];
  if (result.removed > 0) parts.push(`${result.removed} abgemeldete(s) Gerät entfernt`);
  if (result.failed > 0) parts.push(`${result.failed} fehlgeschlagen`);
  return parts.join(' · ');
}

export default function PushNotificationToggle() {
  const { status, unavailableReason, isBusy, enable, disable, sendTest } = usePushNotifications();
  const { toast } = useToast();
  const [isTesting, setIsTesting] = React.useState(false);

  if (status === 'loading' || status === 'unsupported') return null;

  const handleChange = async (checked: boolean) => {
    try {
      if (checked) await enable();
      else await disable();
    } catch (error) {
      toast({
        title: 'Fehler',
        description: `Push-Benachrichtigungen konnten nicht geändert werden: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`,
        variant: 'destructive',
      });
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    try {
      const result = await sendTest();
      toast({ title: 'Test-Push gesendet', description: describeDelivery(result) });
    } catch (error) {
      toast({
        title: 'Test-Push fehlgeschlagen',
        description: error instanceof Error ? error.message : 'Unbekannter Fehler',
        variant: 'destructive',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const isDisabled = isBusy || status === 'denied' || status === 'unavailable';
  const hint = status === 'unavailable' && unavailableReason
    ? UNAVAILABLE_HINTS[unavailableReason]
    : STATUS_HINTS[status] ?? 'Push-Benachrichtigung bei Änderungen im Dashboard auf diesem Gerät';

  return (
    <div
      className="flex items-center justify-between gap-3 bg-surface p-2 rounded-lg border shadow-sm"
      title={hint}
      data-testid="push-notification-toggle"
    >
      <div className="flex items-center gap-2">
        <BellRing className={`w-4 h-4 ${status === 'on' ? 'text-indigo-600' : 'text-slate-400'}`} />
        <span className="text-sm font-medium text-slate-700">Push-Alerts</span>
      </div>
      <div className="flex items-center gap-2">
        {status === 'on' && (
          <Button
            size="sm"
            variant="outline"
            disabled={isTesting}
            onClick={() => { void handleTest(); }}
            data-testid="push-test-button"
          >
            {isTesting ? 'Sendet…' : 'Testen'}
          </Button>
        )}
        <Switch
          checked={status === 'on'}
          disabled={isDisabled}
          onCheckedChange={(checked) => { void handleChange(checked); }}
          aria-label="Push-Benachrichtigungen"
        />
      </div>
    </div>
  );
}
