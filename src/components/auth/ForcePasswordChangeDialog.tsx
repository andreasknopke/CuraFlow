import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { api } from "@/api/client";
import { validatePasswordPolicy } from '@/utils/passwordPolicy';
import { AlertTriangle } from "lucide-react";

interface ForcePasswordChangeDialogProps {
  isOpen: boolean;
  onPasswordChanged: () => void;
}

export default function ForcePasswordChangeDialog({ isOpen, onPasswordChanged }: ForcePasswordChangeDialogProps) {
  const { toast } = useToast();
  const [isChanging, setIsChanging] = useState(false);
  const [form, setForm] = useState({
    newPassword: '',
    confirmPassword: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (form.newPassword !== form.confirmPassword) {
      toast({
        title: "Fehler",
        description: "Die neuen Passwörter stimmen nicht überein",
        variant: "destructive"
      });
      return;
    }

    const policyResult = validatePasswordPolicy(form.newPassword);
    if (!policyResult.valid) {
      toast({
        title: "Fehler",
        description: policyResult.errors[0].message,
        variant: "destructive"
      });
      return;
    }

    setIsChanging(true);
    try {
      await api.forceChangePassword(form.newPassword);
      
      toast({
        title: "Erfolg",
        description: "Ihr Passwort wurde erfolgreich geändert"
      });
      
      onPasswordChanged();
    } catch (error) {
      toast({
        title: "Fehler",
        description: (error as Error).message || "Passwort konnte nicht geändert werden",
        variant: "destructive"
      });
    } finally {
      setIsChanging(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent 
        data-testid="force-password-dialog"
        className="sm:max-w-[500px]" 
        onInteractOutside={(e) => { e.preventDefault(); }}
        onEscapeKeyDown={(e) => { e.preventDefault(); }}
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-100 rounded-full">
              <AlertTriangle className="h-6 w-6 text-amber-600" />
            </div>
            <div>
              <DialogTitle>Passwort ändern erforderlich</DialogTitle>
              <DialogDescription>
                Sie verwenden das Standard-Passwort. Bitte ändern Sie es aus Sicherheitsgründen.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-4">
          <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-sm text-amber-800">
            <strong>Wichtig:</strong> Das Passwort muss mindestens 12 Zeichen lang sein und Groß-/Kleinbuchstaben, eine Zahl sowie ein Sonderzeichen enthalten.
          </div>
          
          <div>
            <Label htmlFor="newPassword">Neues Passwort</Label>
            <Input
              data-testid="force-password-new"
              id="newPassword"
              type="password"
              value={form.newPassword}
              onChange={(e) => { setForm({ ...form, newPassword: e.target.value }); }}
              required
              minLength={12}
              disabled={isChanging}
              placeholder="Mindestens 12 Zeichen"
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="confirmPassword">Neues Passwort bestätigen</Label>
            <Input
              data-testid="force-password-confirm"
              id="confirmPassword"
              type="password"
              value={form.confirmPassword}
              onChange={(e) => { setForm({ ...form, confirmPassword: e.target.value }); }}
              required
              minLength={12}
              disabled={isChanging}
              placeholder="Passwort wiederholen"
            />
          </div>
          <div className="flex justify-end pt-2">
            <Button
              data-testid="force-password-submit"
              type="submit"
              disabled={isChanging}
              className="w-full sm:w-auto"
            >
              {isChanging ? 'Wird geändert...' : 'Passwort ändern'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
