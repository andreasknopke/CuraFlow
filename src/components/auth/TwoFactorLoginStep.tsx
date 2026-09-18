import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from '@/components/ui/input-otp';
import { Loader2, AlertCircle, Mail, ShieldCheck } from 'lucide-react';

interface TwoFactorLoginStepProps {
    methods: ('totp' | 'email')[];
    onSubmit: (code: string, method: 'totp' | 'email', rememberDevice: boolean) => Promise<void>;
    onSendEmailCode: () => Promise<void>;
    onCancel: () => void;
    /** Lifetime of a remembered device in days, for the checkbox label. */
    rememberDays?: number;
}

/**
 * Second-factor step shown after a correct password when 2FA is enabled.
 * Accepts a 6-digit authenticator (TOTP) code, or an emailed code as fallback.
 */
export default function TwoFactorLoginStep({
    methods,
    onSubmit,
    onSendEmailCode,
    onCancel,
    rememberDays = 30,
}: TwoFactorLoginStepProps) {
    const [code, setCode] = useState('');
    const [method, setMethod] = useState<'totp' | 'email'>(methods.includes('totp') ? 'totp' : 'email');
    const [error, setError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isSendingEmail, setIsSendingEmail] = useState(false);
    const [emailSent, setEmailSent] = useState(false);
    // Preselected: the point of this step is to avoid repeating it on a device
    // the user works on. The user can opt out per login.
    const [rememberDevice, setRememberDevice] = useState(true);

    const emailAvailable = methods.includes('email');

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError('');
        if (code.length !== 6) {
            setError('Bitte den 6-stelligen Code eingeben.');
            return;
        }
        setIsSubmitting(true);
        try {
            await onSubmit(code, method, rememberDevice);
        } catch (err) {
            setError((err as Error).message || 'Bestatigung fehlgeschlagen');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSendEmail = async () => {
        setError('');
        setIsSendingEmail(true);
        try {
            await onSendEmailCode();
            setEmailSent(true);
        } catch (err) {
            setError((err as Error).message || 'E-Mail konnte nicht gesendet werden');
        } finally {
            setIsSendingEmail(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4" data-testid="two-factor-step">
            <div className="flex items-center gap-2 text-slate-600">
                <ShieldCheck className="w-5 h-5 text-indigo-600" />
                <span className="text-sm font-medium">Zwei-Faktor-Authentifizierung</span>
            </div>

            {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span className="text-sm">{error}</span>
                </div>
            )}

            {emailAvailable && (
                <div className="flex gap-2 text-sm">
                    <button
                        type="button"
                        onClick={() => { setMethod('totp'); }}
                        className={`flex-1 rounded-lg border px-3 py-2 ${method === 'totp' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-500'}`}
                    >
                        Authenticator-App
                    </button>
                    <button
                        type="button"
                        onClick={() => { setMethod('email'); }}
                        className={`flex-1 rounded-lg border px-3 py-2 ${method === 'email' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-500'}`}
                    >
                        E-Mail-Code
                    </button>
                </div>
            )}

            <div className="space-y-2">
                <label className="text-sm text-slate-600">
                    {method === 'totp'
                        ? 'Code aus Ihrer Authenticator-App'
                        : 'Code aus Ihrer E-Mail'}
                </label>
                <div className="flex justify-center">
                    <InputOTP
                        data-testid="two-factor-code"
                        maxLength={6}
                        value={code}
                        onChange={(value: string) => { setCode(value); }}
                        disabled={isSubmitting}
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

            {method === 'email' && (
                <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={handleSendEmail}
                    disabled={isSendingEmail}
                >
                    {isSendingEmail ? (
                        <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Sende Code...
                        </>
                    ) : (
                        <>
                            <Mail className="w-4 h-4 mr-2" />
                            {emailSent ? 'Code erneut senden' : 'E-Mail-Code senden'}
                        </>
                    )}
                </Button>
            )}
            {emailSent && method === 'email' && (
                <p className="text-xs text-slate-500 text-center">
                    Ein Code wurde an Ihre E-Mail-Adresse gesendet.
                </p>
            )}

            <label className="flex items-start gap-2 text-sm text-slate-600 cursor-pointer select-none">
                <Checkbox
                    data-testid="two-factor-remember-device"
                    checked={rememberDevice}
                    onCheckedChange={(checked) => { setRememberDevice(!!checked); }}
                    disabled={isSubmitting}
                />
                <span>
                    Diesem Gerät {rememberDays} Tage vertrauen
                    <span className="block text-xs text-slate-400">
                        Danach oder beim Löschen der Browserdaten wird der Code erneut abgefragt.
                    </span>
                </span>
            </label>

            <Button
                data-testid="two-factor-submit"
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-700"
                disabled={isSubmitting}
            >
                {isSubmitting ? (
                    <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Pruefe...
                    </>
                ) : (
                    'Anmelden'
                )}
            </Button>

            <button
                type="button"
                onClick={onCancel}
                className="w-full text-sm text-slate-500 hover:text-slate-700"
            >
                Abbrechen
            </button>
        </form>
    );
}
