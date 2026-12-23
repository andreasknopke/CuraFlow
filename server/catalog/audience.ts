/**
 * Who can actually find and use a capability (ADR-0006).
 *
 * The assistant answers "where is this?" — which is only useful if the reader may
 * go there. Reporting the step-by-step path to a control the reader cannot see
 * wastes their time and makes the answer look broken. So every answer carries one
 * line: who this is for.
 *
 * Three audiences exist in this app, not two:
 *
 * - **admin** — `hasPermission()` returns false for anyone whose `role` is not
 *   `admin` (`server/utils/permissions.ts`), so *every* declared
 *   `requiredPermission` means "admins only". The Admin page is likewise behind
 *   `!isReadOnly`, which is `role === 'admin'` (`AuthProvider.tsx`).
 * - **rotation-admin** — rotations are administered per group
 *   (`rotation_admin_groups` in `server/utils/rotationGroups.ts`), so a user who
 *   is not an admin at all can assign springers in "their" group. Neither
 *   "Admin" nor "everyone" would be true.
 * - **everyone** — self-service and read-only things: own wishes, own absences,
 *   own profile, push, per-user view settings, exports, the rule check.
 *
 * `everyone` is never *derived*, only declared: "no `requiredPermission`" means
 * the route needs no permission, not that everyone can reach the control — the
 * plan pages additionally hide every mutation behind `isReadOnly`. The gate in
 * `scripts/catalog-check.mjs` therefore refuses any entry that is neither
 * derivable nor declared, so this list cannot silently drift into a wrong
 * "Alle Benutzer".
 */

export type AudienceKind = 'admin' | 'everyone' | 'rotation-admin';

export interface Audience {
    kind: AudienceKind;
    /** The sentence the panel shows. */
    label: string;
}

/**
 * German labels for the permission keys are read from `src/lib/permissions.ts`
 * by the generator (`permissionLabelReader` in `scripts/catalog-lib.mjs`), not
 * duplicated here: the settings screen and the assistant's answer have to call a
 * permission the same thing, and two literals in two compilation units (ADR-0001)
 * drift the moment one of them is reworded.
 */
export type PermissionLabel = (key: string) => string | null;

/**
 * Entries whose audience the catalog fields cannot answer.
 *
 * Only the two derivable cases are missing here: a declared permission and the
 * Admin page are both `role === 'admin'` by construction. Everything else is a
 * decision, and a decision that lives in code review rather than in a heuristic.
 *
 * Evidence for each group is noted where it is not obvious from the page.
 */
