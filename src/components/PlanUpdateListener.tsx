import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import { getActiveDbToken } from '@/components/dbTokenStorage';
import { getRealtimeClientId } from '@/lib/realtimeClientId';

const ENTITY_QUERY_KEYS: Record<string, string[][]> = {
  ShiftEntry: [['shifts'], ['shifts-history']],
  ScheduleNote: [['scheduleNotes']],
  StaffPlanCellNote: [['staffPlanCellNotes']],
  StaffingPlanEntry: [['staffingPlanEntries']],
  Doctor: [['doctors'], ['staffingPlanEntries'], ['doctorQualifications'], ['allDoctorQualifications']],
  Workplace: [['workplaces'], ['workplaceTimeslots'], ['workplaceQualifications'], ['allWorkplaceQualifications']],
  WorkplaceTimeslot: [['workplaceTimeslots'], ['shifts']],
  TrainingRotation: [['trainingRotations'], ['shifts']],
  ScheduleRule: [['scheduleRules']],
  ColorSetting: [['colorSettings']],
  TeamRole: [['teamRoles'], ['doctors']],
  Qualification: [['qualifications'], ['doctorQualifications'], ['workplaceQualifications'], ['allDoctorQualifications'], ['allWorkplaceQualifications']],
  DoctorQualification: [['doctorQualifications'], ['allDoctorQualifications']],
  WorkplaceQualification: [['workplaceQualifications'], ['allWorkplaceQualifications']],
  WishRequest: [['wishes'], ['dashboardAlert']],
  SystemSetting: [['systemSettings']],
};

function getQueryKeysForEntity(entity: string): string[][] {
  return ENTITY_QUERY_KEYS[entity] || [['shifts'], ['scheduleNotes'], ['staffingPlanEntries']];
}

function buildRealtimeUrl(): string | null {
  const token = api.getToken();
  if (!token) return null;

  const params = new URLSearchParams({ access_token: token });
  const dbToken = getActiveDbToken();
  if (dbToken) {
    params.set('db_token', dbToken);
  }

  const baseUrl = api.baseURL || '';
  return `${baseUrl}/api/auth/events/stream?${params.toString()}`;
}

function describeRealtimeConnection(streamUrl: string | null): { streamPath: string | null; usesAccessToken: boolean; usesDbToken: boolean } {
  if (!streamUrl) {
    return {
      streamPath: null,
      usesAccessToken: false,
      usesDbToken: false,
    };
  }

  try {
    const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsedUrl = new URL(streamUrl, baseOrigin);
    return {
      streamPath: `${parsedUrl.pathname}${parsedUrl.searchParams.has('db_token') ? '?db_token=present' : ''}`,
      usesAccessToken: parsedUrl.searchParams.has('access_token'),
      usesDbToken: parsedUrl.searchParams.has('db_token'),
    };
  } catch {
    return {
      streamPath: '/api/auth/events/stream',
      usesAccessToken: true,
      usesDbToken: streamUrl.includes('db_token='),
    };
  }
}

// CoWork is retired: the server no longer emits `cowork-update` events, so
// the listener intentionally has no handler for them anymore.

// Springerpool-Rotationen: invalidate visible-rotations + demands when a ward
// registers demand. The pool planner sees the new demand in near-realtime.
// `my-assignments` is the employee's personal path: a ward taking him over (or
// handing him back) must reach his Wochenplan without a manual reload.
const ROTATION_QUERY_KEYS = [
  ['rotations', 'visible-rotations'],
  ['rotations', 'demands'],
  ['rotations', 'my-assignments'],
];

