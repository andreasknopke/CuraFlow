import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { db } from "@/api/client";
import type { Doctor } from "@/types";
import { useAuth } from '@/components/AuthProvider';
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Plus,
  Pencil,
  Trash2,
  User,
  UserPlus,
  GripVertical,
  Check,
  ChevronsUpDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Loader2,
  MoreVertical,
  Search,
  X,
  Eye,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import DoctorForm, { type DoctorFormData } from "@/components/staff/DoctorForm";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import StaffingPlanTable from "@/components/staff/StaffingPlanTable";
import { trackDbChange } from '@/components/utils/dbTracker';
import TeamRoleSettings, { useTeamRoles } from '@/components/settings/TeamRoleSettings';
import QualificationManagement from '@/components/settings/QualificationManagement';
import { DoctorQualificationBadges } from '@/components/staff/DoctorQualificationEditor';
import { useQualifications, useAllDoctorQualifications } from '@/hooks/useQualifications';
import { useDoctorSortMode } from '@/hooks/useDoctorSortMode';
import { DoctorSortSection, useDoctorOrderDialog } from '@/components/schedule/DoctorSortMenu';
import { moveItem, sortDoctorsForDisplay } from '@/utils/doctorSorting';
import QualificationOverview from '@/components/staff/QualificationOverview';
import { toast } from 'sonner';
import { getActiveTokenId } from '@/components/dbTokenStorage';
import { syncTenantDoctorCentralLink } from '@/components/staff/centralLinkSync';
import BulkLoginDialog from '@/components/staff/BulkLoginDialog';

const STAFF_PAGE_SIZE = 10;

/** Pastel avatar tones used when no role colour is configured. */
const AVATAR_PALETTE = [
  { bg: '#dbeafe', text: '#1d4ed8' },
  { bg: '#ede9fe', text: '#6d28d9' },
  { bg: '#fef3c7', text: '#b45309' },
  { bg: '#dcfce7', text: '#15803d' },
  { bg: '#fce7f3', text: '#be185d' },
  { bg: '#cffafe', text: '#0e7490' },
];

/** Stable tone per member so the avatar colour does not change between renders. */
function defaultAvatarStyle(seed: string) {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  const tone = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return { backgroundColor: tone.bg, color: tone.text };
}

function doctorInitials(doctor: Doctor): string {
  const stored = doctor.initials?.trim();
  if (stored) return stored;
  const parts = doctor.name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}

