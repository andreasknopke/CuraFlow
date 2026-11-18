/**
 * CuraFlow — "Neuigkeiten" card
 *
 * Answers "what changed?" on the dashboard instead of the bare red dot. Groups
 * the unread items by category, links each group to the affected page and lets
 * the user acknowledge them.
 *
 * @module components/news/NewsFeed
 */

import { Link } from 'react-router-dom';
import { Bell, CalendarDays, Check, CheckCheck, ClipboardList, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatNewsDate } from '@/utils/newsFeedFormat';
import type { NewsCategory, NewsGroup, NewsItem } from '@/utils/newsFeed';

const CATEGORY_ICON: Record<NewsCategory, typeof Bell> = {
  shift_changes: CalendarDays,
  wish_decisions: ClipboardList,
  absence_decisions: CalendarDays,
};

interface NewsFeedProps {
  groups: NewsGroup[];
  unreadCount: number;
  isLoading: boolean;
  isMarking: boolean;
  onMarkGroupRead: (group: NewsGroup) => void;
  onMarkAllRead: () => void;
  onMarkItemRead: (item: NewsItem) => void;
}

export default function NewsFeed({
  groups,
  unreadCount,
  isLoading,
  isMarking,
  onMarkGroupRead,
  onMarkAllRead,
  onMarkItemRead,
}: NewsFeedProps) {
  if (isLoading) {
    return (
      <Card data-testid="news-feed">
        <CardContent className="flex justify-center p-6">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </CardContent>
      </Card>
    );
  }

  if (groups.length === 0) return null;

  return (
    <Card className="border-indigo-100 shadow-md" data-testid="news-feed">
      <CardHeader className="pb-3 bg-indigo-50/50 rounded-t-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-indigo-900">
            <Bell className="h-5 w-5 text-indigo-600" />
            Neuigkeiten
            <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">
              {unreadCount}
            </span>
          </CardTitle>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900"
            disabled={isMarking}
            onClick={onMarkAllRead}
            data-testid="news-mark-all"
          >
            <CheckCheck className="mr-1 h-3 w-3" />
            Alle als gelesen
          </Button>
        </div>
        <CardDescription>Was sich für Sie geändert hat</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {groups.map((group) => {
          const Icon = CATEGORY_ICON[group.category];
          return (
            <section key={group.category} data-testid={`news-group-${group.category}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Icon className="h-3.5 w-3.5" />
                  {group.label}
                  <span className="rounded bg-slate-100 px-1.5 text-slate-600">{group.items.length}</span>
                </h3>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px] text-slate-500 hover:text-green-700"
                  disabled={isMarking}
                  onClick={() => { onMarkGroupRead(group); }}
                >
                  <Check className="mr-1 h-3 w-3" />
                  Gruppe abhaken
                </Button>
              </div>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded border border-slate-200 bg-surface p-2 shadow-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{item.title}</p>
                      <p className="text-xs text-slate-500">
                        {[formatNewsDate(item.date), item.detail].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-1">
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-indigo-600 hover:bg-indigo-50"
                      >
                        <Link to={group.href}>Ansehen</Link>
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-slate-400 hover:bg-green-50 hover:text-green-600"
                        disabled={isMarking}
                        onClick={() => { onMarkItemRead(item); }}
                        aria-label={`${item.title} als gelesen markieren`}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
