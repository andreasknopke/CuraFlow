import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import {
  User, LogOut, Lock, Mail, ShieldCheck, Monitor, Timer, FileText, AlertTriangle,
  Settings, Info, IdCard, BellRing,
} from 'lucide-react';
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
import {
  suspensionUntilMysqlDateTime,
  resolveAutoLogoutChoice,
  setCachedAutoLogoutChoice,
} from '@/utils/autoLogout';
import { validatePasswordPolicy } from '@/utils/passwordPolicy';
import { getActiveTokenId } from '@/components/dbTokenStorage';
import { resolveDoctorTargetWeeklyHours } from '@/components/schedule/doctorWorkTime';
import { getMonthlyEffectiveFte } from '@/components/schedule/staffingUtils';
import type { StaffingPlanEntry } from '@/types';
import TwoFactorSetupDialog from '@/components/auth/TwoFactorSetupDialog';
import TrustedDevicesDialog from '@/components/auth/TrustedDevicesDialog';
import PushNotificationSettingsDialog from '@/components/push/PushNotificationSettingsDialog';

type AutoLogoutChoice = '15' | '30' | '60' | 'off';

const AUTO_LOGOUT_OPTIONS: { value: AutoLogoutChoice; label: string }[] = [
  { value: '15', label: '15 Minuten' },
  { value: '30', label: '30 Minuten' },
  { value: '60', label: '1 Stunde' },
  { value: 'off', label: 'Heute nicht' },
];

/** Technischer Ansprechpartner (Betreiber/IT). Quelle: docs/datenschutz/VVT.md §1. */
const TECHNICAL_CONTACT = {
  name: 'Christian Knopke',
  company: 'OWC Open Work Consulting GmbH',
  address: 'Göthestraße 28, 18209 Bad Doberan',
};

interface PersonalData {
  account: { email?: string | null; full_name?: string | null; role?: string | null } | null;
  doctor: {
    id?: string | null;
    name?: string | null;
    initials?: string | null;
    email?: string | null;
    phone?: string | null;
    role?: string | null;
    fte?: number | null;
    target_weekly_hours?: number | null;
    central_employee_id?: string | null;
    part_time_model?: string | null;
  } | null;
  employee: Record<string, unknown> | null;
  /**
   * Stellenplan-Einträge des laufenden Jahres. Rohdaten aus dem Mandanten-DB —
   * `value` ist entweder ein Anteil als String ("0.5") oder ein Statuscode
   * (EZ, MS, KO, BV, OU).
   */
  staffing_plan?: StaffingPlanEntry[] | null;
}

/** Human-readable German label for a contract_type enum value. */
const CONTRACT_TYPE_LABELS: Record<string, string> = {
  vollzeit: 'Vollzeit',
  teilzeit: 'Teilzeit',
  minijob: 'Minijob',
  werkstudent: 'Werkstudent',
  praktikant: 'Praktikant',
  honorar: 'Honorar',
};

/** Human-readable label for the Doctor `part_time_model` value. */
const PART_TIME_MODEL_LABELS: Record<string, string> = {
  reduced_daily: 'Täglich reduziert',
  full_days_off: 'Volle Tage mit freien Tagen',
};

