import { useState, useCallback } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import UserManagement from '@/components/admin/UserManagement';
import DatabaseManagement from '@/components/admin/DatabaseManagement';
import SystemLogs from '@/components/admin/SystemLogs';
import AdminSettings from '@/components/admin/AdminSettings';
import ConnectionDiagnostics from '@/components/admin/ConnectionDiagnostics';
import TenantGroupManagement from '@/components/admin/TenantGroupManagement';
import WorkplaceLinkManagement from '@/components/admin/WorkplaceLinkManagement';
import { ShieldCheck } from 'lucide-react';
import { useViewStateBridge } from '@/hooks/useViewState';
import type { AdminViewState } from '@/types/viewPreferences';

export default function AdminPage() {
    const { user, isAuthenticated } = useAuth();
    const [activeTab, setActiveTab] = useState('users');

    // Remember the last opened tab for this user.
    const seedAdminView = useCallback((stored: AdminViewState) => {
        if (stored.tab) setActiveTab(stored.tab);
    }, []);
    useViewStateBridge<AdminViewState>('admin', { tab: 'users' }, { tab: activeTab }, seedAdminView);

    if (!isAuthenticated) return <div>Bitte anmelden.</div>;
    if (user?.role !== 'admin') {
        return (
            <div className="p-8 text-center text-red-600" data-testid="admin-access-denied">
                Zugriff verweigert. Nur für Administratoren.
            </div>
        );
    }

    // Connection diagnostics expose the deployment's proxy topology, so they are
    // limited to super-admins — the server enforces the same rule.
    const isSuperAdmin = user.is_super_admin === true;

    return (
        <div className="w-full py-8" data-testid="admin-page">
            <div className="mb-8 flex items-center gap-3">
                <div className="p-3 bg-indigo-600 rounded-lg shadow-lg">
                    <ShieldCheck className="w-8 h-8 text-white" />
                </div>
                <div>
                    <h1 className="text-3xl font-bold text-slate-900">Adminbereich</h1>
                    <p className="text-slate-500">Systemverwaltung und Wartung</p>
                </div>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
                <div className="overflow-x-auto pb-1">
                    <TabsList className={isSuperAdmin ? 'grid w-full grid-cols-7 min-w-[700px]' : 'grid w-full grid-cols-6 min-w-[600px]'}>
                    <TabsTrigger value="users" data-testid="admin-tab-users">Benutzer & Rollen</TabsTrigger>
                    <TabsTrigger value="groups" data-testid="admin-tab-groups">Verbünde</TabsTrigger>
                    <TabsTrigger value="workplace-links" data-testid="admin-tab-workplace-links">Arbeitsplatz-Links</TabsTrigger>
                    <TabsTrigger value="settings" data-testid="admin-tab-settings">Einstellungen</TabsTrigger>
                    <TabsTrigger value="database" data-testid="admin-tab-database">Datenbank</TabsTrigger>
                    {isSuperAdmin && (
                        <TabsTrigger value="diagnostics" data-testid="admin-tab-diagnostics">Diagnose</TabsTrigger>
                    )}
                    <TabsTrigger value="logs" data-testid="admin-tab-logs">Logs</TabsTrigger>
                </TabsList></div>

                <TabsContent value="users">
                    {activeTab === 'users' && <UserManagement />}
                </TabsContent>

                <TabsContent value="groups">
                    {activeTab === 'groups' && <TenantGroupManagement />}
                </TabsContent>

                <TabsContent value="workplace-links">
                    {activeTab === 'workplace-links' && <WorkplaceLinkManagement />}
                </TabsContent>

                <TabsContent value="settings">
                    {activeTab === 'settings' && <AdminSettings />}
                </TabsContent>

                <TabsContent value="database">
                    {activeTab === 'database' && <DatabaseManagement />}
                </TabsContent>

                <TabsContent value="diagnostics">
                    {activeTab === 'diagnostics' && isSuperAdmin && <ConnectionDiagnostics />}
                </TabsContent>

                <TabsContent value="logs">
                    {activeTab === 'logs' && <SystemLogs />}
                </TabsContent>
            </Tabs>
        </div>
    );
}
