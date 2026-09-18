import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Monitor, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '@/api/client';
import type { TrustedDevicesResponse } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';

interface TrustedDevicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function formatDate(value: string | null): string {
  if (!value) return '–';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '–';
  return parsed.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * Lists the browsers that may skip the second factor for this account and lets
 * the user revoke them. Revoking deletes the server-side row, so the device's
 * stored token stops matching immediately.
 */
export default function TrustedDevicesDialog({ open, onOpenChange }: TrustedDevicesDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<TrustedDevicesResponse>({
    queryKey: ['trusted-devices'],
    queryFn: () => api.listTrustedDevices(),
    enabled: open,
    staleTime: 0,
    retry: 0,
  });

  const revokeMutation = useMutation({
    mutationFn: (deviceId: string) => api.revokeTrustedDevice(deviceId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trusted-devices'] });
      toast({ title: 'Gerät entfernt', description: 'Der Code wird dort wieder abgefragt.' });
    },
    onError: (err: Error) => {
      toast({
        title: 'Fehler',
        description: err.message || 'Das Gerät konnte nicht entfernt werden.',
        variant: 'destructive',
      });
    },
  });

  const devices = data?.devices ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="trusted-devices-dialog" className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" />
            Vertraute Geräte
          </DialogTitle>
          <DialogDescription>
            Auf diesen Geräten wird der zweite Faktor {data?.validDays ?? 30} Tage lang nicht
            erneut abgefragt. Entfernen Sie Geräte, die Sie nicht mehr nutzen.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
          </div>
        ) : devices.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400" data-testid="trusted-devices-empty">
            Keine vertrauten Geräte. Der Code wird bei jeder Anmeldung abgefragt.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {devices.map((device) => (
              <li key={device.id} className="py-3 flex items-start gap-3" data-testid="trusted-device-row">
                <Monitor className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-800 break-words">
                    {device.label || 'Unbekanntes Gerät'}
                  </p>
                  <p className="text-xs text-slate-400">
                    Zuletzt genutzt: {formatDate(device.last_used_date || device.created_date)}
                    {' · '}
                    Gültig bis: {formatDate(device.expires_date)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                  onClick={() => revokeMutation.mutate(device.id)}
                  disabled={revokeMutation.isPending}
                  data-testid="trusted-device-revoke"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="sr-only">Gerät entfernen</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
