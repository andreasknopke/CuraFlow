import { BellRing } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { usePushNotifications, type PushStatus } from '@/hooks/usePushNotifications';

const HINTS: Partial<Record<PushStatus, string>> = {
  denied: 'Benachrichtigungen sind in den Browser-Einstellungen blockiert.',
  unavailable: 'Push-Benachrichtigungen sind für dieses Konto nicht verfügbar.',
};

export default function PushNotificationToggle() {
  const { status, isBusy, enable, disable } = usePushNotifications();
  const { toast } = useToast();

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

  const isDisabled = isBusy || status === 'denied' || status === 'unavailable';

  return (
    <div
      className="flex items-center justify-between gap-3 bg-white p-2 rounded-lg border shadow-sm"
      title={HINTS[status] ?? 'Push-Benachrichtigung bei Änderungen im Dashboard auf diesem Gerät'}
      data-testid="push-notification-toggle"
    >
      <div className="flex items-center gap-2">
        <BellRing className={`w-4 h-4 ${status === 'on' ? 'text-indigo-600' : 'text-slate-400'}`} />
        <span className="text-sm font-medium text-slate-700">Push-Alerts</span>
      </div>
      <Switch
        checked={status === 'on'}
        disabled={isDisabled}
        onCheckedChange={(checked) => { void handleChange(checked); }}
        aria-label="Push-Benachrichtigungen"
      />
    </div>
  );
}
