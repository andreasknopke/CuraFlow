import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, FileCheck, Loader2, ShieldCheck } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import CertificateManager from '@/components/staff/CertificateManager';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useDoctorQualifications, useQualifications } from '@/hooks/useQualifications';
import { computeQualificationEvidenceSummary } from '@/lib/qualificationEvidence';
import type { EvidenceSummary } from '@/lib/qualificationEvidence';
import type { DoctorQualification } from '@/types';
import type { Qualification as QualificationModel } from '@/types';

interface CertificateEntry {
  id?: string;
  doctor_id?: string;
  qualification_id?: string;
  [key: string]: unknown;
}

function groupCertificatesByQualification(certificates: CertificateEntry[] = []) {
  return certificates.reduce((acc: Record<string, CertificateEntry[]>, certificate: CertificateEntry) => {
    const key = certificate.qualification_id;
    if (key) {
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(certificate);
    }
    return acc;
  }, {} as Record<string, CertificateEntry[]>);
}

export default function CertificateUploadPage() {
  const location = useLocation();
  const { user, isLoading: authLoading } = useAuth();

  // Finding S3: reminder links carry a short-lived signed `rt` token instead
  // of the raw tenant `db_token`. Resolve it (after auth) to recover the
  // intended tenant + qualification and pre-select them. The backend re-checks
  // that the caller is the reminder's owner; `tenantDbMiddleware` re-checks
  // `allowed_tenants` when the tenant is activated.
  const [resolvedQualificationId, setResolvedQualificationId] = useState<string | null>(null);
  const urlParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const reminderToken = urlParams.get('rt');
  const explicitQualificationId = urlParams.get('qualification_id');

  useEffect(() => {
    let cancelled = false;
    if (!reminderToken || !user) return;
    api
      .resolveCertificateReminderToken(reminderToken)
      .then((result) => {
        if (cancelled) return;
        // Activate the hinted tenant when it differs from the active one and
        // the user is allowed to access it. activateTenant enforces
        // allowed_tenants server-side (S2) and reloads on success.
        const activeTenantId = localStorage.getItem('active_token_id');
        if (result.tenant_id && result.tenant_id !== activeTenantId) {
          api
            .activateTenant(result.tenant_id)
            .then((activationResult) => {
              const token = (activationResult as { token?: string })?.token;
              if (token) {
                localStorage.setItem('active_token_id', result.tenant_id as string);
                // Persist + reload so subsequent certificate reads hit the
                // correct tenant pool. Reload is the established pattern in
                // TenantSelectionDialog for a tenant switch.
                import('@/components/dbTokenStorage').then(({ saveDbToken, enableDbToken }) => {
                  Promise.all([saveDbToken(token), enableDbToken()]).then(() => {
                    window.location.reload();
                  });
                });
              }
            })
            .catch((err) => {
              // Not allowed / tenant unavailable — fall through and show the
              // user's default context rather than blocking the page.
              console.warn('[certificate-upload] tenant activation failed', err);
            });
        }
        if (result.qualification_ids?.length) {
          setResolvedQualificationId(String(result.qualification_ids[0]));
        }
      })
      .catch((err) => {
        console.warn('[certificate-upload] reminder token resolve failed', err);
      });
    return () => {
      cancelled = true;
    };
  }, [reminderToken, user]);

  const selectedQualificationId = resolvedQualificationId || explicitQualificationId;

  const { qualifications, qualificationMap, isLoading: qualificationsLoading } = useQualifications();
  const { doctorQualifications = [], isLoading: doctorQualificationsLoading } = useDoctorQualifications(user?.doctor_id as string | null | undefined);
  const { data: allCertificates = [], isLoading: certificatesLoading } = useQuery<CertificateEntry[]>({
    queryKey: ['certificates-self-service', user?.doctor_id],
    queryFn: () => api.listCertificates({ doctor_id: user?.doctor_id as string | undefined }) as Promise<CertificateEntry[]>,
    enabled: !!user?.doctor_id,
  });

  const groupedCertificates = useMemo(() => groupCertificatesByQualification(allCertificates), [allCertificates]);

  const visibleQualifications = useMemo(() => {
    const mapped = doctorQualifications
      .map((doctorQualification: DoctorQualification) => {
        const qualification: QualificationModel | undefined = qualificationMap[doctorQualification.qualification_id];
        if (!qualification || qualification.requires_certificate !== true) {
          return null;
        }

        const summary: EvidenceSummary = computeQualificationEvidenceSummary({
          qualification: qualification,
          certificates: groupedCertificates[qualification.id] || [],
        });
        const shouldInclude = summary.status !== 'valid' || qualification.id === selectedQualificationId;
        if (!shouldInclude) {
          return null;
        }

        return {
          qualification,
          doctorQualification,
          summary,
        };
      })
      .filter(Boolean) as Array<{ qualification: QualificationModel; doctorQualification: DoctorQualification; summary: EvidenceSummary }>;
    return mapped.sort((left, right) => {
        const leftPinned = left.qualification.id === selectedQualificationId ? 0 : 1;
        const rightPinned = right.qualification.id === selectedQualificationId ? 0 : 1;
        if (leftPinned !== rightPinned) return leftPinned - rightPinned;
        return left.qualification.name.localeCompare(right.qualification.name);
      });
  }, [doctorQualifications, groupedCertificates, qualificationMap, selectedQualificationId]);

  const isLoading = authLoading || qualificationsLoading || doctorQualificationsLoading || certificatesLoading;

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-4xl py-10">
        <div className="flex items-center justify-center gap-2 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Wird geladen...
        </div>
      </div>
    );
  }

  if (!user?.doctor_id) {
    return (
      <div className="container mx-auto max-w-4xl py-10">
        <Card>
          <CardContent className="py-10 text-center text-slate-500">
            Dieser Zugang ist nicht mit einem Mitarbeiterprofil verknuepft. Bitte wenden Sie sich an die Administration.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-4xl py-8 space-y-6" data-testid="certificate-upload-page">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <FileCheck className="h-5 w-5" /> Zertifikatsnachweise hochladen
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-600">
          <p>
            Hier sehen Sie alle Ihnen zugeordneten Qualifikationen, fuer die aktuell ein Nachweis fehlt oder nicht mehr gueltig ist.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
              <AlertTriangle className="mr-1 h-3 w-3" /> Offene oder ungueltige Nachweise
            </Badge>
            <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800">
              <ShieldCheck className="mr-1 h-3 w-3" /> Upload wie im Mitarbeiterdialog
            </Badge>
          </div>
        </CardContent>
      </Card>

      {visibleQualifications.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-slate-500">
            Aktuell gibt es fuer Ihr Profil keine offenen Zertifikatsnachweise.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {visibleQualifications.map(({ qualification, doctorQualification, summary }) => (
            <div key={qualification.id} className="space-y-2">
              <div className="rounded-md border border-slate-200 bg-surface px-4 py-3 shadow-sm">
                <div className="font-medium text-slate-900">{qualification.name}</div>
                <div className="text-xs text-slate-500">{summary.reason}</div>
              </div>
              <CertificateManager
                doctorId={user.doctor_id as string}
                qualificationId={qualification.id}
                qualificationName={qualification.name}
                qualificationDescription={qualification.description ?? ''}
                qualificationRequirementMode={String((qualification as unknown as { certificate_requirement_mode?: string }).certificate_requirement_mode ?? 'single_document')}
                qualificationValidityMonths={qualification.certificate_validity_months}
                qualificationRefreshValidityMonths={(qualification as unknown as { certificate_refresh_validity_months?: number | null }).certificate_refresh_validity_months}
                qualificationBaseLabel={(qualification as unknown as { certificate_base_label?: string }).certificate_base_label}
                qualificationRefreshLabel={(qualification as unknown as { certificate_refresh_label?: string }).certificate_refresh_label}
                doctorQualificationId={doctorQualification.id}
                doctorQualification={doctorQualification}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}