const DECLARED: Record<string, AudienceKind> = {
    /* ── Vacation: self-service ─────────────────────────────────────────────
     * `Vacation.tsx` narrows a read-only user to their own doctor row instead
     * of blocking the page, so every absence action is available to everyone. */
    'absence.create': 'everyone',
    'absence.cancel': 'everyone',
    // The Export/Print menu sits outside `!isReadOnly`; the route scopes a
    // non-admin to their own employee record and the positions they may see.
    'vacation.export': 'everyone',
    'vacation.central_absences': 'everyone',
    'vacation.read_central_entitlement': 'everyone',
    'vacation.read_entitlement': 'everyone',
    'vacation.tisoware_refresh': 'everyone',

    /* ── WishList: self-service ─────────────────────────────────────────────
     * "WishList is editable by all authenticated users, so we override
     * isReadOnly for this page" (src/pages/WishList.tsx). */
    'wish.create': 'everyone',
    'group.central_wishes_create': 'everyone',
    'group.central_wishes_list': 'everyone',

    /* ── Staff ──────────────────────────────────────────────────────────────
     * The list itself is for everyone; the employee dialog opens from the pencil,
     * which is inside `!isReadOnly` — so every certificate step is admin-only. */
    'staff.list': 'everyone',
    'staff.doctor_sort': 'everyone',
    'staff.central_employees': 'admin',
    'certificate.expiring': 'admin',
    'certificate.analyze': 'admin',
    'certificate.remind': 'admin',
    'certificate.check': 'admin',
    'certificate.list': 'admin',
    'certificate.download': 'admin',
    'certificate.delete': 'admin',
    'certificate.update': 'admin',

    /* ── Wochenplan ─────────────────────────────────────────────────────────
     * View preferences are per user and stored on the account; the rule check
     * and the export menu sit outside the `!isReadOnly` block, because both only
     * read. Rotation assignments and demands are per-group, not per role. */
    'schedule.conflict_check': 'everyone',
    'schedule.entries_read': 'everyone',
    'schedule.release_read': 'everyone',
    'schedule.view_switch': 'everyone',
    'schedule.time_display': 'everyone',
    'schedule.doctor_sort': 'everyone',
    'holiday.list': 'everyone',
    'workplace.visible_links': 'everyone',
    'rotation.visible': 'everyone',
    /* Personal read path: the backend resolves the employee from the JWT and
     * returns only his own rows, so every authenticated user may use it. */
    'rotation.my_assignments': 'everyone',
    'rotation.demand_list': 'everyone',
    'rotation.demand_create': 'rotation-admin',
    'rotation.demand_cancel': 'rotation-admin',
    'rotation.assignment_create': 'rotation-admin',
    'rotation.assignment_edit': 'rotation-admin',
    'rotation.assignment_delete': 'rotation-admin',
    'rotation.assignment_release': 'rotation-admin',
    /* The chip highlight is a read-only aid the sidebar offers to every role —
     * `6ca8988`/`44061de` deliberately opened it beyond admins. */
    'schedule.highlight_employee': 'everyone',

    /* ── Statistik ──────────────────────────────────────────────────────────
     * The sidebar link sits inside `!isReadOnly` (src/Layout.tsx), so the
     * Fehlzeiten report and its drill-down are admin-only even though the query
     * goes through the unguarded `/api/db`. */
    'statistics.absence_history': 'admin',

    /* ── Mitarbeiterplan / Dienstbesetzung ──────────────────────────────────
     * Same split as the Wochenplan: per-user view settings and the export menu
     * are open, the workplace dialog is behind `!isReadOnly`. */
    'staff_plan.doctor_sort': 'everyone',
    'staff_plan.view_options': 'everyone',
    'staff_plan.workplace_config': 'admin',
    'schedule.export_staff_plan': 'everyone',
    'schedule.staff_plan_period': 'everyone',
    'service_staffing.doctor_sort': 'everyone',
    'service_staffing.view_options': 'everyone',
    'service_staffing.workplace_config': 'admin',
    'service_staffing.export': 'everyone',
    'group.central_absences': 'everyone',
    'group.schedule': 'everyone',
    'group.visible_shifts': 'everyone',

    /* ── Anmeldung / Konto ──────────────────────────────────────────────────
     * Everything here is the reader's own account, so it is open to everyone —
     * and it is precisely the part a "nur Admins" claim would get wrong. */
    'auth.login': 'everyone',
    'auth.logout': 'everyone',
    'auth.change_password': 'everyone',
    'auth.setup_2fa': 'everyone',
    'auth.disable_2fa': 'everyone',
    'auth.verify_2fa_login': 'everyone',
    'auth.send_2fa_email_code': 'everyone',
    'auth.confirm_2fa_setup': 'everyone',
    'auth.force_change_password': 'everyone',
    'auth.trusted_devices': 'everyone',
    'auth.remove_trusted_device': 'everyone',
    'auth.view_profile': 'everyone',
    'auth.update_profile': 'everyone',
    'auth.read_personal_data': 'everyone',
    'auth.verify_session': 'everyone',
    'auth.my_tenants': 'everyone',
    'auth.activate_tenant': 'everyone',
    'auth.my_groups': 'everyone',
    'data.issue_report': 'everyone',
    'push.config': 'everyone',
    'push.subscribe': 'everyone',
    'push.unsubscribe': 'everyone',
    /* The header sun/moon control and the sidebar "Design wählen" entry are
     * personal preferences and sit outside every `!isReadOnly` block. */
    'theme.select': 'everyone',

    /* ── Mein Dashboard ─────────────────────────────────────────────────────
     * The task list, the absence requests and the per-employee switches are all
     * inside `isAdmin` (src/pages/MyDashboard.tsx). */
    'absence_request.list': 'admin',
    'absence_request.mark_viewed': 'admin',
    'dashboard.notifications_ack': 'admin',
    'dashboard.email_alerts': 'admin',

    /* ── Verbund ────────────────────────────────────────────────────────────
     * Both only appear inside the pool-shift dialog, which the Dienstbesetzung
     * opens from a cell the reader may write to. */
    'group.shared_workplace_quotas': 'admin',
    'group.eligible_staff': 'admin',
};

const LABELS: Record<AudienceKind, string> = {
    admin: 'Nur Admins',
    everyone: 'Alle angemeldeten Benutzer',
    'rotation-admin': 'Rotations-Admin des Verbunds oder Admin',
};

/**
 * The parenthetical in a permission label is context for the settings screen,
 * not something a reader needs in a one-line answer: "Dienstplan bearbeiten
 * (tenant-eigene Schichten)" reads as noise in an answer about colours.
 */
function shortPermissionLabel(permission: string, labelOf: PermissionLabel): string {
    const label = labelOf(permission) ?? permission;
    return label.replace(/\s*\([^)]*\)\s*$/, '');
}

/**
 * Resolves an entry to the audience it serves, or null when nothing is known.
 *
 * Null is a real answer, not a failure: the gate rejects it, so it can only be
 * seen while a new entry is being authored.
 */
export function audienceOf(
    capability: { id: string; ui: string | null; requiredPermission?: string },
    labelOf: PermissionLabel,
): Audience | null {
    const declared = DECLARED[capability.id];
    if (declared) return { kind: declared, label: LABELS[declared] };

    if (capability.requiredPermission) {
        return {
            kind: 'admin',
            // Every permission key requires the admin role, so the honest
            // statement is "admins, and among them those allowed this".
            label: `${LABELS.admin} mit der Berechtigung „${shortPermissionLabel(capability.requiredPermission, labelOf)}“`,
        };
    }

    // The Admin page is behind `!isReadOnly` (= role admin) in the sidebar, so
    // nothing on it can be found by a non-admin.
    if (capability.ui === 'Admin') return { kind: 'admin', label: LABELS.admin };

    return null;
}

/** Ids with a hand-made decision. The gate uses this to demand complete coverage. */
export const declaredAudienceIds = Object.keys(DECLARED);