function StatusIndicator({ active }: { active: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${active ? 'text-emerald-600' : 'text-slate-400'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      {active ? 'Aktiv' : 'Inaktiv'}
    </span>
  );
}

interface DoctorActionsMenuProps {
  doctor: Doctor;
  onEdit: (doctor: Doctor) => void;
  onDelete: (doctor: Doctor) => void;
}

function DoctorActionsMenu({ doctor, onEdit, onDelete }: DoctorActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-slate-400 hover:text-slate-700"
          aria-label={`Aktionen für ${doctor.name}`}
          data-testid={`staff-doctor-actions-${doctor.id}`}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem onSelect={() => { onEdit(doctor); }} data-testid={`staff-doctor-edit-${doctor.id}`}>
          <Pencil className="mr-2 h-4 w-4" />
          Bearbeiten
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => { onDelete(doctor); }}
          className="text-red-600 focus:text-red-600"
          data-testid={`staff-doctor-delete-${doctor.id}`}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Löschen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface StaffPaginationProps {
  total: number;
  page: number;
  onPageChange: (page: number) => void;
}

function StaffPagination({ total, page, onPageChange }: StaffPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / STAFF_PAGE_SIZE));
  const start = total === 0 ? 0 : (page - 1) * STAFF_PAGE_SIZE + 1;
  const end = Math.min(page * STAFF_PAGE_SIZE, total);

  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
      <span>
        {total === 0 ? 'Keine Mitarbeiter' : `Zeige ${start}–${end} von ${total} Mitarbeitern`}
      </span>
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => { onPageChange(Math.max(1, page - 1)); }}
          disabled={page <= 1}
          aria-label="Vorherige Seite"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 text-xs font-medium text-indigo-600">
          {page}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => { onPageChange(Math.min(totalPages, page + 1)); }}
          disabled={page >= totalPages}
          aria-label="Nächste Seite"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export default function StaffPage() {
  const { isReadOnly, user, can, updateMe } = useAuth();
  const isAdmin = user?.role === 'admin';

  // Same ordering preference as the plan views (incl. "Individuell").
  const { doctorSortMode, setDoctorSortMode, customOrder, setCustomOrder } = useDoctorSortMode(user, updateMe);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedQualificationIds, setSelectedQualificationIds] = useState<string[]>([]);
  const [isBulkLoginOpen, setIsBulkLoginOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<'' | 'active' | 'inactive'>('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Doctor | null>(null);
  const queryClient = useQueryClient();

  // Dynamische Rollenprioritäten aus DB laden
  const { rolePriority } = useTeamRoles();

  // Dynamische Qualifikationen laden
  const { qualifications = [], qualificationMap, isLoading: isQualificationsLoading } = useQualifications();
  const { byDoctor: doctorQualsByDoctor, isLoading: isDoctorQualificationsLoading } = useAllDoctorQualifications();

  const { data: doctors = [], isLoading } = useQuery({
    queryKey: ["doctors"],
        queryFn: () => db.Doctor.list(),
    enabled: isAdmin,
    select: (data) => data.sort((a, b) => {
      const roleDiff = (rolePriority[a.role ?? ''] ?? 99) - (rolePriority[b.role ?? ''] ?? 99);
      if (roleDiff !== 0) return roleDiff;
      return (a.order || 0) - (b.order || 0);
    }),
  });

  const { data: colorSettings = [] } = useQuery({
      queryKey: ['colorSettings'],
      queryFn: () => db.ColorSetting.list() as unknown as Promise<{ name: string; category: string; bg_color: string; text_color: string }[]>,
      enabled: isAdmin,
  });

  const activeQualifications = useMemo(
    () => qualifications.filter((qualification) => qualification.is_active !== false),
    [qualifications]
  );

  const isQualificationDataLoading = isQualificationsLoading || isDoctorQualificationsLoading;

  /** Functions present in the roster, ordered by the configured hierarchy. */
  const roleOptions = useMemo(() => {
    const roles = Array.from(new Set(
      doctors
        .map((doctor) => doctor.role)
        .filter((role): role is string => Boolean(role)),
    ));
    return roles.sort((left, right) => (rolePriority[left] ?? 99) - (rolePriority[right] ?? 99));
  }, [doctors, rolePriority]);

  const filteredDoctors = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    return doctors.filter((doctor) => {
      const matchesSearch = term.length === 0
        || doctor.name.toLowerCase().includes(term)
        || (doctor.initials ?? '').toLowerCase().includes(term);
      if (!matchesSearch) return false;

      if (selectedRole && doctor.role !== selectedRole) return false;

      if (selectedStatus) {
        const isActive = doctor.is_active !== false;
        if (selectedStatus === 'active' ? !isActive : isActive) return false;
      }

      if (selectedQualificationIds.length === 0) return true;

      const doctorQualIds = (doctorQualsByDoctor[doctor.id] || []).map((qualification) => qualification.qualification_id);
      return selectedQualificationIds.some((qualificationId) => doctorQualIds.includes(qualificationId));
    });
  }, [doctors, doctorQualsByDoctor, searchTerm, selectedQualificationIds, selectedRole, selectedStatus]);

  /** The list as displayed — the sort mode applies here, not to `doctors`. */
  const sortedDoctors = useMemo(
    () => sortDoctorsForDisplay(filteredDoctors, doctorSortMode, customOrder),
    [customOrder, doctorSortMode, filteredDoctors],
  );

  const totalDoctors = sortedDoctors.length;
  const totalPages = Math.max(1, Math.ceil(totalDoctors / STAFF_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageOffset = (currentPage - 1) * STAFF_PAGE_SIZE;
  const visibleDoctors = sortedDoctors.slice(pageOffset, pageOffset + STAFF_PAGE_SIZE);

  const hasActiveFilters =
    searchTerm.trim().length > 0
    || selectedRole !== ''
    || selectedStatus !== ''
    || selectedQualificationIds.length > 0;

  /**
   * Inline drag is offered for both orderable modes:
   * - `'order'` rewrites the shared team order (`Doctor.order`).
   * - `'custom'` rewrites the personal order (`customOrder`).
   * Alphabetical or other modes have no meaningful drag target, so the grip is
   * hidden and dragging is disabled. Filters hide it too, because reordering a
   * filtered subset would rewrite the full list order invisibly.
   */
  const canReorderOnPage =
    (doctorSortMode === 'order' || doctorSortMode === 'custom') && !hasActiveFilters;

  const doctorOrder = useDoctorOrderDialog({
    doctors: sortedDoctors,
    customOrder,
    onCustomOrderChange: setCustomOrder,
    onModeChange: setDoctorSortMode,
    testIdPrefix: 'staff',
  });

  const getAvatarStyle = (doctor: Doctor) => {
    const setting = colorSettings.find((entry) => entry.name === doctor.role && entry.category === 'role');
    if (setting) return { backgroundColor: setting.bg_color, color: setting.text_color };
    return defaultAvatarStyle(doctor.id || doctor.name);
  };

  const createMutation = useMutation({
    mutationFn: async (data: DoctorFormData) => {
      const { _qualificationIds, ...doctorData } = data;
      const result = await db.Doctor.create({...doctorData, order: doctors.length}) as { id: string };
      await syncTenantDoctorCentralLink({
        doctorId: result.id,
        tenantId: getActiveTokenId() as string,
        previousCentralEmployeeId: null,
        nextCentralEmployeeId: doctorData.central_employee_id,
      });
      // Direkt nach dem Anlegen die Qualifikationen zuweisen, falls vorhanden
      if (_qualificationIds && _qualificationIds.length > 0 && result?.id) {
        try {
          await Promise.all(_qualificationIds.map(qId => db.DoctorQualification.create({
            doctor_id: result.id,
            qualification_id: qId,
          })));
        } catch (error) {
          toast.error("Einige Qualifikationen konnten nicht zugewiesen werden. Bitte manuell ergänzen.");
        }
      }
      return result;
    },
    onSuccess: () => {
      trackDbChange();
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
      queryClient.invalidateQueries({ queryKey: ["doctorQualifications"] });
      queryClient.invalidateQueries({ queryKey: ["allDoctorQualifications"] });
      setIsFormOpen(false);
    },
    onError: (error: Error) => {
      toast.error(error?.message || "Teammitglied konnte nicht gespeichert werden.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data, previousCentralEmployeeId }: { id: string; data: Record<string, unknown>; previousCentralEmployeeId?: string | null }) => {
      const result = await db.Doctor.update(id, data);
      await syncTenantDoctorCentralLink({
        doctorId: id,
        tenantId: getActiveTokenId() as string,
        previousCentralEmployeeId,
        nextCentralEmployeeId: data.central_employee_id as string | null | undefined,
      });
      return result;
    },
    onSuccess: () => {
      trackDbChange();
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
      setIsFormOpen(false);
      setEditingDoctor(null);
    },
    onError: (error: Error) => {
      toast.error(error?.message || "Änderungen konnten nicht gespeichert werden.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => db.Doctor.delete(id),
    onSuccess: () => {
      trackDbChange();
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
    },
  });

  const handleSave = (data: DoctorFormData) => {
    if (editingDoctor) {
      // Bei Bearbeitung keine Qualifikationen über das Formular senden
      // (werden weiterhin über den Editor selbst gesteuert)
      const { _qualificationIds, ...cleanData } = data;
      updateMutation.mutate({
        id: editingDoctor.id,
        data: cleanData,
        previousCentralEmployeeId: editingDoctor.central_employee_id || null,
      });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleEdit = (doctor: Doctor) => {
    setEditingDoctor(doctor);
    setIsFormOpen(true);
  };

  const handleAddNew = () => {
    setEditingDoctor(null);
    setIsFormOpen(true);
  };

  const handleFormOpenChange = (open: boolean) => {
    setIsFormOpen(open);
    if (!open) {
      setEditingDoctor(null);
    }
  };

  const handleQualificationToggle = (qualificationId: string) => {
    setPage(1);
    setSelectedQualificationIds((current) => (
      current.includes(qualificationId)
        ? current.filter((id) => id !== qualificationId)
        : [...current, qualificationId]
    ));
  };

  const handleDragEnd = (result: DropResult) => {
    if (!canReorderOnPage) return;
    if (!result.destination) return;
    if (result.source.index === result.destination.index) return;

    // The droppable renders one page, so translate local indices into the
    // sorted list before moving the entry.
    const sourceIndex = pageOffset + result.source.index;
    const destinationIndex = pageOffset + result.destination.index;

    // In "Individuell" mode the visible order is the personal order, so the
    // drag rewrites `customOrder` directly — the shared team order is untouched.
    if (doctorSortMode === 'custom') {
      const next = moveItem(sortedDoctors, sourceIndex, destinationIndex);
      setCustomOrder(next.map((doctor) => doctor.id));
      return;
    }

    const reordered = moveItem(sortedDoctors, sourceIndex, destinationIndex);
    reordered.forEach((doctor, index) => {
      if (doctor.order !== index) {
        updateMutation.mutate({ id: doctor.id, data: { order: index } });
      }
    });
  };

      if (!isAdmin) {
        return (
          <div className="flex items-center justify-center h-[50vh] text-slate-500">
            <div className="text-center">
              <User className="w-12 h-12 mx-auto mb-4 opacity-20" />
              <h2 className="text-lg font-semibold">Zugriff verweigert</h2>
              <p>Diese Seite ist nur für Administratoren sichtbar.</p>
            </div>
          </div>
        );
      }

  return (
    <div className="flex h-[calc(100dvh-5rem)] w-full max-w-none flex-col overflow-hidden sm:h-[calc(100dvh-6rem)] lg:h-[calc(100dvh-8rem)]" data-testid="staff-page">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-slate-900">Team</h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              {doctors.length} {doctors.length === 1 ? 'Mitglied' : 'Mitglieder'}
            </span>
          </div>
          <p className="mt-2 text-slate-500">Verwaltung der Mitarbeiter und Funktionen</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && <QualificationManagement />}
          {!isReadOnly && <TeamRoleSettings />}
          {!isReadOnly && can('can_manage_users') && (
            <Button
              variant="outline"
              size="icon"
              onClick={() => { setIsBulkLoginOpen(true); }}
              title="Logins anlegen"
              aria-label="Logins anlegen"
              data-testid="staff-bulk-login-button"
            >
              <UserPlus className="h-4 w-4" />
            </Button>
          )}
          {!isReadOnly && (
            <Button onClick={handleAddNew} className="bg-indigo-600 hover:bg-indigo-700" data-testid="staff-add-button">
              <Plus className="w-4 h-4 mr-2" />
              Teammitglied hinzufügen
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="list" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <TabsList className="h-auto w-fit justify-start gap-1 rounded-none bg-transparent p-0">
              <TabsTrigger
                value="list"
                data-testid="staff-tab-list"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-500 data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700 data-[state=active]:shadow-none"
              >
                Mitarbeiterliste
              </TabsTrigger>
              <TabsTrigger
                value="qualifications"
                data-testid="staff-tab-qualifications"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-500 data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700 data-[state=active]:shadow-none"
              >
                Qualifikationen
              </TabsTrigger>
              <TabsTrigger
                value="staffing"
                data-testid="staff-tab-staffing"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-500 data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700 data-[state=active]:shadow-none"
              >
                Stellenplan
              </TabsTrigger>
          </TabsList>

          <TabsContent value="list" className="mt-0 flex min-h-0 flex-1 flex-col gap-4 overflow-hidden pt-6">
                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        value={searchTerm}
                        onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }}
                        placeholder="Mitarbeiter suchen ..."
                        aria-label="Mitarbeiter suchen"
                        className="h-9 pl-9"
                        data-testid="staff-search"
                      />
                    </div>
                    <Popover open={filterOpen} onOpenChange={setFilterOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={filterOpen}
                          className="h-9 w-full justify-between font-normal sm:w-52"
                          disabled={isQualificationDataLoading || activeQualifications.length === 0}
                          data-testid="staff-qualification-filter"
                        >
                          <span className="truncate text-left">
                            {isQualificationDataLoading
                              ? "Qualifikationen laden..."
                              : selectedQualificationIds.length > 0
                              ? `${selectedQualificationIds.length} Qualifikation${selectedQualificationIds.length === 1 ? '' : 'en'}`
                              : "Qualifikationen auswählen"}
                          </span>
                          {isQualificationDataLoading ? (
                            <Loader2 className="ml-2 h-4 w-4 shrink-0 animate-spin text-slate-400" />
                          ) : (
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          )}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[320px] p-0" align="end">
                        <Command>
                          <CommandInput placeholder="Qualifikation suchen..." aria-label="Qualifikation suchen" />
                          <CommandList>
                            <CommandEmpty>Keine Qualifikation gefunden.</CommandEmpty>
                            {activeQualifications.map((qualification) => {
                              const isSelected = selectedQualificationIds.includes(qualification.id);
                              return (
                                <CommandItem
                                  key={qualification.id}
                                  value={`${qualification.name} ${qualification.short_label || ''}`}
                                  onSelect={() => { handleQualificationToggle(qualification.id); }}
                                >
                                  <div className={`flex h-4 w-4 items-center justify-center rounded-sm border ${isSelected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 text-transparent'}`}>
                                    <Check className="h-3 w-3" />
                                  </div>
                                  <Badge
                                    variant="secondary"
                                    style={{
                                      backgroundColor: qualification.color_bg || '#e0e7ff',
                                      color: qualification.color_text || '#3730a3'
                                    }}
                                    className="border-0 text-[10px]"
                                  >
                                    {qualification.short_label || qualification.name.substring(0, 3).toUpperCase()}
                                  </Badge>
                                  <span className="truncate">{qualification.name}</span>
                                </CommandItem>
                              );
                            })}
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>

                    {selectedQualificationIds.length > 0 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 text-slate-400 hover:text-slate-700"
                        onClick={() => { setSelectedQualificationIds([]); setPage(1); }}
                        title="Qualifikationsfilter zurücksetzen"
                        aria-label="Qualifikationsfilter zurücksetzen"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}

                    <Select
                      value={selectedRole}
                      onValueChange={(value) => { setSelectedRole(value === 'all' ? '' : value); setPage(1); }}
                    >
                      <SelectTrigger className="h-9 w-full font-normal sm:w-44" aria-label="Funktion auswählen" data-testid="staff-role-filter">
                        <SelectValue placeholder="Funktion auswählen" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Alle Funktionen</SelectItem>
                        {roleOptions.map((role) => (
                          <SelectItem key={role} value={role}>{role}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={selectedStatus}
                      onValueChange={(value) => {
                        setSelectedStatus(value === 'all' ? '' : value as 'active' | 'inactive');
                        setPage(1);
                      }}
                    >
                      <SelectTrigger className="h-9 w-full font-normal sm:w-36" aria-label="Status" data-testid="staff-status-filter">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Alle</SelectItem>
                        <SelectItem value="active">Aktiv</SelectItem>
                        <SelectItem value="inactive">Inaktiv</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <span className="text-xs text-slate-500">
                      {totalDoctors} von {doctors.length} Mitarbeitern
                    </span>
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-surface p-0.5">
                      <button
                        type="button"
                        onClick={() => { setViewMode('list'); setPage(1); }}
                        aria-label="Tabellenansicht"
                        aria-pressed={viewMode === 'list'}
                        data-testid="staff-view-list"
                        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${viewMode === 'list' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                      >
                        <List className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setViewMode('grid'); setPage(1); }}
                        aria-label="Kachelansicht"
                        aria-pressed={viewMode === 'grid'}
                        data-testid="staff-view-grid"
                        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${viewMode === 'grid' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-9 w-9"
                          title="Ansicht anpassen"
                          aria-label="Ansicht anpassen"
                          data-testid="staff-view-settings"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuLabel>Ansicht</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DoctorSortSection
                          mode={doctorSortMode}
                          onModeChange={setDoctorSortMode}
                          hasCustomOrder={customOrder.length > 0}
                          onEditOrder={doctorOrder.openDialog}
                          testIdPrefix="staff"
                        />
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {doctorOrder.dialog}
                  </div>
                </div>

                {isLoading ? (
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                      {Array(6).fill(0).map((_, i) => (
                          <Card key={i} className="h-32">
                            <CardContent className="flex gap-4 p-6">
                              <Skeleton className="h-12 w-12 rounded-full" />
                              <div className="space-y-2">
                                <Skeleton className="h-4 w-32" />
                                <Skeleton className="h-4 w-20" />
                              </div>
                            </CardContent>
                          </Card>
                      ))}
                  </div>
                ) : viewMode === 'list' ? (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-sm">
                    <Table scroll="region" wrapperClassName="min-h-0 flex-1" className="min-w-[760px]">
                      <TableHeader sticky>
                        <TableRow className="border-slate-200 bg-slate-50 hover:bg-slate-50">
                          <TableHead className="h-11 w-[32%] pl-4 text-xs font-medium uppercase tracking-wide text-slate-500">Name</TableHead>
                          <TableHead className="h-11 w-[16%] text-xs font-medium uppercase tracking-wide text-slate-500">Funktion</TableHead>
                          <TableHead className="h-11 text-xs font-medium uppercase tracking-wide text-slate-500">Qualifikationen</TableHead>
                          <TableHead className="h-11 w-[12%] text-xs font-medium uppercase tracking-wide text-slate-500">Status</TableHead>
                          <TableHead className="h-11 w-[72px] pr-4 text-right text-xs font-medium uppercase tracking-wide text-slate-500">Aktionen</TableHead>
                        </TableRow>
                      </TableHeader>
                      <DragDropContext onDragEnd={handleDragEnd}>
                        <Droppable droppableId="doctors-table" direction="vertical">
                          {(provided) => (
                            <TableBody ref={provided.innerRef} {...provided.droppableProps} data-testid="staff-doctor-list">
                              {visibleDoctors.length === 0 && (
                                <TableRow className="hover:bg-transparent">
                                  <TableCell colSpan={5} className="py-12 text-center text-sm text-slate-500">
                                    Keine Mitarbeiter gefunden.
                                  </TableCell>
                                </TableRow>
                              )}
                              {visibleDoctors.map((doctor, index) => (
                                <Draggable key={doctor.id} draggableId={doctor.id} index={index} isDragDisabled={isReadOnly || !canReorderOnPage}>
                                  {(dragProvided, snapshot) => (
                                    <TableRow
                                      ref={dragProvided.innerRef}
                                      {...dragProvided.draggableProps}
                                      data-testid={`staff-doctor-card-${doctor.id}`}
                                      className={`group border-slate-100 ${snapshot.isDragging ? 'bg-indigo-50/60' : 'hover:bg-slate-50/70'}`}
                                    >
                                      <TableCell className="py-3 pl-4">
                                        <div className="flex items-center gap-3">
                                          {!isReadOnly && canReorderOnPage && (
                                            <div
                                              {...dragProvided.dragHandleProps}
                                              data-testid={`staff-doctor-drag-${doctor.id}`}
                                              className="cursor-grab text-slate-300 opacity-0 transition-opacity hover:text-slate-500 group-hover:opacity-100 focus:opacity-100 active:cursor-grabbing"
                                            >
                                              <GripVertical className="h-4 w-4" />
                                            </div>
                                          )}
                                          <div
                                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                            style={getAvatarStyle(doctor)}
                                          >
                                            {doctorInitials(doctor)}
                                          </div>
                                          <div className="min-w-0">
                                            <div className="truncate font-medium text-slate-900" data-testid={`staff-doctor-name-${doctor.id}`}>
                                              {doctor.name}
                                            </div>
                                            <div className="text-xs text-slate-400">
                                              #{String(pageOffset + index + 1).padStart(3, '0')}
                                            </div>
                                          </div>
                                        </div>
                                      </TableCell>
                                      <TableCell className="py-3">
                                        {doctor.role ? (
                                          <Badge variant="secondary" className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                                            {doctor.role}
                                          </Badge>
                                        ) : (
                                          <span className="text-slate-300">–</span>
                                        )}
                                      </TableCell>
                                      <TableCell className="py-3">
                                        <DoctorQualificationBadges
                                          doctorId={doctor.id}
                                          qualificationMap={qualificationMap}
                                          allDoctorQualifications={doctorQualsByDoctor}
                                          max={5}
                                        />
                                      </TableCell>
                                      <TableCell className="py-3">
                                        <StatusIndicator active={doctor.is_active !== false} />
                                      </TableCell>
                                      <TableCell className="py-3 pr-4 text-right">
                                        {!isReadOnly && (
                                          <DoctorActionsMenu doctor={doctor} onEdit={handleEdit} onDelete={setDeleteTarget} />
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  )}
                                </Draggable>
                              ))}
                              {provided.placeholder}
                            </TableBody>
                          )}
                        </Droppable>
                      </DragDropContext>
                    </Table>
                    <StaffPagination total={totalDoctors} page={currentPage} onPageChange={setPage} />
                  </div>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-sm">
                  <DragDropContext onDragEnd={handleDragEnd}>
                      <Droppable droppableId="doctors-grid" direction="vertical">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- react-beautiful-dnd children type mismatch */}
                          {(provided: any) => (
                               <div
                                   {...provided.droppableProps}
                                   ref={provided.innerRef}
                                   data-testid="staff-doctor-list"
                                   className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2 xl:grid-cols-3"
                               >
                                  {visibleDoctors.length === 0 && (
                                    <Card className="col-span-full">
                                      <CardContent className="py-10 text-center text-sm text-slate-500">
                                        Keine Mitarbeiter gefunden.
                                      </CardContent>
                                    </Card>
                                  )}
                                  {visibleDoctors.map((doctor, index) => (
                                      <Draggable key={doctor.id} draggableId={doctor.id} index={index} isDragDisabled={isReadOnly || !canReorderOnPage}>
                                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- react-beautiful-dnd children type mismatch */}
                                          {(provided: any, snapshot: any) => (
                                               <div
                                                   ref={provided.innerRef}
                                                   {...provided.draggableProps}
                                                   data-testid={`staff-doctor-card-${doctor.id}`}
                                                   className={`transition-shadow ${snapshot.isDragging ? "z-50" : ""}`}
                                               >
                                                  <Card className={`hover:shadow-md ${snapshot.isDragging ? "shadow-lg ring-2 ring-indigo-500" : ""}`}>
                                                      <CardContent className="flex items-center justify-between p-4">
                                                          <div className="flex flex-1 items-center gap-4">
                                                              {!isReadOnly && canReorderOnPage && (
                                                               <div
                                                                   {...provided.dragHandleProps}
                                                                   data-testid={`staff-doctor-drag-${doctor.id}`}
                                                                   className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
                                                               >
                                                                   <GripVertical className="h-5 w-5" />
                                                               </div>
                                                               )}
                                                              <div
                                                                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                                                  style={getAvatarStyle(doctor)}
                                                              >
                                                                  {doctorInitials(doctor)}
                                                              </div>
                                                              <div className="flex-1">
                                                                   <h3 className="font-semibold text-slate-900" data-testid={`staff-doctor-name-${doctor.id}`}>{doctor.name}</h3>
                                                                  <div className="text-xs text-slate-400">
                                                                    #{String(pageOffset + index + 1).padStart(3, '0')}
                                                                  </div>
                                                                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                                                      <Badge variant="secondary" className="text-xs font-normal">
                                                                          {doctor.role}
                                                                      </Badge>
                                                                      <DoctorQualificationBadges
                                                                          doctorId={doctor.id}
                                                                          qualificationMap={qualificationMap}
                                                                          allDoctorQualifications={doctorQualsByDoctor}
                                                                          max={5}
                                                                      />
                                                                  </div>
                                                              </div>
                                                          </div>
                                                          {!isReadOnly && (
                                                            <DoctorActionsMenu doctor={doctor} onEdit={handleEdit} onDelete={setDeleteTarget} />
                                                          )}
                                                      </CardContent>
                                                  </Card>
                                              </div>
                                          )}
                                      </Draggable>
                                  ))}
                                  {provided.placeholder}
                              </div>
                          )}
                      </Droppable>
                  </DragDropContext>
                  <StaffPagination total={totalDoctors} page={currentPage} onPageChange={setPage} />
                  </div>
                )}
          </TabsContent>

          <TabsContent value="qualifications" className="mt-0 min-h-0 flex-1 overflow-hidden pt-6">
              <QualificationOverview doctors={doctors} isReadOnly={isReadOnly} />
          </TabsContent>

          <TabsContent value="staffing" className="mt-0 min-h-0 flex-1 overflow-hidden pt-6">
              <div className="h-full overflow-y-auto pr-1">
                <StaffingPlanTable doctors={doctors} isReadOnly={isReadOnly} />
              </div>
          </TabsContent>

      </Tabs>

      {isFormOpen && (
        <DoctorForm
          key={editingDoctor?.id || 'new-doctor'}
          open={isFormOpen}
          onOpenChange={handleFormOpenChange}
          doctor={editingDoctor}
          onSubmit={handleSave}
        />
      )}

      <BulkLoginDialog
        open={isBulkLoginOpen}
        onOpenChange={setIsBulkLoginOpen}
        doctors={doctors}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sind Sie sicher?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `„${deleteTarget.name}“ wird dauerhaft entfernt. Diese Aktion kann nicht rückgängig gemacht werden.`
                : 'Diese Aktion kann nicht rückgängig gemacht werden.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (deleteTarget) deleteMutation.mutate(deleteTarget.id); }}
              className="bg-red-600 hover:bg-red-700"
              data-testid={deleteTarget ? `staff-doctor-delete-confirm-${deleteTarget.id}` : undefined}
            >
              Löschen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