export default function PlanUpdateListener({ isAuthenticated: isAuthenticatedProp, user: userProp }: { isAuthenticated?: boolean; user?: Record<string, unknown> | null } = {}) {
  const queryClient = useQueryClient();
  const authState = useAuth();
  const isAuthenticated = isAuthenticatedProp ?? authState.isAuthenticated;
  const user = userProp ?? authState.user;
  const isLoading = authState.isLoading ?? false;
  const authToken = authState.token || api.getToken();
  const activeDbToken = getActiveDbToken();
  const pendingKeysRef = useRef(new Map<string, string[]>());
  const pendingPayloadsRef = useRef<Record<string, unknown>[]>([]);
  const flushTimerRef = useRef<number | null>(null);

  useEffect(() => {
    console.info('[PlanUpdateListener] Mount', {
      isLoading,
      isAuthenticated,
      userEmail: user?.email || null,
      hasAuthToken: !!authToken,
      hasDbToken: !!activeDbToken,
    });

    if (isLoading) {
      console.info('[PlanUpdateListener] Warte auf abgeschlossenen Auth-Check');
      return undefined;
    }

    if (!authToken) {
      console.warn('[PlanUpdateListener] Kein Stream, kein JWT vorhanden', {
        isAuthenticated,
        userEmail: user?.email || null,
        hasDbToken: !!activeDbToken,
      });
      return undefined;
    }

    const streamUrl = buildRealtimeUrl();
    if (!streamUrl) {
      console.warn('[PlanUpdateListener] Kein Stream, URL konnte nicht gebaut werden', {
        hasToken: !!api.getToken(),
        hasDbToken: !!getActiveDbToken(),
      });
      return undefined;
    }

    const eventSource = new EventSource(streamUrl);
    const streamDebug = describeRealtimeConnection(streamUrl);
    console.info('[PlanUpdateListener] Realtime-Verbindung wird aufgebaut', {
      ...streamDebug,
      isAuthenticated,
      userEmail: user?.email || null,
      hasDbToken: !!activeDbToken,
    });

    const flushPendingUpdates = () => {
      flushTimerRef.current = null;

      for (const queryKey of pendingKeysRef.current.values()) {
        queryClient.invalidateQueries({ queryKey });
      }

      const payloads = pendingPayloadsRef.current;
      console.info('[PlanUpdateListener] Invalidiere Queries nach Push-Event', {
        count: payloads.length,
        entities: payloads.map((payload) => String((payload).entity)),
      });

      const foreignChange = payloads.find((payload) => {
        const actor = payload.actor as Record<string, unknown> | undefined;
        return actor?.email && actor.email !== user?.email;
      });
      if (foreignChange) {
        const actorLabel = String((foreignChange.actor as Record<string, unknown>).email);
        toast.info(`Plan aktualisiert durch ${actorLabel}`, {
          id: 'plan-update-notification',
          duration: 4000,
        });
      }

      pendingKeysRef.current.clear();
      pendingPayloadsRef.current = [];
    };

    const scheduleFlush = () => {
      if (flushTimerRef.current) return;
      flushTimerRef.current = window.setTimeout(flushPendingUpdates, 300);
    };

    const ownClientId = getRealtimeClientId();

    const handlePlanUpdate = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data);
        const queryKeys = getQueryKeysForEntity((payload).entity);
        // A write from this tab already patched the cached shift list; letting
        // the echo invalidate it would reload up to 5,000 rows for one cell.
        const isOwnEcho = Boolean(payload.originClientId) && payload.originClientId === ownClientId;

        console.info('[PlanUpdateListener] Push-Event empfangen', payload);

        for (const queryKey of queryKeys) {
          if (isOwnEcho && queryKey.length === 1 && queryKey[0] === 'shifts') continue;
          pendingKeysRef.current.set(JSON.stringify(queryKey), queryKey);
        }

        pendingPayloadsRef.current.push(payload);
        scheduleFlush();
      } catch (error) {
        console.warn('[PlanUpdateListener] Konnte Realtime-Event nicht verarbeiten:', error);
      }
    };

    const handleRotationDemand = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data);

        console.info('[PlanUpdateListener] Rotation-Bedarf empfangen', payload);
        for (const queryKey of ROTATION_QUERY_KEYS) {
          queryClient.invalidateQueries({ queryKey });
        }
        const isReturnRequest = payload?.kind === 'return-request';
        const isJokerOffer = payload?.kind === 'joker-offer';
        const toastLabel = isReturnRequest
          ? 'Springer-Rückgabe angefordert'
          : isJokerOffer
            ? 'Joker-Übergabe angeboten'
            : 'Neuer Springer-Bedarf angemeldet';
        toast.info(toastLabel, {
          description: payload?.demand?.workplace_name
            ? `${payload.demand.workplace_name} · ${payload.demand.date}`
            : undefined,
        });
      } catch (error) {
        console.warn('[PlanUpdateListener] Konnte Rotation-Event nicht verarbeiten:', error);
      }
    };

    eventSource.addEventListener('plan-update', handlePlanUpdate);
    eventSource.addEventListener('rotation-demand', handleRotationDemand);
    eventSource.addEventListener('connected', () => {
      console.info('[PlanUpdateListener] Realtime-Verbindung aktiv');
    });
    eventSource.onerror = () => {
      console.warn('[PlanUpdateListener] Realtime-Fehler', { readyState: eventSource.readyState });
    };

    return () => {
      console.info('[PlanUpdateListener] Realtime-Verbindung wird beendet');
      eventSource.removeEventListener('plan-update', handlePlanUpdate);
      eventSource.removeEventListener('rotation-demand', handleRotationDemand);
      eventSource.close();
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      pendingKeysRef.current.clear();
      pendingPayloadsRef.current = [];
    };
  }, [activeDbToken, authToken, isAuthenticated, isLoading, queryClient, user?.email]);

  return null;
}