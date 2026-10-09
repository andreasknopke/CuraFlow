/**
 * CuraFlow — Push notification settings dialog
 *
 * Lets the user switch push on for the current device and choose which kinds
 * of messages they want to receive. The category choice is stored per account
 * (`app_users.push_preferences`) and applied server-side before delivery.
 *
 * @module components/push/PushNotificationSettingsDialog
 */

import * as React from 'react';
import { BellRing } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { usePushNotifications, type PushStatus } from '@/hooks/usePushNotifications';
import type { PushCategory, PushPreferences, PushTestResult } from '@/types';

const CATEGORIES: { key: PushCategory; title: string; description: string }[] = [
  {
    key: 'shift_changes',
    title: 'Dienstplan-Änderungen',
    description: 'Wenn sich Ihre eigenen Dienste im Plan ändern.',
  },
  {
    key: 'wish_decisions',
    title: 'Wunsch-Entscheidungen',
    description: 'Wenn ein Dienstwunsch von Ihnen angenommen oder abgelehnt wird.',
  },
];

const DEFAULT_PREFERENCES: PushPreferences = { shift_changes: true, wish_decisions: true };

const STATUS_HINTS: Partial<Record<PushStatus, string>> = {
  denied: 'Benachrichtigungen sind in den Browser-Einstellungen blockiert.',
  unavailable: 'Push-Benachrichtigungen sind für dieses Konto nicht verfügbar.',
  unsupported: 'Ihr Browser unterstützt keine Push-Benachrichtigungen.',
};

function describeDelivery(result: PushTestResult): string {
  const parts = [`${result.delivered} von ${result.subscriptions} Abonnement(s) zugestellt`];
  if (result.removed > 0) parts.push(`${result.removed} abgemeldete(s) Gerät entfernt`);
  if (result.failed > 0) parts.push(`${result.failed} fehlgeschlagen`);
  return parts.join(' · ');
}

function PushNotificationSettingsContent() {
  const { user, updateMe } = useAuth();
  const { toast } = useToast();
  const { status, isBusy, enable, disable, sendTest } = usePushNotifications();
  const [isSaving, setIsSaving] = React.useState(false);
  const [isTesting, setIsTesting] = React.useState(false);

  const preferences = React.useMemo<PushPreferences>(
    () => ({ ...DEFAULT_PREFERENCES, ...(user?.push_preferences ?? {}) }),
    [user?.push_preferences],
  );

  const handleMasterChange = async (checked: boolean) => {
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

  const handleCategoryChange = async (category: PushCategory, checked: boolean) => {
    setIsSaving(true);
    try {
      await updateMe({ push_preferences: { ...preferences, [category]: checked } });
    } catch (error) {
      toast({
        title: 'Fehler',
        description: `Einstellung konnte nicht gespeichert werden: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`,
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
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

  const masterDisabled = isBusy || status === 'denied' || status === 'unavailable' || status === 'unsupported';

  return (
    <>
      <DialogHeader>
        <DialogTitle>Benachrichtigungen</DialogTitle>
        <DialogDescription>
          Legen Sie fest, welche Mitteilungen als Push auf Ihren Geräten ankommen.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <BellRing className={`h-4 w-4 ${status === 'on' ? 'text-indigo-600' : 'text-slate-400'}`} />
            <div>
              <p className="text-sm font-medium text-slate-700">Push auf diesem Gerät</p>
              <p className="text-xs text-slate-500">
                {STATUS_HINTS[status] ?? 'Aktiviert Benachrichtigungen in diesem Browser.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {status === 'on' && (
              <Button
                size="sm"
                variant="outline"
                disabled={isTesting}
                onClick={() => { void handleTest(); }}
                data-testid="push-settings-test"
              >
                {isTesting ? 'Sendet…' : 'Testen'}
              </Button>
            )}
            <Switch
              checked={status === 'on'}
              disabled={masterDisabled}
              onCheckedChange={(checked) => { void handleMasterChange(checked); }}
              aria-label="Push-Benachrichtigungen auf diesem Gerät"
              data-testid="push-settings-master"
            />
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Welche Mitteilungen</p>
          {CATEGORIES.map(({ key, title, description }) => (
            <div key={key} className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium text-slate-700">{title}</p>
                <p className="text-xs text-slate-500">{description}</p>
              </div>
              <Switch
                checked={preferences[key]}
                disabled={isSaving}
                onCheckedChange={(checked) => { void handleCategoryChange(key, checked); }}
                aria-label={title}
                data-testid={`push-settings-${key}`}
              />
            </div>
          ))}
        </div>

        <p className="text-xs text-slate-500">
          Die Auswahl gilt für alle Geräte Ihres Kontos.
        </p>
      </div>
    </>
  );
}

export default function PushNotificationSettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="push-settings-dialog">
        {/* Mount the content (and its push status request) only while open. */}
        {open && <PushNotificationSettingsContent />}
      </DialogContent>
    </Dialog>
  );
}
