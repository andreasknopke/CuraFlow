import { useState } from 'react';
import { api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from '@/components/ui/input-otp';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, ShieldCheck } from 'lucide-react';
import QRCode from 'react-qr-code';

interface TwoFactorSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Enrolment dialog for TOTP two-factor authentication. Generates a secret,
 * shows it for manual entry (and the otpauth:// URI for QR scanning), then
 * confirms with the first code.
 */
export default function TwoFactorSetupDialog({ open, onOpenChange }: TwoFactorSetupDialogProps) {
  const { toast } = useToast();
  const { refreshUser } = useAuth();
  const [secret, setSecret] = useState('');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [started, setStarted] = useState(false);

  const startSetup = async () => {
    setIsLoading(true);
    try {
      const result = await api.setupTwoFactor();
      setSecret(result.secret);
      setOtpauthUri(result.otpauthUri);
      setStarted(true);
    } catch (error) {
      toast({
        title: 'Fehler',
        description: (error as Error).message || 'Setup konnte nicht gestartet werden',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      toast({ title: 'Fehler', description: 'Bitte den 6-stelligen Code eingeben', variant: 'destructive' });
      return;
    }
    setIsConfirming(true);
    try {
      await api.verifyTwoFactorSetup(code);
      toast({
        title: 'Erfolg',
        description: 'Zwei-Faktor-Authentifizierung wurde aktiviert',
      });
      // The user payload carries the effective 2FA state, which the account menu
      // shows as a prompt for super-admins. Refresh so it clears right away.
      await refreshUser?.();
      resetState();
      onOpenChange(false);
    } catch (error) {
      toast({
        title: 'Fehler',
        description: (error as Error).message || 'Bestaetigung fehlgeschlagen',
        variant: 'destructive',
      });
    } finally {
      setIsConfirming(false);
    }
  };

  const resetState = () => {
    setSecret('');
    setOtpauthUri('');
    setCode('');
    setStarted(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) resetState();
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-600" />
            Zwei-Faktor-Authentifizierung
          </DialogTitle>
          <DialogDescription>
            Richten Sie eine Authenticator-App (z.B. Google Authenticator, Authy, 1Password) ein.
          </DialogDescription>
        </DialogHeader>

        {!started ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Nach dem Start erhalten Sie einen Einrichtungsschluessel, den Sie in Ihrer
              Authenticator-App hinterlegen.
            </p>
            <Button onClick={startSetup} disabled={isLoading} className="w-full">
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Starte...
                </>
              ) : (
                'Einrichtung starten'
              )}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div className="space-y-2">
              <Label>1. Schluessel hinterlegen</Label>
              <p className="text-xs text-slate-500">
                Scannen Sie den QR-Code in Ihrer App oder geben Sie den Schluessel manuell ein:
              </p>
              <div className="flex justify-center py-2">
                <div className="rounded-lg border border-slate-200 bg-surface p-3">
                  <QRCode value={otpauthUri} size={180} />
                </div>
              </div>
              <Input
                readOnly
                value={secret}
                onFocus={(e) => { e.target.select(); }}
                className="font-mono text-sm"
                data-testid="two-factor-secret"
              />
              <p className="text-[11px] text-slate-400 break-all">otpauth-URI: {otpauthUri}</p>
            </div>

            <div className="space-y-2">
              <Label>2. Code bestaetigen</Label>
              <div className="flex justify-center">
                <InputOTP
                  data-testid="two-factor-setup-code"
                  maxLength={6}
                  value={code}
                  onChange={(value: string) => { setCode(value); }}
                  disabled={isConfirming}
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                  </InputOTPGroup>
                  <InputOTPSeparator />
                  <InputOTPGroup>
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
            </div>

            <Button type="submit" disabled={isConfirming} className="w-full">
              {isConfirming ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Pruefe...
                </>
              ) : (
                'Aktivieren'
              )}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
