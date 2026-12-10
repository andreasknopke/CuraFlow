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
import { usePushNotifications, type PushStatus, type PushUnavailableReason } from '@/hooks/usePushNotifications';
import type { PushCategory, PushPreferences, PushTestResult } from '@/types';

type PushCategoryGroup = 'own' | 'planning';

const CATEGORIES: {
  key: PushCategory;
  group: PushCategoryGroup;
  title: string;
  description: string;
}[] = [
  {
    key: 'shift_changes',
    group: 'own',
    title: 'Dienstplan-Änderungen',
    description: 'Wenn sich Ihre eigenen Dienste im Plan ändern.',
  },
  {
    key: 'wish_decisions',
    group: 'own',
    title: 'Wunsch-Entscheidungen',
    description: 'Wenn ein Dienstwunsch von Ihnen angenommen oder abgelehnt wird.',
  },
  {
    key: 'absence_decisions',
    group: 'own',
    title: 'Abwesenheits-Entscheidungen',
    description: 'Wenn ein Urlaubs-/Frei-Antrag von Ihnen genehmigt oder abgelehnt wird.',
  },
  {
    key: 'wish_reminder',
    group: 'own',
    title: 'Wunsch-Erinnerung',
    description: 'Wenn die Frist zum Eintragen der Dienstwünsche abläuft.',
  },
  {
    key: 'wish_approvals',
    group: 'planning',
    title: 'Neue Dienstwünsche',
    description: 'Wenn ein Dienstwunsch zur Freigabe eingeht (nur Planung).',
  },
  {
    key: 'absence_approvals',
    group: 'planning',
    title: 'Neue Abwesenheitsanträge',
    description: 'Wenn ein Urlaubs-/Frei-Antrag zur Freigabe eingeht (nur Planung).',
  },
];

const GROUP_LABELS: Record<PushCategoryGroup, string> = {
  own: 'Für mich',
  planning: 'Für die Planung',
};

const DEFAULT_PREFERENCES: PushPreferences = {
  shift_changes: true,
  wish_decisions: true,
  absence_decisions: true,
  wish_reminder: true,
  wish_approvals: true,
  absence_approvals: true,
};

const STATUS_HINTS: Partial<Record<PushStatus, string>> = {
  denied: 'Benachrichtigungen sind in den Browser-Einstellungen blockiert.',
  unsupported: 'Ihr Browser unterstützt keine Push-Benachrichtigungen.',
};

/** Why push is unavailable, named explicitly — there is no per-user kill switch. */
const UNAVAILABLE_HINTS: Record<PushUnavailableReason, string> = {
  server: 'Push ist auf dem Server nicht eingerichtet. Bitte wenden Sie sich an die IT.',
  account: 'Diesem Konto ist kein Mitarbeiterprofil zugeordnet und es hat keine Freigabe-Berechtigung.',
  device: 'Push-Status konnte nicht geladen werden. Bitte die Seite neu laden.',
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
  const { status, unavailableReason, isBusy, enable, disable, sendTest } = usePushNotifications();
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

  // Approval messages only ever reach planners/admins, so the group is hidden
  // for regular accounts to avoid offering a switch that can never fire.
  const visibleCategories = CATEGORIES.filter(
    (category) => category.group === 'own' || user?.role === 'admin',
  );
  const groups: PushCategoryGroup[] = [...new Set(visibleCategories.map((c) => c.group))];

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
                {status === 'unavailable' && unavailableReason
                  ? UNAVAILABLE_HINTS[unavailableReason]
                  : STATUS_HINTS[status] ?? 'Aktiviert Benachrichtigungen in diesem Browser.'}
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

        <div className="space-y-3">
          <p className="text-sm font-medium text-slate-700">Welche Mitteilungen</p>
          {groups.map((group) => (
            <div key={group} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {GROUP_LABELS[group]}
              </p>
              {visibleCategories.filter((category) => category.group === group).map((category) => (
                <div key={category.key} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium text-slate-700">{category.title}</p>
                    <p className="text-xs text-slate-500">{category.description}</p>
                  </div>
                  <Switch
                    checked={preferences[category.key]}
                    disabled={isSaving}
                    onCheckedChange={(checked) => { void handleCategoryChange(category.key, checked); }}
                    aria-label={category.title}
                    data-testid={`push-settings-${category.key}`}
                  />
                </div>
              ))}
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
