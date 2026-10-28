import { Download, FileText, Loader2, Printer, Settings2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ExportSettingsDialog from './ExportSettingsDialog';

interface ExportPrintMenuProps {
    /** Runs the Excel export; the menu shows a spinner while it is pending. */
    onExportExcel: () => void | Promise<void>;
    /** Runs the PDF export (drawn from the data, not a screenshot). */
    onExportPdf: () => void | Promise<void>;
    /** Runs the print action (usually window.print()). */
    onPrint: () => void;
    isExporting?: boolean;
    /** Prefix for the data-testids, e.g. 'schedule' or 'service-staffing'. */
    testIdPrefix: string;
    /** Button label; hidden on small screens. */
    label?: string;
    /** Adds the Mitarbeiterplan cell-label section to the settings dialog. */
    showStaffPlanLabels?: boolean;
}

/**
 * Shared "Exportieren/Drucken" menu for the Wochenplan and the Dienstbesetzung.
 *
 * Excel export, printing and the (tenant-wide) export settings live in one
 * dropdown so both plan views offer the same actions in the same place.
 */
export default function ExportPrintMenu({
    onExportExcel,
    onExportPdf,
    onPrint,
    isExporting = false,
    testIdPrefix,
    label = 'Exportieren/Drucken',
    showStaffPlanLabels = false,
}: ExportPrintMenuProps) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={isExporting}
                    title={label}
                    className="h-9 gap-2"
                    data-testid={`${testIdPrefix}-export`}
                >
                    {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span className="hidden sm:inline">{label}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Export &amp; Druck</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    onClick={() => { void onExportExcel(); }}
                    data-testid={`${testIdPrefix}-export-excel`}
                >
                    <Download className="w-4 h-4 mr-2 text-slate-500" />
                    Nach Excel exportieren
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => { void onExportPdf(); }}
                    data-testid={`${testIdPrefix}-export-pdf`}
                >
                    <FileText className="w-4 h-4 mr-2 text-slate-500" />
                    Als PDF exportieren
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={onPrint}
                    data-testid={`${testIdPrefix}-print`}
                >
                    <Printer className="w-4 h-4 mr-2 text-slate-500" />
                    Drucken
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <ExportSettingsDialog
                    showStaffPlanLabels={showStaffPlanLabels}
                    trigger={
                        <DropdownMenuItem
                            onSelect={(e) => { e.preventDefault(); }}
                            data-testid={`${testIdPrefix}-export-settings`}
                        >
                            <Settings2 className="w-4 h-4 mr-2 text-slate-500" />
                            Einstellungen
                        </DropdownMenuItem>
                    }
                />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