/** Format the FTE ("Stellenanteil") as a German decimal, e.g. 1.0 → "1,0". */
function formatFte(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

/**
 * Positive Zahl oder `null` — dieselbe Schwelle, die `parsePositiveNumber` in
 * der Dienstplanung ansetzt, damit "0" oder ein leerer Wert nicht als
 * Vertragsstunden durchgeht.
 */
function toPositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Wochenstunden bei einem Stellenanteil, z. B. (0,5, 40) → "20".
 *
 * `Doctor.target_weekly_hours` ist nur bei zentral verknüpften Mitarbeitern der
 * Vollzeit-Vertragswert; ohne Verknüpfung ist er bereits die absolute
 * Verpflichtung und darf nicht noch einmal gekürzt werden. Deshalb rechnet die
 * Anzeige mit derselben Regel wie die Dienstplanung
 * (`resolveDoctorTargetWeeklyHours`) statt selbst zu multiplizieren.
 *
 * Liefert `null`, wenn keine belastbare Quelle existiert — die Planung würde
 * sonst auf einen Default (38,5 h) zurückfallen, der hier wie ein Vertragswert
 * aussähe.
 */
function resolveWeeklyHours(
  doctor: NonNullable<PersonalData['doctor']>,
  employee: PersonalData['employee'],
  fteOverride: number | null,
): number | null {
  // Anteil 0 (z. B. Elternzeit im Stellenplan) heißt: keine Soll-Stunden. Ohne
  // diese Zeile würde die Planungsregel den Anteil als "nicht gesetzt" lesen
  // und die vollen Stunden anzeigen.
  if (fteOverride === 0) return 0;

  const hoursSource = employee ? {
    target_hours_per_week: toPositiveNumber(employee.target_hours_per_week),
    model_hours_per_week: toPositiveNumber(employee.model_hours_per_week),
  } : null;

  const isCentralLinked = Boolean(doctor.central_employee_id);
  const hasSource = isCentralLinked
    ? (toPositiveNumber(hoursSource?.target_hours_per_week) !== null
      || toPositiveNumber(hoursSource?.model_hours_per_week) !== null
      || toPositiveNumber(doctor.target_weekly_hours) !== null)
    : toPositiveNumber(doctor.target_weekly_hours) !== null;

  if (!hasSource) return null;

  const hours = resolveDoctorTargetWeeklyHours(
    {
      fte: fteOverride ?? toPositiveNumber(doctor.fte) ?? undefined,
      central_employee_id: doctor.central_employee_id ?? null,
      target_weekly_hours: toPositiveNumber(doctor.target_weekly_hours),
    },
    null,
    hoursSource,
  );
  return Math.round(hours * 10) / 10;
}

/**
 * Aktueller Stellenanteil ("1.0 = Vollzeit") aus dem Stellenplan.
 *
 * Team → Stellenplan führt den Anteil pro Monat; `Doctor.fte` ist häufig nur
 * der Ausgangswert. Aufgelöst wird mit derselben Regel wie der Plan selbst
 * (`getMonthlyEffectiveFte`), damit Statuscodes (EZ/MS/KO/BV/OU), ein
 * gesetzter Zeitraum und ein fehlender Monatseintrag identisch behandelt werden.
 */
function resolveStaffingShare(
  doctor: NonNullable<PersonalData['doctor']>,
  entries: NonNullable<PersonalData['staffing_plan']>,
): number | null {
  if (!doctor.id) return null;

  const now = new Date();
  const hasMonthEntry = entries.some((entry) => (
    entry.doctor_id === doctor.id
    && Number(entry.year) === now.getFullYear()
    && Number(entry.month) === now.getMonth() + 1
  ));

  // Weder Stellenplan noch `Doctor.fte`: nichts Belastbares. Ohne diese Zeile
  // würde die Planungsregel auf 1,0 zurückfallen und einen Anteil erfinden.
  if (!hasMonthEntry && toPositiveNumber(doctor.fte) === null) return null;

  const monthly = getMonthlyEffectiveFte(
    { id: doctor.id, fte: doctor.fte ?? undefined },
    now.getFullYear(),
    now.getMonth() + 1,
    entries,
  );
  return Number.isFinite(monthly) ? monthly : null;
}

/** Stundenangabe in deutscher Schreibweise, z. B. 20 → "20", 38.5 → "38,5". */
function formatWeeklyHours(value: number | null): string {
  if (value === null) return '—';
  return value.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

/** Human-readable German label for a user role. */
const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  user: 'Benutzer',
  readonly: 'Leseberechtigt',
};

function formatDate(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—';
  return value.substring(0, 10);
}

/** A single label/value row for the read-only personal-data view. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-1">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-800">{value}</dd>
    </div>
  );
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

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPersonalDataOpen, setIsPersonalDataOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [isTwoFactorDialogOpen, setIsTwoFactorDialogOpen] = useState(false);
  const [isTrustedDevicesDialogOpen, setIsTrustedDevicesDialogOpen] = useState(false);
  const [isPushSettingsOpen, setIsPushSettingsOpen] = useState(false);
  const [isAutoLogoutDialogOpen, setIsAutoLogoutDialogOpen] = useState(false);
  const [isDataIssueDialogOpen, setIsDataIssueDialogOpen] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isChangingEmail, setIsChangingEmail] = useState(false);
  const [isSavingAutoLogout, setIsSavingAutoLogout] = useState(false);
  const [autoLogoutChoice, setAutoLogoutChoice] = useState<AutoLogoutChoice>('15');

  // Personal-data view state
  const [personalData, setPersonalData] = useState<PersonalData | null>(null);
  const [isLoadingPersonalData, setIsLoadingPersonalData] = useState(false);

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

  // Load the personal data once when the "Persönliche Daten" panel opens.
  const openPersonalData = () => {
    setIsPersonalDataOpen(true);
    setIsLoadingPersonalData(true);
    api.getMyPersonalData()
      .then((data) => { setPersonalData(data as PersonalData); })
      .catch((error) => {
        toast({
          title: "Fehler",
          description: (error as Error).message || "Persönliche Daten konnten nicht geladen werden",
          variant: "destructive"
        });
      })
      .finally(() => { setIsLoadingPersonalData(false); });
  };

  // Aktueller Anteil aus dem Stellenplan; ohne Eintrag gilt `Doctor.fte`.
  const staffingShare = personalData?.doctor
    ? resolveStaffingShare(personalData.doctor, personalData.staffing_plan ?? [])
    : null;

  /** Close the hub dialog, then open the target dialog after the modal closes. */
  const openFromSettings = (openFn: () => void) => {
    setIsSettingsOpen(false);
    setTimeout(openFn, 150);
  };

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
    setAutoLogoutChoice(resolveAutoLogoutChoice(user));
    setIsAutoLogoutDialogOpen(true);
  };

  const handleAutoLogoutSave = async () => {
    setIsSavingAutoLogout(true);
    try {
      if (autoLogoutChoice === 'off') {
        await updateMe({ auto_logout_minutes: null, auto_logout_disabled_until: suspensionUntilMysqlDateTime() });
      } else {
        await updateMe({ auto_logout_minutes: Number(autoLogoutChoice), auto_logout_disabled_until: null });
      }
      // Mirror the explicit choice locally: the server-side suspension expires
      // after 24 h, and without this the dialog would reset to 15 minutes.
      setCachedAutoLogoutChoice(user?.id, autoLogoutChoice);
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
      // The report must reach the admins of the tenant the user is working in,
      // so the active tenant goes with it.
      await api.reportDataIssue(
        dataIssueForm.description.trim(),
        dataIssueForm.correction.trim() || undefined,
        getActiveTokenId(),
      );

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
          <DropdownMenuItem data-testid="account-menu-settings" onClick={() => { setIsSettingsOpen(true); }}>
            <Settings className="mr-2 h-4 w-4" />
            Einstellungen
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-personal-data" onClick={openPersonalData}>
            <IdCard className="mr-2 h-4 w-4" />
            Persönliche Daten
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="account-menu-info" onClick={() => { setIsInfoOpen(true); }}>
            <Info className="mr-2 h-4 w-4" />
            Info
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

      {/* Einstellungen hub dialog */}
      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Einstellungen</DialogTitle>
            <DialogDescription>
              Verwalten Sie Ihr Konto und Ihre Sicherheitseinstellungen.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(() => { setIsEmailDialogOpen(true); }); }}
            >
              <Mail className="mr-2 h-4 w-4" />
              E-Mail ändern
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(() => { setIsPasswordDialogOpen(true); }); }}
            >
              <Lock className="mr-2 h-4 w-4" />
              Passwort ändern
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(() => { setIsTwoFactorDialogOpen(true); }); }}
            >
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
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(() => { setIsTrustedDevicesDialogOpen(true); }); }}
            >
              <Monitor className="mr-2 h-4 w-4" />
              Vertraute Geräte
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(() => { setIsPushSettingsOpen(true); }); }}
            >
              <BellRing className="mr-2 h-4 w-4" />
              Benachrichtigungen
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => { openFromSettings(openAutoLogoutDialog); }}
            >
              <Timer className="mr-2 h-4 w-4" />
              Automatisches Abmelden konfigurieren
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Persönliche Daten dialog */}
      <Dialog open={isPersonalDataOpen} onOpenChange={setIsPersonalDataOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Persönliche Daten</DialogTitle>
            <DialogDescription>
              Ihre hinterlegten Daten im Überblick (nur zur Einsicht).
            </DialogDescription>
          </DialogHeader>

          {isLoadingPersonalData ? (
            <p className="text-sm text-slate-500">Daten werden geladen …</p>
          ) : (
            <div className="space-y-4">
              {/* Konto */}
              <section>
                <h3 className="mb-2 text-sm font-semibold text-slate-700">Konto</h3>
                <dl className="space-y-1 text-sm">
                  <Row label="Name" value={(personalData?.account?.full_name as string) || '—'} />
                  <Row label="E-Mail" value={(personalData?.account?.email as string) || '—'} />
                  <Row label="Rolle" value={personalData?.account?.role ? (ROLE_LABELS[personalData.account.role as string] || String(personalData.account.role)) : '—'} />
                </dl>
              </section>

              {/* Verknüpfte Person (Doctor/Teammitglied) */}
              <section>
                <h3 className="mb-2 text-sm font-semibold text-slate-700">Verknüpfte Person</h3>
                {personalData?.doctor ? (
                  <dl className="space-y-1 text-sm">
                    <Row label="Name" value={personalData.doctor.name || '—'} />
                    <Row label="Kürzel" value={personalData.doctor.initials || '—'} />
                    <Row label="Funktion" value={personalData.doctor.role || '—'} />
                    <Row
                      label="Aktueller Stellenanteil (1.0 = Vollzeit)"
                      value={formatFte(staffingShare ?? personalData.doctor.fte)}
                    />
                    {/* Die Zeile nennt bewusst die Bezugsgröße: ohne den zweiten
                        Wert wirkt "40 h" wie die eigene Verpflichtung. */}
                    <Row
                      label="Wochen-h (bei Vollzeit)"
                      value={formatWeeklyHours(resolveWeeklyHours(personalData.doctor, personalData.employee, 1))}
                    />
                    <Row
                      label={`Wochen-h (bei ${formatFte(staffingShare ?? personalData.doctor.fte)})`}
                      value={formatWeeklyHours(resolveWeeklyHours(personalData.doctor, personalData.employee, staffingShare))}
                    />
                    <Row
                      label="Arbeitszeitmodell"
                      value={personalData.doctor.part_time_model
                        ? (PART_TIME_MODEL_LABELS[personalData.doctor.part_time_model] || personalData.doctor.part_time_model)
                        : '—'}
                    />
                  </dl>
                ) : (
                  <p className="text-sm text-slate-500">Kein Teammitglied mit Account verknüpft.</p>
                )}
              </section>

              {/* Stammdaten (Employee) */}
              {personalData?.employee && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold text-slate-700">Stammdaten</h3>
                  <dl className="space-y-1 text-sm">
                    <Row label="Vorname" value={(personalData.employee.first_name as string) || '—'} />
                    <Row label="Nachname" value={(personalData.employee.last_name as string) || '—'} />
                    <Row label="Geburtsname" value={(personalData.employee.former_name as string) || '—'} />
                    <Row label="Geburtsdatum" value={formatDate(personalData.employee.date_of_birth)} />
                    <Row label="E-Mail" value={(personalData.employee.email as string) || '—'} />
                    <Row label="Telefon" value={(personalData.employee.phone as string) || '—'} />
                    <Row label="Adresse" value={(personalData.employee.address as string) || '—'} />
                    <Row label="Vertragsart" value={personalData.employee.contract_type ? (CONTRACT_TYPE_LABELS[String(personalData.employee.contract_type)] || String(personalData.employee.contract_type)) : '—'} />
                    <Row label="Position" value={(personalData.employee.position as string) || '—'} />
                    <Row label="Personalnummer" value={(personalData.employee.payroll_id as string) || '—'} />
                    <Row label="Wochenstunden" value={personalData.employee.target_hours_per_week != null ? String(personalData.employee.target_hours_per_week) : '—'} />
                    <Row label="Urlaubsanspruch (Tage/Jahr)" value={personalData.employee.vacation_days_annual != null ? String(personalData.employee.vacation_days_annual) : '—'} />
                    <Row label="Vertragsbeginn" value={formatDate(personalData.employee.contract_start)} />
                    <Row label="Vertragsende" value={formatDate(personalData.employee.contract_end)} />
                  </dl>
                </section>
              )}

              {!personalData?.employee && (
                <p className="text-sm text-slate-500">
                  Für Ihr Konto sind derzeit keine weiteren Stammdaten hinterlegt.
                </p>
              )}

              <Button
                variant="outline"
                className="w-full justify-start text-amber-700 hover:text-amber-700"
                onClick={() => {
                  setIsPersonalDataOpen(false);
                  setTimeout(() => { setIsDataIssueDialogOpen(true); }, 150);
                }}
              >
                <AlertTriangle className="mr-2 h-4 w-4" />
                Falsche Daten melden
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Info dialog */}
      <Dialog open={isInfoOpen} onOpenChange={setIsInfoOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Info</DialogTitle>
            <DialogDescription>
              Ansprechpartner und Dokumente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Technischer Ansprechpartner</h3>
              <p className="text-sm leading-relaxed text-slate-700">
                {TECHNICAL_CONTACT.name}
                <br />
                {TECHNICAL_CONTACT.company}
                <br />
                {TECHNICAL_CONTACT.address}
              </p>
            </section>
            <div className="flex flex-col gap-2">
              <Button asChild variant="outline" className="justify-start">
                <Link to="/nutzungsrichtlinie">
                  <FileText className="mr-2 h-4 w-4" />
                  IT- und Datenschutz-Nutzungsrichtlinie
                </Link>
              </Button>
              <Button asChild variant="outline" className="justify-start">
                <Link to="/datenschutz">
                  <ShieldCheck className="mr-2 h-4 w-4" />
                  Datenschutzerklärung
                </Link>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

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
      <PushNotificationSettingsDialog open={isPushSettingsOpen} onOpenChange={setIsPushSettingsOpen} />
    </>
  );
}
