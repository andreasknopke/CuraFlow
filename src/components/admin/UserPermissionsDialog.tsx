import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  USER_PERMISSION_KEYS,
  USER_PERMISSION_LABELS,
  hasPermission,
  hasUserPermission,
  isOptInPermissionKey,
  type UserPermissionKey,
} from '@/lib/permissions';
import { Loader2, ShieldAlert } from 'lucide-react';

interface UserPermissionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: {
    id: string;
    email: string;
    full_name?: string;
    role: string;
    permissions?: Record<string, boolean> | null;
    is_super_admin?: boolean;
  } | null;
  currentUser: {
    id: string;
    email: string;
    role: string;
    permissions?: Record<string, boolean> | null;
    is_super_admin?: boolean;
  } | null;
}

export default function UserPermissionsDialog({ open, onOpenChange, user, currentUser }: UserPermissionsDialogProps) {
  const queryClient = useQueryClient();
  const [localPerms, setLocalPerms] = useState<Record<string, boolean>>({});
  const [hasChanges, setHasChanges] = useState(false);

  const canEdit = currentUser?.role === 'admin'
    && hasPermission(currentUser, 'can_manage_users')
    && !user?.is_super_admin;

  const isAdminTarget = user?.role === 'admin';
  const permissionKeys: readonly string[] = isAdminTarget ? PERMISSION_KEYS : USER_PERMISSION_KEYS;
  const permissionLabels: Record<string, string> = isAdminTarget
    ? PERMISSION_LABELS
    : USER_PERMISSION_LABELS;

  useEffect(() => {
    if (user) {
      const perms: Record<string, boolean> = {};
      for (const key of permissionKeys) {
        if (isAdminTarget) {
          // A restricted granter may not grant a capability they lack (F3):
          // force such keys unchecked up front, matching the backend clamp.
          const granterLacks = currentUser
            ? !hasPermission(currentUser, key as typeof PERMISSION_KEYS[number])
            : false;
          if (isOptInPermissionKey(key)) {
            perms[key] = !granterLacks && user.permissions?.[key] === true;
          } else if (granterLacks || user.permissions?.[key] === false) {
            perms[key] = false;
          } else {
            perms[key] = true;
          }
        } else {
          // Effective value, so a default-on right shows as granted until an
          // admin explicitly revokes it.
          perms[key] = hasUserPermission(user, key as UserPermissionKey);
        }
      }
      setLocalPerms(perms);
      setHasChanges(false);
    }
  }, [user, currentUser, permissionKeys, isAdminTarget]);

  function togglePermission(key: string) {
    setLocalPerms((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      setHasChanges(true);
      return next;
    });
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!user) return;
      const permissions = isAdminTarget
        ? localPerms
        // Keep unrelated keys on the account (e.g. future user rights).
        : { ...(user.permissions ?? {}), ...localPerms };
      await api.updateUser(user.id, { permissions });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      onOpenChange(false);
    },
    onError: (err: Error) => {
      alert('Fehler beim Speichern: ' + err.message);
    },
  });

  if (!user) return null;

  const isSuperAdmin = user.is_super_admin;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isAdminTarget ? 'Admin-Rechte bearbeiten' : 'Rechte bearbeiten'}</DialogTitle>
          <DialogDescription>
            {user.full_name || user.email}
            {isSuperAdmin && (
              <span className="ml-2 inline-flex items-center gap-1 text-amber-600 font-medium">
                <ShieldAlert className="w-4 h-4" />
                Super-Admin (nicht einschränkbar)
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <p className="text-sm text-slate-500">
            {isAdminTarget
              ? 'Wählen Sie aus, welche Bereiche dieser Administrator bearbeiten darf. Nicht gesetzte Berechtigungen sind deaktiviert.'
              : 'Wählen Sie aus, welche Dienste dieser Benutzer sehen darf.'}
          </p>

          {permissionKeys.map((key) => {
            // Disable checkboxes for permissions the granter themselves lack
            // (F3). The backend clamp is authoritative; this is UX guidance so
            // a restricted granter cannot even offer capabilities they lack.
            const granterLacks = isAdminTarget && currentUser
              ? !hasPermission(currentUser, key as typeof PERMISSION_KEYS[number])
              : false;
            const checked = isAdminTarget
              ? localPerms[key] !== false
              : localPerms[key] === true;
            const disabled = !canEdit || isSuperAdmin || granterLacks;

            return (
              <div key={key} className="flex items-start gap-3">
                <Checkbox
                  id={key}
                  data-testid={`user-permission-${key}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={() => { togglePermission(key); }}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label
                    htmlFor={key}
                    className={`text-sm font-medium leading-none ${disabled ? 'text-slate-400' : ''} ${checked ? '' : 'text-slate-400'}`}
                  >
                    {permissionLabels[key]}
                  </Label>
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => { onOpenChange(false); }}
          >
            Abbrechen
          </Button>
          <Button
            onClick={() => { saveMutation.mutate(); }}
            disabled={!canEdit || !hasChanges || saveMutation.isPending}
          >
            {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Speichern
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
