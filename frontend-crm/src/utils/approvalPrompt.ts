import type { ApprovalModule } from '@/types/approval.types';
import { isApprovalModule } from '@/types/approval.types';

/** A record that was just saved, for the app-wide Send for approval dialog (`SavedRecordApproval`, CRM-679). */
export interface SavedForApproval {
    module: ApprovalModule;
    recordId: string;
}

type Listener = (saved: SavedForApproval) => void;
const listeners = new Set<Listener>();

/** After a record form saved: when the saved values need approval, the dialog asks to send it or to change it. */
export function askForApproval(module: string, recordId: string | null | undefined): void {
    if (!recordId || !isApprovalModule(module)) return;
    listeners.forEach((listener) => listener({ module, recordId }));
}

export function onAskForApproval(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
