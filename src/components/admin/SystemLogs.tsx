import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { db, api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { format } from 'date-fns';
import { Loader2, RefreshCw, Search, FileText, Info, AlertTriangle, CheckCircle, XCircle, Filter, Calendar, Trash2, ShieldCheck, KeyRound, Download, Settings, CalendarDays } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";

import type { Matcher } from "react-day-picker";

// Levels written by the logging concept (docs/datenschutz/protokollierungskonzept.md):
// `auth` (P1), `permission` (P2), `deletion` (P3), `export` (P4), `plan` (P5), `admin` (P6).
type LogLevel = 'ALL' | 'error' | 'warning' | 'success' | 'info' | 'wish_request' | 'override' | 'audit'
    | 'auth' | 'permission' | 'deletion' | 'export' | 'plan' | 'admin';

interface SystemLogEntry {
  id?: string | number;
  level: string;
  message: string;
  source: string;
  created_date: string;
  details?: string;
  [key: string]: unknown;
}

interface InvokeResponse {
  data: Record<string, unknown>;
}

interface ResolvedNames {
  actors: Record<string, { email: string; full_name: string | null }>;
  doctors: Record<string, string>;
  employees: Record<string, string>;
  objects: Record<string, Record<string, string>>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Details-JSON tolerant parsen (Details ist ein TEXT-Feld, teils JSON). */
function parseDetails(details?: string): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed = JSON.parse(details);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default function SystemLogs() {
    const queryClient = useQueryClient();
    const { token, user } = useAuth();
    const isSuperAdmin = user?.is_super_admin === true;
    const [searchTerm, setSearchTerm] = useState<string>('');
    const [filterLevel, setFilterLevel] = useState<LogLevel>('ALL');
    const [dateFrom, setDateFrom] = useState<Date | null>(null);
    const [dateTo, setDateTo] = useState<Date | null>(null);

    // Helper to call backend with JWT token
    const invokeWithAuth = async (action: string, data: Record<string, unknown> = {}): Promise<InvokeResponse> => {
        const response = await fetch(`${window.location.origin}/api/functions/adminTools`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action, ...data })
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.error || 'Fehler bei der Anfrage');
        }
        return { data: result };
    };

    const { data: logs = [], isLoading, refetch } = useQuery<SystemLogEntry[]>({
        queryKey: ['systemLogs'],
        queryFn: async () => {
            // Zwei getrennte Quellen: das fachliche Audit des Mandanten (über den
            // DB-Proxy, inkl. Löschungen aus dem Plan) und das Protokoll der
            // Master-DB (Anmeldung, Berechtigungen, Admin-Aktionen, P1/P2/P3/P6).
            // Beide gehören ins Fenster — sonst fehlen genau die Einträge, mit
            // denen geprüft werden soll, ob eine Aktion protokolliert wurde.
            const [tenantLogs, masterResponse] = await Promise.all([
                db.SystemLog.list({ sort: '-created_date', limit: 500 }) as Promise<SystemLogEntry[]>,
                // Kein Berechtigungsfehler für Nicht-Admins: die Master-Liste ist
                // optional und darf die Mandanten-Einträge nicht mitreißen.
                api.getMasterLogs().catch(() => ({ data: [] as SystemLogEntry[] })) as Promise<{ data?: SystemLogEntry[] }>,
            ]);

            const masterLogs = Array.isArray(masterResponse?.data) ? masterResponse.data : [];

            // Dedupliziert über die id: laufen Master- und Mandanten-Daten in
            // derselben Datenbank (Single-Image-Betrieb), kollabieren die
            // Doppeleinträge zu einem.
            const merged = new Map<string, SystemLogEntry>();
            for (const entry of [...tenantLogs, ...masterLogs]) {
                merged.set(String(entry.id), entry);
            }

            return [...merged.values()].sort(
                (first, second) =>
                    new Date(second.created_date).getTime() - new Date(first.created_date).getTime(),
            );
        },
        // No stale time: the audit log is checked to VERIFY that an action was
        // recorded (P1-P6 des Protokollierungskonzepts), so the list must never
        // be served from a cache older than the action being verified.
        staleTime: 0,
        refetchOnWindowFocus: false,
    });

    // Namen-Auflösung der internen IDs — nur für Super-Admins. Die IDs kommen
    // aus `created_by` und dem details-JSON (actor_id, doctor_id, employee_id
    // sowie object_id bei app_user als Ziel einer Berechtigungsänderung).
    const resolvedNames = useQuery<ResolvedNames>({
        queryKey: ['systemLogNames', logs],
        queryFn: async () => {
            const actorIds = new Set<string>();
            const doctorIds = new Set<string>();
            const employeeIds = new Set<string>();
            const objectIds = new Map<string, Set<string>>();

            const addObject = (type: unknown, id: unknown) => {
                if (typeof type !== 'string' || type.length === 0) return;
                if (typeof id !== 'string' || !UUID_RE.test(id)) return;
                if (!objectIds.has(type)) objectIds.set(type, new Set());
                objectIds.get(type)!.add(id);
            };

            for (const log of logs) {
                if (typeof log.created_by === 'string' && UUID_RE.test(log.created_by)) {
                    actorIds.add(log.created_by);
                }
                const d = parseDetails(log.details);
                if (typeof d.actor_id === 'string' && UUID_RE.test(d.actor_id)) actorIds.add(d.actor_id);
                if (typeof d.doctor_id === 'string' && UUID_RE.test(d.doctor_id)) doctorIds.add(d.doctor_id);
                if (typeof d.employee_id === 'string' && UUID_RE.test(d.employee_id)) employeeIds.add(d.employee_id);

                // Strukturierte Events (P1–P6) nutzen object_type/object_id;
                // der Lösch-Audit des DB-Proxys nutzt table/record_id.
                addObject(d.object_type, d.object_id);
                addObject(d.table, d.record_id);
            }

            if (actorIds.size + doctorIds.size + employeeIds.size + objectIds.size === 0) {
                return { actors: {}, doctors: {}, employees: {}, objects: {} };
            }

            return api.resolveLogNames({
                actorIds: [...actorIds],
                doctorIds: [...doctorIds],
                employeeIds: [...employeeIds],
                objectIds: Object.fromEntries(
                    [...objectIds.entries()].map(([type, ids]) => [type, [...ids]]),
                ),
            }) as Promise<ResolvedNames>;
        },
        enabled: isSuperAdmin && logs.length > 0,
        staleTime: 0,
    });

    const deleteOldLogsMutation = useMutation({
        mutationFn: (days: number) => invokeWithAuth('delete_old_logs', { days }),
        onSuccess: (res: InvokeResponse) => {
            toast.success(res.data.message as string);
            queryClient.invalidateQueries({ queryKey: ['systemLogs'] });
        },
        onError: (err: unknown) => toast.error("Fehler: " + (err instanceof Error ? err.message : String(err)))
    });

    const getLevelIcon = (level: string) => {
        switch (level) {
            case 'error': return <XCircle className="w-4 h-4 text-red-500" />;
            case 'warning': return <AlertTriangle className="w-4 h-4 text-amber-500" />;
            case 'success': return <CheckCircle className="w-4 h-4 text-green-500" />;
            case 'wish_request': return <FileText className="w-4 h-4 text-purple-500" />;
            case 'override': return <AlertTriangle className="w-4 h-4 text-orange-500" />;
            case 'audit': return <Trash2 className="w-4 h-4 text-rose-600" />;
            case 'auth': return <ShieldCheck className="w-4 h-4 text-emerald-600" />;
            case 'permission': return <KeyRound className="w-4 h-4 text-indigo-600" />;
            case 'deletion': return <Trash2 className="w-4 h-4 text-rose-600" />;
            case 'export': return <Download className="w-4 h-4 text-cyan-600" />;
            case 'plan': return <CalendarDays className="w-4 h-4 text-violet-600" />;
            case 'admin': return <Settings className="w-4 h-4 text-slate-600" />;
            default: return <Info className="w-4 h-4 text-blue-500" />;
        }
    };

    const getLevelBadge = (level: string): string => {
        switch (level) {
            case 'error': return 'bg-red-100 text-red-700 border-red-200';
            case 'warning': return 'bg-amber-100 text-amber-700 border-amber-200';
            case 'success': return 'bg-green-100 text-green-700 border-green-200';
            case 'wish_request': return 'bg-purple-100 text-purple-700 border-purple-200';
            case 'override': return 'bg-orange-100 text-orange-700 border-orange-200';
            case 'audit': return 'bg-rose-100 text-rose-700 border-rose-200';
            case 'auth': return 'bg-emerald-100 text-emerald-700 border-emerald-200';
            case 'permission': return 'bg-indigo-100 text-indigo-700 border-indigo-200';
            case 'deletion': return 'bg-rose-100 text-rose-700 border-rose-200';
            case 'export': return 'bg-cyan-100 text-cyan-700 border-cyan-200';
            case 'plan': return 'bg-violet-100 text-violet-700 border-violet-200';
            case 'admin': return 'bg-slate-100 text-slate-700 border-slate-200';
            default: return 'bg-blue-100 text-blue-700 border-blue-200';
        }
    };

    const filteredLogs = logs.filter((log: SystemLogEntry) => {
        const matchesSearch = log.message.toLowerCase().includes(searchTerm.toLowerCase()) ||
                              log.source.toLowerCase().includes(searchTerm.toLowerCase());

        if (!matchesSearch) return false;

        // Date filter
        const logDate = new Date(log.created_date);
        if (dateFrom && logDate < new Date(new Date(dateFrom).setHours(0, 0, 0, 0))) return false;
        if (dateTo && logDate > new Date(new Date(dateTo).setHours(23, 59, 59, 999))) return false;

        if (filterLevel === 'ALL') return true;
        return log.level === filterLevel;
    });

    return (
        <Card>
            <CardHeader>
                <div className="flex justify-between items-center">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <FileText className="w-5 h-5" /> System-Logs
                        </CardTitle>
                        <CardDescription>Protokoll der Systemereignisse und Backups</CardDescription>
                    </div>
                    <Button variant="outline" size="icon" onClick={() => refetch()}>
                        <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                    </Button>
                </div>
                <div className="pt-4">
                    <div className="relative">
                        <Search className="absolute left-2 top-2.5 h-4 w-4 text-slate-500" />
                        <Input
                            placeholder="Suche in Logs..."
                            value={searchTerm}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setSearchTerm(e.target.value); }}
                            className="pl-8"
                        />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                         <Select value={filterLevel} onValueChange={(val: string) => { setFilterLevel(val as LogLevel); }}>
                            <SelectTrigger className="w-[180px]">
                                <Filter className="w-4 h-4 mr-2 text-slate-500" />
                                <SelectValue placeholder="Filter" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="ALL">Alle Einträge</SelectItem>
                                <SelectItem value="error">Nur Fehler</SelectItem>
                                <SelectItem value="info">Nur Infos</SelectItem>
                                <SelectItem value="wish_request">Dienstwünsche</SelectItem>
                                <SelectItem value="override">Overrides</SelectItem>
                                <SelectItem value="audit">Audit / Löschungen</SelectItem>
                                <SelectItem value="auth">Anmeldungen (P1)</SelectItem>
                                <SelectItem value="permission">Berechtigungen (P2)</SelectItem>
                                <SelectItem value="deletion">Datenlöschung Art. 17 (P3)</SelectItem>
                                <SelectItem value="export">Datenexport Art. 15 (P4)</SelectItem>
                                <SelectItem value="plan">Planänderungen (P5)</SelectItem>
                                <SelectItem value="admin">Admin-Aktionen (P6)</SelectItem>
                            </SelectContent>
                        </Select>

                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className="w-[180px] justify-start">
                                    <Calendar className="mr-2 h-4 w-4" />
                                    {dateFrom ? format(dateFrom, 'dd.MM.yyyy') : 'Von Datum'}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                                {/* @ts-expect-error react-day-picker overload union doesn't narrow correctly with mode="single" */}
                                <CalendarComponent
                                    mode="single"
                                    selected={dateFrom as Matcher | undefined}
                                    onSelect={setDateFrom as (date: Date | undefined) => void}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>

                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className="w-[180px] justify-start">
                                    <Calendar className="mr-2 h-4 w-4" />
                                    {dateTo ? format(dateTo, 'dd.MM.yyyy') : 'Bis Datum'}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                                {/* @ts-expect-error react-day-picker overload union doesn't narrow correctly with mode="single" */}
                                <CalendarComponent
                                    mode="single"
                                    selected={dateTo as Matcher | undefined}
                                    onSelect={setDateTo as (date: Date | undefined) => void}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>

                        {(dateFrom || dateTo) && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => { setDateFrom(null); setDateTo(null); }}
                            >
                                Filter zurücksetzen
                            </Button>
                        )}

                        <div className="flex-1" />

                        <Select onValueChange={(value: string) => {
                            if (confirm(`Alle Logs älter als ${value} Tage wirklich löschen?`)) {
                                deleteOldLogsMutation.mutate(parseInt(value));
                            }
                        }}>
                            <SelectTrigger className="w-[200px]">
                                <Trash2 className="w-4 h-4 mr-2 text-slate-500" />
                                <SelectValue placeholder="Alte Logs löschen..." />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="7">Älter als 7 Tage</SelectItem>
                                <SelectItem value="14">Älter als 14 Tage</SelectItem>
                                <SelectItem value="30">Älter als 30 Tage</SelectItem>
                                <SelectItem value="60">Älter als 60 Tage</SelectItem>
                                <SelectItem value="90">Älter als 90 Tage</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </CardHeader>
            <CardContent>
                <div className="rounded-md border">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-[180px]">Zeitstempel</TableHead>
                                <TableHead className="w-[120px]">Level</TableHead>
                                <TableHead className="w-[150px]">Quelle</TableHead>
                                <TableHead>Nachricht</TableHead>
                                <TableHead className="w-[80px]"></TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="text-center h-24">
                                        <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                                    </TableCell>
                                </TableRow>
                            ) : filteredLogs.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="text-center h-24 text-slate-500">
                                        Keine Einträge gefunden
                                    </TableCell>
                                </TableRow>
                            ) : (
                                filteredLogs.map((log: SystemLogEntry) => (
                                    <TableRow key={log.id}>
                                        <TableCell className="font-mono text-xs">
                                            {format(new Date(log.created_date), 'dd.MM.yyyy HH:mm:ss')}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className={`${getLevelBadge(log.level)} flex w-fit items-center gap-1`}>
                                                {getLevelIcon(log.level)}
                                                <span className="capitalize">{log.level}</span>
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="font-medium text-slate-700">
                                            {log.source}
                                        </TableCell>
                                        <TableCell>
                                            <div className="truncate max-w-[400px]" title={log.message}>
                                                {log.message}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {log.details && (
                                                <Dialog>
                                                    <DialogTrigger asChild>
                                                        <Button variant="ghost" size="sm">Details</Button>
                                                    </DialogTrigger>
                                                    <DialogContent>
                                                        <DialogHeader>
                                                            <DialogTitle>Log Details</DialogTitle>
                                                            <DialogDescription>
                                                                {format(new Date(log.created_date), 'PPpp')} - {log.source}
                                                            </DialogDescription>
                                                        </DialogHeader>
                                                        {isSuperAdmin && resolvedNames.data && (() => {
                                                            const d = parseDetails(log.details);
                                                            const lines: string[] = [];
                                                            const actorId = typeof d.actor_id === 'string'
                                                                ? d.actor_id
                                                                : (typeof log.created_by === 'string' && UUID_RE.test(log.created_by) ? log.created_by : '');
                                                            if (actorId) {
                                                                const actor = resolvedNames.data.actors[actorId];
                                                                lines.push(`Akteur: ${actor ? `${actor.email}${actor.full_name ? ` (${actor.full_name})` : ''}` : actorId}`);
                                                            }
                                                            // Objekt auflösen: object_type/object_id (P1–P6) bzw.
                                                            // table/record_id (Lösch-Audit des DB-Proxys).
                                                            const objectType = typeof d.object_type === 'string' ? d.object_type : (typeof d.table === 'string' ? d.table : '');
                                                            const objectId = typeof d.object_id === 'string' ? d.object_id : (typeof d.record_id === 'string' ? d.record_id : '');
                                                            if (objectType) {
                                                                const resolved = objectId ? resolvedNames.data.objects[objectType]?.[objectId] : undefined;
                                                                lines.push(`Objekt: ${resolved ?? (objectId ? `${objectType} ${objectId}` : objectType)}`);
                                                            }
                                                            if (typeof d.doctor_id === 'string') {
                                                                lines.push(`Arzt: ${resolvedNames.data.doctors[d.doctor_id] ?? d.doctor_id}`);
                                                            }
                                                            if (typeof d.employee_id === 'string') {
                                                                lines.push(`Mitarbeiter: ${resolvedNames.data.employees[d.employee_id] ?? d.employee_id}`);
                                                            }
                                                            return lines.length > 0 ? (
                                                                <div className="mb-3 rounded-md border border-slate-200 p-3 bg-surface">
                                                                    <p className="text-xs font-semibold text-slate-500 mb-1">Aufgelöst</p>
                                                                    {lines.map((line, index) => (
                                                                        <p key={index} className="text-xs text-slate-700">{line}</p>
                                                                    ))}
                                                                </div>
                                                            ) : null;
                                                        })()}
                                                        <ScrollArea className="h-[300px] w-full rounded-md border p-4 bg-slate-50 font-mono text-xs">
                                                            <pre className="whitespace-pre-wrap break-words">
                                                                {(() => {
                                                                    try {
                                                                        return JSON.stringify(JSON.parse(log.details), null, 2);
                                                                    } catch (_e) {
                                                                        return log.details;
                                                                    }
                                                                })()}
                                                            </pre>
                                                        </ScrollArea>
                                                    </DialogContent>
                                                </Dialog>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>
        </Card>
    );
}
