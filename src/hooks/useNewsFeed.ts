/**
 * CuraFlow — News feed data hook
 *
 * Loads the "what changed for me" sources for one staff member and hands the
 * aggregated feed to the dashboard. Reuses the same TanStack Query keys as the
 * dashboard itself, so mounting both does not fetch twice.
 *
 * @module hooks/useNewsFeed
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { db } from '@/api/client';
import {
  buildNewsGroups,
  countUnreadNews,
  type AbsenceRequestLike,
  type NewsGroup,
  type ShiftNotificationLike,
  type WishRequestLike,
} from '@/utils/newsFeed';

export interface UseNewsFeedResult {
  groups: NewsGroup[];
  unreadCount: number;
  isLoading: boolean;
  markShiftRead: (id: string) => void;
  markWishRead: (id: string) => void;
  markAbsenceRead: (id: string) => void;
  markGroupRead: (group: NewsGroup) => void;
  markAllRead: () => void;
  isMarking: boolean;
}

/** Column list asked from the db proxy — keeps the payload minimal. */
const SHIFT_QUERY = { acknowledged: false };
const WISH_UNREAD_STATUSES = ['approved', 'rejected'];

/** The db proxy returns `unknown`; narrow once at this single boundary. */
function asRows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/**
 * @param doctorId - Staff member whose dashboard is being viewed, or null.
 * @param enabled - Set false for admins (they decide, they do not receive).
 */
export function useNewsFeed(doctorId: string | null | undefined, enabled: boolean): UseNewsFeedResult {
  const queryClient = useQueryClient();
  const active = enabled && Boolean(doctorId);

  const shiftsQuery = useQuery({
    queryKey: ['shiftNotifications', doctorId],
    queryFn: async (): Promise<ShiftNotificationLike[]> => {
      if (!doctorId) return [];
      const rows = await db.ShiftNotification.filter({ doctor_id: doctorId, ...SHIFT_QUERY });
      return asRows<ShiftNotificationLike>(rows);
    },
    enabled: active,
    staleTime: 15 * 1000,
  });

  const wishesQuery = useQuery({
    queryKey: ['wishes', doctorId],
    queryFn: async (): Promise<WishRequestLike[]> => {
      if (!doctorId) return [];
      const rows = await db.WishRequest.filter({ doctor_id: doctorId });
      return asRows<WishRequestLike>(rows);
    },
    enabled: active,
    staleTime: 15 * 1000,
  });

  const absencesQuery = useQuery({
    queryKey: ['absence-requests', 'user', doctorId],
    queryFn: async (): Promise<AbsenceRequestLike[]> => {
      if (!doctorId) return [];
      try {
        const res = await api.request('/api/absence-requests');
        return (res as { requests?: AbsenceRequestLike[] } | null)?.requests ?? [];
      } catch {
        return [];
      }
    },
    enabled: active,
    staleTime: 15 * 1000,
  });

  // The wish/absence queries return all rows; the aggregator applies the
  // "decided but unread" rule. Unread shifts are already filtered server-side.
  const unreadWishes = (wishesQuery.data ?? [])
    .filter((wish) => typeof wish.status === 'string' && WISH_UNREAD_STATUSES.includes(wish.status));
  const unreadAbsences = (absencesQuery.data ?? []).filter((request) => !request.user_viewed);

  const sources = {
    shiftNotifications: shiftsQuery.data ?? [],
    wishes: unreadWishes,
    absenceRequests: unreadAbsences,
  };

  const groups = buildNewsGroups(sources);
  const unreadCount = countUnreadNews(sources);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['shiftNotifications', doctorId] });
    void queryClient.invalidateQueries({ queryKey: ['wishes', doctorId] });
    void queryClient.invalidateQueries({ queryKey: ['absence-requests', 'user', doctorId] });
    void queryClient.invalidateQueries({ queryKey: ['dashboardAlert'] });
  };

  const markShift = useMutation({
    mutationFn: (id: string) => db.ShiftNotification.update(id, { acknowledged: true }),
    onSuccess: invalidate,
  });

  const markWish = useMutation({
    mutationFn: (id: string) => db.WishRequest.update(id, { user_viewed: true }),
    onSuccess: invalidate,
  });

  const markAbsence = useMutation({
    mutationFn: (id: string) => api.request(`/api/absence-requests/${id}/viewed`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    }),
    onSuccess: invalidate,
  });

  const runAll = (tasks: Array<() => Promise<unknown>>) => {
    if (tasks.length === 0) return;
    void Promise.allSettled(tasks.map((task) => task())).then(invalidate);
  };

  const markGroupRead = (group: NewsGroup) => {
    if (group.category === 'shift_changes') {
      runAll(group.items.map((item) => () => markShift.mutateAsync(item.id)));
    } else if (group.category === 'wish_decisions') {
      runAll(group.items.map((item) => () => markWish.mutateAsync(item.id)));
    } else {
      runAll(group.items.map((item) => () => markAbsence.mutateAsync(item.id)));
    }
  };

  const markAllRead = () => {
    runAll([
      ...(shiftsQuery.data ?? []).map((item) => () => markShift.mutateAsync(item.id)),
      ...unreadWishes.map((item) => () => markWish.mutateAsync(item.id)),
      ...unreadAbsences.map((item) => () => markAbsence.mutateAsync(item.id)),
    ]);
  };

  return {
    groups,
    unreadCount,
    isLoading: active && (shiftsQuery.isLoading || wishesQuery.isLoading || absencesQuery.isLoading),
    markShiftRead: (id) => { markShift.mutate(id); },
    markWishRead: (id) => { markWish.mutate(id); },
    markAbsenceRead: (id) => { markAbsence.mutate(id); },
    markGroupRead,
    markAllRead,
    isMarking: markShift.isPending || markWish.isPending || markAbsence.isPending,
  };
}
