import { useState } from 'react';
import { useMasterAuth } from '@/master/MasterAuthProvider';
import TwoFactorLoginStep from '@/components/auth/TwoFactorLoginStep';
import { api } from '@/api/client';
import { Shield, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

interface PendingTwoFactor {
  twoFactorToken: string;
  methods: ('totp' | 'email')[];
}

export default function MasterLogin() {
  const { login, completeTwoFactorLogin } = useMasterAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [pendingTwoFactor, setPendingTwoFactor] = useState<PendingTwoFactor | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      console.debug('[MasterLogin] Starting login for', email);
      const result = await login(email, password);
      // Second factor required: show the 2FA step instead of redirecting.
      if ('requiresTwoFactor' in result && result.requiresTwoFactor) {
        setPendingTwoFactor({ twoFactorToken: result.twoFactorToken, methods: result.methods });
        return;
      }
      console.debug('[MasterLogin] Login successful, redirecting to /master/');
      console.debug('[MasterLogin] JWT token present:', !!localStorage.getItem('radioplan_jwt_token'));
      window.location.href = '/master/';
    } catch (err: unknown) {
      const error = err as Error;
      console.debug('[MasterLogin] Login failed:', error.message);
      setError(error.message || 'Login fehlgeschlagen');
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorSubmit = async (code: string, method: 'totp' | 'email', rememberDevice: boolean) => {
    if (!pendingTwoFactor) return;
    await completeTwoFactorLogin(pendingTwoFactor.twoFactorToken, code, method, rememberDevice);
    window.location.href = '/master/';
  };

  const handleSendEmailCode = async () => {
    if (!pendingTwoFactor) return;
    await api.sendTwoFactorEmailCode(pendingTwoFactor.twoFactorToken);
  };

  const handleCancelTwoFactor = () => {
    setPendingTwoFactor(null);
    setPassword('');
    setError('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-2xl border-0">
        <CardHeader className="text-center pb-2">
          <div className="mx-auto mb-4 w-16 h-16 rounded-2xl bg-indigo-100 flex items-center justify-center">
            <Shield className="w-8 h-8 text-indigo-600" />
          </div>
          <CardTitle className="text-2xl">CuraFlow Master</CardTitle>
          <CardDescription>
            Zentrale Personalverwaltung – Nur für autorisierte Administratoren
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingTwoFactor ? (
            <TwoFactorLoginStep
              methods={pendingTwoFactor.methods}
              onSubmit={handleTwoFactorSubmit}
              onSendEmailCode={handleSendEmailCode}
              onCancel={handleCancelTwoFactor}
            />
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email">E-Mail</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); }}
                placeholder="admin@beispiel.de"
                required
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Passwort</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); }}
                placeholder="••••••••"
                required
              />
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Anmeldung…' : 'Anmelden'}
            </Button>
          </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
