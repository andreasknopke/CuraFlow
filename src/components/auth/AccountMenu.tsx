import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { User, LogOut, Lock, Mail, ShieldCheck, Monitor, Timer, FileText, AlertTriangle } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/components/ui/use-toast";
import { api } from "@/api/client";
import { getBuildInfo } from '@/lib/buildInfo';
import { validatePasswordPolicy } from '@/utils/passwordPolicy';
import TwoFactorSetupDialog from '@/components/auth/TwoFactorSetupDialog';
import TrustedDevicesDialog from '@/components/auth/TrustedDevicesDialog';

type AutoLogoutChoice = '15' | '30' | '60' | 'off';

const AUTO_LOGOUT_OPTIONS: { value: AutoLogoutChoice; label: string }[] = [
  { value: '15', label: '15 Minuten' },
  { value: '30', label: '30 Minuten' },
  { value: '60', label: '1 Stunde' },
  { value: 'off', label: 'Heute nicht' },
];

/** Format a Date as the MySQL DATETIME string the backend stores verbatim. */
function toMysqlDateTime(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export default function AccountMenu() {
  const { user, logout, updateMe } = useAuth();
  const { toast } = useToast();
  const { commitSha, commitShortSha } = getBuildInfo();

  // Super-admins must always present the second factor, so for one who has not
  // enrolled yet the requirement cannot be satisfied. Point that out where it
  // can be fixed — the server refuses to disable 2FA for these accounts, but an
  // unenrolled one has to be told rather than locked out.
  const needsTwoFactorEnrolment = user?.is_super_admin === true && user?.two_factor_enabled !== true;

  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [isTwoFactorDialogOpen, setIsTwoFactorDialogOpen] = useState(false);
  const [isTrustedDevicesDialogOpen, setIsTrustedDevicesDialogOpen] = useState(false);
  const [isAutoLogoutDialogOpen, setIsAutoLogoutDialogOpen] = useState(false);
  const [isDataIssueDialogOpen, setIsDataIssueDialogOpen] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isChangingEmail, setIsChangingEmail] = useState(false);
  const [isSavingAutoLogout, setIsSavingAutoLogout] = useState(false);
  const [autoLogoutChoice, setAutoLogoutChoice] = useState<AutoLogoutChoice>('15');

  // Data-issue form state
  const [dataIssueForm, setDataIssueForm] = useState({ description: '', correction: '' });
  const [isSendingDataIssue, setIsSendingDataIssue] = useState(false);

  // Password form state
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  // Email form state
  const [emailForm, setEmailForm] = useState({
    newEmail: '',
    password: ''
  });

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast({
        title: "Fehler",
        description: "Die neuen Passwörter stimmen nicht überein",
        variant: "destructive"
      });
      return;
    }

    const policyResult = validatePasswordPolicy(passwordForm.newPassword);
    if (!policyResult.valid) {
      toast({
        title: "Fehler",
        description: policyResult.errors[0].message,
        variant: "destructive"
      });
      return;
    }

    setIsChangingPassword(true);
    try {
      await api.changePassword(passwordForm.currentPassword, passwordForm.newPassword);
      
      toast({
        title: "Erfolg",
        description: "Passwort wurde erfolgreich geändert"
      });
      
      setIsPasswordDialogOpen(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error) {
      toast({
        title: "Fehler",
        description: (error as Error).message || "Passwort konnte nicht geändert werden",
        variant: "destructive"
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!emailForm.newEmail || !emailForm.newEmail.includes('@')) {
      toast({
        title: "Fehler",
        description: "Bitte geben Sie eine gültige E-Mail-Adresse ein",
        variant: "destructive"
      });
      return;
    }

    setIsChangingEmail(true);
    try {
      await api.changeEmail(emailForm.newEmail, emailForm.password);
      
      toast({
        title: "Erfolg",
        description: "E-Mail-Adresse wurde erfolgreich geändert. Bitte melden Sie sich erneut an."
      });
      
      setIsEmailDialogOpen(false);
      setEmailForm({ newEmail: '', password: '' });
      
      // Logout after email change
      setTimeout(() => {
        logout();
      }, 2000);
    } catch (error) {
      toast({
        title: "Fehler",
        description: (error as Error).message || "E-Mail-Adresse konnte nicht geändert werden",
        variant: "destructive"
      });
    } finally {
      setIsChangingEmail(false);
    }
  };

  const openAutoLogoutDialog = () => {
    const disabledUntil = user?.auto_logout_disabled_until;
    if (typeof disabledUntil === 'string' && disabledUntil !== '' && new Date(disabledUntil).getTime() > Date.now()) {
      setAutoLogoutChoice('off');
    } else if (user?.auto_logout_minutes === 30) {
      setAutoLogoutChoice('30');
    } else if (user?.auto_logout_minutes === 60) {
      setAutoLogoutChoice('60');
    } else {
      setAutoLogoutChoice('15');
    }
    setIsAutoLogoutDialogOpen(true);
  };

  const handleAutoLogoutSave = async () => {
    setIsSavingAutoLogout(true);
    try {
      if (autoLogoutChoice === 'off') {
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 0);
        await updateMe({ auto_logout_minutes: null, auto_logout_disabled_until: toMysqlDateTime(endOfToday) });
      } else {
        await updateMe({ auto_logout_minutes: Number(autoLogoutChoice), auto_logout_disabled_until: null });
      }
      toast({
        title: "Erfolg",
        description: "Automatisches Abmelden wurde aktualisiert"
      });
      setIsAutoLogoutDialogOpen(false);
    } catch (error) {
      toast({
        title: "Fehler",
        description: (error as Error).message || "Einstellung konnte nicht gespeichert werden",
        variant: "destructive"
      });
    } finally {
      setIsSavingAutoLogout(false);
    }
  };

  const handleDataIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!dataIssueForm.description.trim()) {
      toast({
        title: "Fehler",
        description: "Bitte beschreiben Sie, welche Daten fehlerhaft sind",
        variant: "destructive"
      });
      return;
    }

    setIsSendingDataIssue(true);
    try {
      await api.reportDataIssue(dataIssueForm.description.trim(), dataIssueForm.correction.trim() || undefined);

      toast({
        title: "Erfolg",
        description: "Ihre Meldung wurde an die Administratoren weitergeleitet"
      });

      setIsDataIssueDialogOpen(false);
      setDataIssueForm({ description: '', correction: '' });
    } catch (error) {
      toast({
        title: "Fehler",
        description: (error as Error).message || "Meldung konnte nicht gesendet werden",
        variant: "destructive"
      });
    } finally {
      setIsSendingDataIssue(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button 
            data-testid="account-menu-trigger"
            variant="ghost" 
            size="sm"
            className="flex items-center gap-2 hover:bg-slate-100"
          >
            <User className="h-4 w-4" />
            <span className="hidden sm:inline">{(user?.full_name || user?.email) as React.ReactNode}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>
            <div className="flex flex-col">
              <span className="font-medium">{(user?.full_name || 'Mein Account') as React.ReactNode}</span>
              <span className="text-xs text-slate-500 font-normal">{user?.email}</span>
              {commitShortSha && (
                <span
                  className="mt-1 font-mono text-[11px] text-slate-400 font-normal"
                  title={commitSha || commitShortSha}
                >
                  Build {commitShortSha}
                </span>
              )}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => { setIsEmailDialogOpen(true); }}>
            <Mail className="mr-2 h-4 w-4" />
            E-Mail ändern
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { setIsPasswordDialogOpen(true); }}>
            <Lock className="mr-2 h-4 w-4" />
            Passwort ändern
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-two-factor" onClick={() => { setIsTwoFactorDialogOpen(true); }}>
            <ShieldCheck className="mr-2 h-4 w-4" />
            Zwei-Faktor einrichten
            {needsTwoFactorEnrolment && (
              <span
                data-testid="account-menu-two-factor-required"
                className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800"
              >
                erforderlich
              </span>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-trusted-devices" onClick={() => { setIsTrustedDevicesDialogOpen(true); }}>
            <Monitor className="mr-2 h-4 w-4" />
            Vertraute Geräte
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-auto-logout" onClick={openAutoLogoutDialog}>
            <Timer className="mr-2 h-4 w-4" />
            Automatisches Abmelden konfigurieren
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-report-data" onClick={() => { setIsDataIssueDialogOpen(true); }}>
            <AlertTriangle className="mr-2 h-4 w-4" />
            Falsche Daten melden
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/nutzungsrichtlinie" className="flex items-center gap-2">
              <FileText className="mr-2 h-4 w-4" />
              IT- und Datenschutz-Nutzungsrichtlinie
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="account-menu-logout"
            onClick={logout}
            className="text-red-600 focus:text-red-600"
          >
            <LogOut className="mr-2 h-4 w-4" />
            Abmelden
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Password Change Dialog */}
      <Dialog open={isPasswordDialogOpen} onOpenChange={setIsPasswordDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Passwort ändern</DialogTitle>
            <DialogDescription>
              Das neue Passwort muss mindestens 12 Zeichen lang sein und Groß-/Kleinbuchstaben, eine Zahl sowie ein Sonderzeichen enthalten.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <Label htmlFor="currentPassword">Aktuelles Passwort</Label>
              <Input
                id="currentPassword"
                type="password"
                value={passwordForm.currentPassword}
                onChange={(e) => { setPasswordForm({ ...passwordForm, currentPassword: e.target.value }); }}
                required
                disabled={isChangingPassword}
              />
            </div>
            <div>
              <Label htmlFor="newPassword">Neues Passwort</Label>
              <Input
                id="newPassword"
                type="password"
                value={passwordForm.newPassword}
                onChange={(e) => { setPasswordForm({ ...passwordForm, newPassword: e.target.value }); }}
                required
                minLength={12}
                disabled={isChangingPassword}
              />
            </div>
            <div>
              <Label htmlFor="confirmPassword">Neues Passwort bestätigen</Label>
              <Input
                id="confirmPassword"
                type="password"
                value={passwordForm.confirmPassword}
                onChange={(e) => { setPasswordForm({ ...passwordForm, confirmPassword: e.target.value }); }}
                required
                minLength={12}
                disabled={isChangingPassword}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => { setIsPasswordDialogOpen(false); }}
                disabled={isChangingPassword}
              >
                Abbrechen
              </Button>
              <Button type="submit" disabled={isChangingPassword}>
                {isChangingPassword ? 'Wird geändert...' : 'Passwort ändern'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Email Change Dialog */}
      <Dialog open={isEmailDialogOpen} onOpenChange={setIsEmailDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>E-Mail-Adresse ändern</DialogTitle>
            <DialogDescription>
              Ändern Sie Ihre E-Mail-Adresse. Sie werden nach der Änderung automatisch abgemeldet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEmailChange} className="space-y-4">
            <div>
              <Label htmlFor="currentEmail">Aktuelle E-Mail</Label>
              <Input
                id="currentEmail"
                type="email"
                value={user?.email || ''}
                disabled
                className="bg-slate-50"
              />
            </div>
            <div>
              <Label htmlFor="newEmail">Neue E-Mail-Adresse</Label>
              <Input
                id="newEmail"
                type="email"
                value={emailForm.newEmail}
                onChange={(e) => { setEmailForm({ ...emailForm, newEmail: e.target.value }); }}
                required
                disabled={isChangingEmail}
                placeholder="neue@email.de"
              />
            </div>
            <div>
              <Label htmlFor="emailPassword">Passwort bestätigen</Label>
              <Input
                id="emailPassword"
                type="password"
                value={emailForm.password}
                onChange={(e) => { setEmailForm({ ...emailForm, password: e.target.value }); }}
                required
                disabled={isChangingEmail}
                placeholder="Ihr aktuelles Passwort"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => { setIsEmailDialogOpen(false); }}
                disabled={isChangingEmail}
              >
                Abbrechen
              </Button>
              <Button type="submit" disabled={isChangingEmail}>
                {isChangingEmail ? 'Wird geändert...' : 'E-Mail ändern'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Auto-Logout Configuration Dialog */}
      <Dialog open={isAutoLogoutDialogOpen} onOpenChange={setIsAutoLogoutDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Automatisches Abmelden konfigurieren</DialogTitle>
            <DialogDescription>
              Nach welcher Zeit ohne Aktivität sollen Sie automatisch abgemeldet werden?
            </DialogDescription>
          </DialogHeader>
          <RadioGroup
            value={autoLogoutChoice}
            onValueChange={(value) => { setAutoLogoutChoice(value as AutoLogoutChoice); }}
            className="gap-3"
          >
            {AUTO_LOGOUT_OPTIONS.map((option) => (
              <div key={option.value} className="flex items-center space-x-2">
                <RadioGroupItem value={option.value} id={`auto-logout-${option.value}`} disabled={isSavingAutoLogout} />
                <Label htmlFor={`auto-logout-${option.value}`} className="font-normal">
                  {option.label}
                </Label>
              </div>
            ))}
          </RadioGroup>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setIsAutoLogoutDialogOpen(false); }}
              disabled={isSavingAutoLogout}
            >
              Abbrechen
            </Button>
            <Button type="button" onClick={handleAutoLogoutSave} disabled={isSavingAutoLogout}>
              {isSavingAutoLogout ? 'Wird gespeichert...' : 'Speichern'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Report Data Issue Dialog */}
      <Dialog open={isDataIssueDialogOpen} onOpenChange={setIsDataIssueDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Falsche Daten melden</DialogTitle>
            <DialogDescription>
              Beschreiben Sie, welche Ihrer Daten fehlerhaft sind. Die Meldung wird an die Administratoren weitergeleitet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDataIssueSubmit} className="space-y-4">
            <div>
              <Label htmlFor="dataIssueDescription">Welche Daten sind fehlerhaft?</Label>
              <Textarea
                id="dataIssueDescription"
                value={dataIssueForm.description}
                onChange={(e) => { setDataIssueForm({ ...dataIssueForm, description: e.target.value }); }}
                required
                disabled={isSendingDataIssue}
                placeholder="z. B. Meine Adresse / Geburtsdatum / Vertragsart ist nicht korrekt ..."
                rows={4}
              />
            </div>
            <div>
              <Label htmlFor="dataIssueCorrection">Korrekturvorschlag (optional)</Label>
              <Textarea
                id="dataIssueCorrection"
                value={dataIssueForm.correction}
                onChange={(e) => { setDataIssueForm({ ...dataIssueForm, correction: e.target.value }); }}
                disabled={isSendingDataIssue}
                placeholder="Wie lautet der korrekte Wert?"
                rows={3}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => { setIsDataIssueDialogOpen(false); }}
                disabled={isSendingDataIssue}
              >
                Abbrechen
              </Button>
              <Button type="submit" disabled={isSendingDataIssue}>
                {isSendingDataIssue ? 'Wird gesendet...' : 'Meldung senden'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Two-Factor Setup Dialog */}
      <TwoFactorSetupDialog open={isTwoFactorDialogOpen} onOpenChange={setIsTwoFactorDialogOpen} />
      <TrustedDevicesDialog open={isTrustedDevicesDialogOpen} onOpenChange={setIsTrustedDevicesDialogOpen} />
    </>
  );
}
