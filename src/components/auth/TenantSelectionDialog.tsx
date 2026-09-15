import { useState, useEffect, useMemo } from 'react';
import { api } from '@/api/client';
import { saveDbToken, enableDbToken, getActiveTokenId } from '@/components/dbTokenStorage';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Loader2, Building2, Search } from 'lucide-react';
import type { TenantWithStatus } from '@/types/master';

interface TenantSelectionDialogProps {
    open: boolean;
    onComplete: () => void;
    onClose?: () => void;
    tenants?: TenantWithStatus[];
    hasFullAccess?: boolean;
}

export default function TenantSelectionDialog({ open, onComplete, onClose, tenants = [], hasFullAccess = false }: TenantSelectionDialogProps) {
    const [isActivating, setIsActivating] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');

    const lastActiveTokenId = useMemo(() => getActiveTokenId(), [tenants]);

    // Alphabetical order so the list stays navigable as the number of tenants grows.
    // "last active" no longer influences the order — it is only surfaced via a badge.
    const sortedTenants = useMemo(
        () => [...tenants].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de', { sensitivity: 'base' })),
        [tenants],
    );

    // Free-text filter across the identifying fields shown on the tenant card.
    const filteredTenants = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) return sortedTenants;
        return sortedTenants.filter((tenant) =>
            [tenant.name, tenant.description, tenant.host, tenant.db_name]
                .some((field) => (field || '').toLowerCase().includes(query)),
        );
    }, [sortedTenants, search]);

    const handleOpenChange = (isOpen: boolean) => {
        if (isOpen) return;
        setSearch('');
        onClose?.();
    };

    useEffect(() => {
        if (open && tenants.length === 1 && !hasFullAccess) {
            handleActivateTenant(tenants[0].id);
        }
    }, [open, tenants, hasFullAccess]);

    const handleActivateTenant = async (tokenId: string) => {
        setIsActivating(true);
        setSelectedId(tokenId);
        setError('');
        
        try {
            const result = await api.activateTenant(tokenId) as { token?: string };
            
            if (result && result.token) {
                await saveDbToken(result.token);
                await enableDbToken();
                
                localStorage.setItem('active_token_id', tokenId);
                
                onComplete();
                
                setTimeout(() => { window.location.reload(); }, 500);
            } else {
                throw new Error('Token-Aktivierung fehlgeschlagen');
            }
        } catch (err: unknown) {
            console.error('Tenant activation failed:', err);
            setError(err instanceof Error ? err.message : 'Aktivierung fehlgeschlagen');
            setIsActivating(false);
            setSelectedId(null);
        }
    };

    const handleUseDefaultDatabase = async () => {
        setIsActivating(true);
        setSelectedId('default');
        
        try {
            localStorage.setItem('db_token_enabled', 'false');
            localStorage.removeItem('active_token_id');
            
            onComplete();
            
            setTimeout(() => { window.location.reload(); }, 500);
        } catch (err: unknown) {
            console.error('Deactivation failed:', err);
            setError(err instanceof Error ? err.message : 'Deaktivierung fehlgeschlagen');
            setIsActivating(false);
            setSelectedId(null);
        }
    };

    if (open && tenants.length === 1 && !hasFullAccess) {
        return (
            <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) { onClose?.(); } }}>
                <DialogContent className="sm:max-w-md" data-testid="tenant-selection-dialog">
                    <div className="flex flex-col items-center justify-center py-8" data-testid="tenant-selection-auto-activating">
                        <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mb-4" />
                        <p className="text-slate-600">Mandant wird aktiviert...</p>
                        <p className="text-sm text-slate-500 mt-2">{tenants[0]?.name}</p>
                    </div>
                </DialogContent>
            </Dialog>
        );
    }

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-lg" data-testid="tenant-selection-dialog">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Building2 className="w-5 h-5 text-indigo-600" />
                        Mandanten-Auswahl
                    </DialogTitle>
                    <DialogDescription>
                        Wählen Sie den Mandanten, mit dem Sie arbeiten möchten
                    </DialogDescription>
                </DialogHeader>

                {error && (
                    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                        {error}
                    </div>
                )}

                {tenants.length > 0 && (
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Mandant suchen…"
                            className="pl-9"
                            autoComplete="off"
                            data-testid="tenant-selection-search"
                        />
                    </div>
                )}

                <div className="space-y-3 max-h-80 overflow-y-auto py-2">
                    {filteredTenants.map((tenant: TenantWithStatus) => {
                        const wasLastActive = String(tenant.id) === String(lastActiveTokenId);
                        return (
                        <Card 
                            key={tenant.id}
                            data-testid={`tenant-card-${tenant.id}`}
                            className={`p-4 cursor-pointer transition-all hover:border-indigo-300 hover:shadow-sm ${
                                selectedId === tenant.id ? 'border-indigo-500 bg-indigo-50' : ''
                            } ${wasLastActive ? 'border-indigo-300' : ''}`}
                            onClick={() => !isActivating && handleActivateTenant(tenant.id)}>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-lg bg-indigo-100 flex items-center justify-center">
                                        <Building2 className="w-5 h-5 text-indigo-600" />
                                    </div>
                                    <div>
                                        <p className="font-medium text-slate-900">{tenant.name}</p>
                                        {tenant.description && (
                                            <p className="text-sm text-slate-500">{tenant.description}</p>
                                        )}
                                        <p className="text-xs text-slate-400">{tenant.host}/{tenant.db_name}</p>
                                    </div>
                                </div>
                                {isActivating && selectedId === tenant.id ? (
                                    <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                                ) : wasLastActive ? (
                                    <Badge className="bg-green-100 text-green-800">Zuletzt aktiv</Badge>
                                ) : tenant.is_active ? (
                                    <Badge className="bg-blue-100 text-blue-800">Aktiv</Badge>
                                ) : null}
                            </div>
                        </Card>
                    );
                    })}

                    {tenants.length > 0 && filteredTenants.length === 0 && (
                        <div className="text-center py-8 text-slate-500">
                            <Search className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                            <p>Keine Mandanten gefunden</p>
                            <p className="text-sm">Kein Treffer für „{search.trim()}“</p>
                        </div>
                    )}

                    {tenants.length === 0 && !hasFullAccess && (
                        <div className="text-center py-8 text-slate-500">
                            <Building2 className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                            <p>Keine Mandanten verfügbar</p>
                            <p className="text-sm">Bitte kontaktieren Sie Ihren Administrator</p>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
