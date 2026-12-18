/**
 * The "Nächste Dienste" rows on the personal dashboard.
 *
 * Two kinds of rows share one list: the employee's own Dienst of the active
 * tenant and his Springerpool stints (master DB). A pool stint must be
 * recognisable at a glance and always carry its window, because it is the only
 * place the employee sees where he was moved to and when.
 *
 * @module components/dashboard/DashboardServiceTable
 */

import { format } from 'date-fns';
import { de } from 'date-fns/locale';

import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { getRotationTimeDisplay } from '@/components/schedule/rotationTimeDisplay';
import type { DashboardServiceRow } from '@/utils/dashboardServiceRows';

const formatDate = (isoDate: string): string => {
  try {
    return format(new Date(isoDate), 'dd.MM. yy', { locale: de });
  } catch {
    return isoDate;
  }
};

const formatWeekday = (isoDate: string): string => {
  try {
    return format(new Date(isoDate), 'EEEE', { locale: de });
  } catch {
    return '';
  }
};

export function DashboardServiceTable({ rows }: { rows: DashboardServiceRow[] }) {
  return (
    <Table>
      <TableBody>
        {rows.map((row) => {
          if (row.kind === 'shift') {
            return (
              <TableRow key={row.key}>
                <TableCell className="font-medium w-[100px]">{formatDate(row.date)}</TableCell>
                <TableCell className="text-slate-500 text-xs">{formatWeekday(row.date)}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                    {row.shift.position}
                  </Badge>
                </TableCell>
              </TableRow>
            );
          }

          const { assignment } = row;
          const timeDisplay = getRotationTimeDisplay(assignment, {
            start_time: assignment.slot_start_time,
            end_time: assignment.slot_end_time,
          });
          const unitLabel = assignment.ward_tenant_name || assignment.group_name;

          return (
            <TableRow key={row.key} data-testid={`dashboard-rotation-${assignment.id}`}>
              <TableCell className="font-medium w-[100px]">{formatDate(row.date)}</TableCell>
              <TableCell className="text-slate-500 text-xs">{formatWeekday(row.date)}</TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className="bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-400/10 dark:text-indigo-200"
                  >
                    {assignment.workplace_name}
                  </Badge>
                  <span className="text-xs font-semibold text-slate-700">
                    {timeDisplay.label ?? 'Zeit offen'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {assignment.released ? 'Übernommen' : 'Springerpool'}
                  {unitLabel ? ` · ${unitLabel}` : ''}
                  {timeDisplay.isDeviation && timeDisplay.label
                    ? ` · Gewünschtes Zeitfenster: ${timeDisplay.label}`
                    : ''}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
