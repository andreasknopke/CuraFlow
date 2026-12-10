/**
 * The German label of a page key (ADR-0006).
 *
 * The catalog stores a stable page key (`Schedule`, `Vacation`, …) because that
 * is what `pages.config.ts` declares and what `catalog:check` can verify. What
 * the user reads is a German nav label, and for three pages that label is
 * tenant-configurable — `Abwesenheiten`, `Dienste` and `Rotationen` can be
 * renamed per tenant through the section config.
 *
 * So the label cannot live in the catalog: it would be wrong for any tenant that
 * renamed a section. It is resolved here instead, from the same source the
 * sidebar reads, which keeps the assistant's answer and the sidebar from
 * disagreeing about what a page is called.
 */

import { useSectionConfig } from '@/components/settings/SectionConfigDialog';

/** Labels for pages whose name is fixed. */
const FIXED_LABELS: Record<string, string> = {
    Home: 'Start',
    MyDashboard: 'Mein Dashboard',
    Schedule: 'Wochenplan',
    StaffPlan: 'Mitarbeiterplan',
    Staff: 'Team',
    WishList: 'Wunschkiste',
    Statistics: 'Statistik',
    Help: 'Hilfe',
    Admin: 'Adminbereich',
    DataImport: 'Datenimport',
    AuthLogin: 'Anmeldung',
};

/**
 * Pages whose nav label is a renamed section. The sidebar shows the section
 * name when it differs from the default, and the page name otherwise.
 */
const SECTION_LABELS: Record<string, { section: string; pageName: string }> = {
    ServiceStaffing: { section: 'Dienste', pageName: 'Dienstbesetzung' },
    Vacation: { section: 'Abwesenheiten', pageName: 'Abwesenheiten' },
    Training: { section: 'Rotationen', pageName: 'Rotationsplaner' },
};

export function usePageLabel(): (pageKey: string | null | undefined) => string | null {
    const { getSectionName } = useSectionConfig();

    return (pageKey) => {
        if (!pageKey) return null;

        const fixed = FIXED_LABELS[pageKey];
        if (fixed) return fixed;

        const sectioned = SECTION_LABELS[pageKey];
        if (sectioned) {
            const renamed = getSectionName(sectioned.section);
            return renamed === sectioned.section ? sectioned.pageName : renamed;
        }

        // An unknown key is not worth inventing a label for; showing the raw key
        // would leak an internal identifier, which is the bug this hook exists
        // to prevent.
        return null;
    };
}
