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
import { Plus, Pencil, Trash2, User, GripVertical, Check, ChevronsUpDown, Loader2, X, Eye } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

  const filteredDoctors = useMemo(() => {
    if (selectedQualificationIds.length === 0) {
      return doctors;
    }

    return doctors.filter((doctor) => {
      const doctorQualIds = (doctorQualsByDoctor[doctor.id] || []).map((qualification) => qualification.qualification_id);
      return selectedQualificationIds.some((qualificationId) => doctorQualIds.includes(qualificationId));
    });
  }, [doctors, doctorQualsByDoctor, selectedQualificationIds]);

  /** The list as displayed — the sort mode applies here, not to `doctors`. */
  const sortedDoctors = useMemo(
    () => sortDoctorsForDisplay(filteredDoctors, doctorSortMode, customOrder),
    [customOrder, doctorSortMode, filteredDoctors],
  );

  /**
   * Inline drag is offered for both orderable modes:
   * - `'order'` rewrites the shared team order (`Doctor.order`).
   * - `'custom'` rewrites the personal order (`customOrder`).
   * Alphabetical or other modes have no meaningful drag target, so the grip is
   * hidden and dragging is disabled.
   */
  const canReorderOnPage =
    (doctorSortMode === 'order' || doctorSortMode === 'custom') &&
    selectedQualificationIds.length === 0;

  const doctorOrder = useDoctorOrderDialog({
    doctors: sortedDoctors,
    customOrder,
    onCustomOrderChange: setCustomOrder,
    onModeChange: setDoctorSortMode,
    testIdPrefix: 'staff',
  });

  const getRoleColor = (role: string | null | undefined) => {
      const setting = colorSettings.find(s => s.name === role && s.category === 'role');
      if (setting) return { backgroundColor: setting.bg_color, color: setting.text_color };
      
      // Defaults matching ScheduleBoard
      const defaults: Record<string, { bg: string; text: string }> = {
          "Chefarzt": { bg: "#fee2e2", text: "#991b1b" },
          "Oberarzt": { bg: "#dbeafe", text: "#1e40af" },
          "Facharzt": { bg: "#dcfce7", text: "#166534" },
          "Assistenzarzt": { bg: "#fef9c3", text: "#854d0e" },
          "Nicht-Radiologe": { bg: "#e5e7eb", text: "#1f2937" },
          "MFA": { bg: "#dcfce7", text: "#166534" },
          "Pflegefachkraft": { bg: "#dbeafe", text: "#1e40af" },
          "KAPH": { bg: "#fef9c3", text: "#854d0e" },
          "Studentische Hilfskraft": { bg: "#f1f5f9", text: "#1e293b" },
          "Pflegerische Hilfskraft": { bg: "#f1f5f9", text: "#1e293b" }
      };
      
      const safeRole = role || '';
      if (defaults[safeRole]) return { backgroundColor: defaults[safeRole].bg, color: defaults[safeRole].text };
      return { backgroundColor: "#f3f4f6", color: "#1f2937" };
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

    // In "Individuell" mode the visible order is the personal order, so the
    // drag rewrites `customOrder` directly — the shared team order is untouched.
    if (doctorSortMode === 'custom') {
      const next = moveItem(sortedDoctors, result.source.index, result.destination.index);
      setCustomOrder(next.map((doc) => doc.id));
      return;
    }

    const items = Array.from(sortedDoctors);
    const [reorderedItem] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, reorderedItem);

    items.forEach((doc, index) => {
        if (doc.order !== index) {
            updateMutation.mutate({ id: doc.id, data: { order: index } });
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
    <div className="container mx-auto flex h-[calc(100dvh-5rem)] max-w-6xl flex-col overflow-hidden sm:h-[calc(100dvh-6rem)] lg:h-[calc(100dvh-8rem)]" data-testid="staff-page">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Team</h1>
          <p className="text-slate-500 mt-2">Verwaltung der Mitarbeiter und Funktionen</p>
        </div>
        <div className="flex gap-2">
          {!isReadOnly && <QualificationManagement />}
          {!isReadOnly && <TeamRoleSettings />}
          {!isReadOnly && can('can_manage_users') && (
            <Button variant="outline" onClick={() => { setIsBulkLoginOpen(true); }} data-testid="staff-bulk-login-button">
              <User className="w-4 h-4 mr-2" />
              Logins anlegen
            </Button>
          )}
          {!isReadOnly && (
            <Button onClick={handleAddNew} className="bg-indigo-600 hover:bg-indigo-700" data-testid="staff-add-button">
              <Plus className="w-4 h-4 mr-2" />
              Teammitglied hinzufügen
            </Button>
          )}
          {/* Same affordance as the plan views: ordering lives behind one icon. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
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

      <Tabs defaultValue="list" className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden">
          <TabsList className="w-fit">
              <TabsTrigger value="list" data-testid="staff-tab-list">Mitarbeiterliste</TabsTrigger>
              <TabsTrigger value="qualifications" data-testid="staff-tab-qualifications">Qualifikationen</TabsTrigger>
              <TabsTrigger value="staffing" data-testid="staff-tab-staffing">Stellenplan</TabsTrigger>
          </TabsList>

          <TabsContent value="list" className="mt-0 min-h-0 flex-1 overflow-hidden">
              <div className="h-full overflow-y-auto pr-1">
                <div className="mb-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-surface p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="text-sm font-medium text-slate-900">Qualifikationsfilter</div>
                    <p className="text-sm text-slate-500">
                      Zeigt nur Teammitglieder mit mindestens einer der ausgewählten Qualifikationen.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:min-w-80 sm:max-w-md sm:items-end">
                    <Popover open={filterOpen} onOpenChange={setFilterOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={filterOpen}
                          className="w-full justify-between sm:w-80"
                          disabled={isQualificationDataLoading || activeQualifications.length === 0}
                        >
                          <span className="truncate text-left">
                            {isQualificationDataLoading
                              ? "Qualifikationen laden..."
                              : selectedQualificationIds.length > 0
                              ? `${selectedQualificationIds.length} Qualifikation${selectedQualificationIds.length === 1 ? '' : 'en'} gewählt`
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
                      <div className="flex w-full flex-wrap items-center gap-2 sm:justify-end">
                        {selectedQualificationIds.map((qualificationId) => {
                          const qualification = qualificationMap[qualificationId];
                          if (!qualification) return null;

                          return (
                            <button
                              key={qualificationId}
                              type="button"
                              onClick={() => { handleQualificationToggle(qualificationId); }}
                              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 transition-colors hover:bg-slate-100"
                            >
                              <span>{qualification.short_label || qualification.name}</span>
                              <X className="h-3 w-3" />
                            </button>
                          );
                        })}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-slate-500"
                          onClick={() => { setSelectedQualificationIds([]); }}
                        >
                          Filter zurücksetzen
                        </Button>
                        <span className="w-full text-[11px] text-slate-400 sm:text-right">
                          Sortierung kann nach dem Zurücksetzen des Filters per Drag-and-drop geändert werden.
                        </span>
                      </div>
                    )}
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
                ) : (
                  <DragDropContext onDragEnd={handleDragEnd}>
                      <Droppable droppableId="doctors-list" direction="vertical">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- react-beautiful-dnd children type mismatch */}
                          {(provided: any) => (
                               <div
                                   {...provided.droppableProps}
                                   ref={provided.innerRef}
                                   data-testid="staff-doctor-list"
                                   className="grid grid-cols-1 gap-4"
                               >
                                  {sortedDoctors.length === 0 && (
                                    <Card>
                                      <CardContent className="py-10 text-center text-sm text-slate-500">
                                        Keine Teammitglieder mit den ausgewählten Qualifikationen gefunden.
                                      </CardContent>
                                    </Card>
                                  )}
                                  {sortedDoctors.map((doctor, index) => (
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
                                                                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold shadow-sm"
                                                                  style={getRoleColor(doctor.role)}
                                                              >
                                                                  {doctor.initials || <User className="h-5 w-5 opacity-50" />}
                                                              </div>
                                                              <div className="flex-1">
                                                                   <h3 className="font-semibold text-slate-900" data-testid={`staff-doctor-name-${doctor.id}`}>{doctor.name}</h3>
                                                                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                                                      <Badge variant="secondary" className="text-xs font-normal">
                                                                          {doctor.role}
                                                                      </Badge>
                                                                      <DoctorQualificationBadges
                                                                          doctorId={doctor.id}
                                                                          qualificationMap={qualificationMap}
                                                                          allDoctorQualifications={doctorQualsByDoctor}
                                                                      />
                                                                  </div>
                                                              </div>
                                                          </div>
                                                          <div className="flex space-x-1">
                                                              {!isReadOnly && (
                                                              <>
                                                               <Button
                                                                   variant="ghost"
                                                                   size="icon"
                                                                   className="h-8 w-8 text-slate-400 hover:text-indigo-600"
                                                                   onClick={() => { handleEdit(doctor); }}
                                                                   title="Teammitglied bearbeiten"
                                                                   aria-label="Teammitglied bearbeiten"
                                                                   data-testid={`staff-doctor-edit-${doctor.id}`}
                                                               >
                                                                   <Pencil className="h-4 w-4" />
                                                               </Button>
                                                               <AlertDialog>
                                                                   <AlertDialogTrigger asChild>
                                                                       <Button
                                                                           variant="ghost"
                                                                           size="icon"
                                                                           className="h-8 w-8 text-slate-400 hover:text-red-600"
                                                                           data-testid={`staff-doctor-delete-${doctor.id}`}
                                                                       >
                                                                           <Trash2 className="h-4 w-4" />
                                                                       </Button>
                                                                   </AlertDialogTrigger>
                                                                  <AlertDialogContent>
                                                                      <AlertDialogHeader className="">
                                                                          <AlertDialogTitle>Sind Sie sicher?</AlertDialogTitle>
                                                                          <AlertDialogDescription>
                                                                              Diese Aktion kann nicht rückgängig gemacht werden.
                                                                          </AlertDialogDescription>
                                                                      </AlertDialogHeader>
                                                                      <AlertDialogFooter className="">
                                                                          <AlertDialogCancel>Abbrechen</AlertDialogCancel>
                                                                           <AlertDialogAction
                                                                               onClick={() => { deleteMutation.mutate(doctor.id); }}
                                                                               className="bg-red-600 hover:bg-red-700"
                                                                               data-testid={`staff-doctor-delete-confirm-${doctor.id}`}
                                                                           >
                                                                               Löschen
                                                                           </AlertDialogAction>
                                                                       </AlertDialogFooter>
                                                                  </AlertDialogContent>
                                                              </AlertDialog>
                                                              </>
                                                              )}
                                                          </div>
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
                )}
              </div>
          </TabsContent>

          <TabsContent value="qualifications" className="mt-0 min-h-0 flex-1 overflow-hidden">
              <QualificationOverview doctors={doctors} isReadOnly={isReadOnly} />
          </TabsContent>

          <TabsContent value="staffing" className="mt-0 min-h-0 flex-1 overflow-hidden">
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
    </div>
  );
}
