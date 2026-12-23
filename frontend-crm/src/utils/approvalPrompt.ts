import type { ApprovalModule } from '@/types/approval.types';
import { isApprovalModule } from '@/types/approval.types';

/** A record that was just saved, for the app-wide Send for approval dialog (`SavedRecordApproval`, CRM-679). */
export interface SavedForApproval {
    module: ApprovalModule;
    recordId: string;
    /** On from the form to where a save goes: called once there is nothing (left) to ask. */
    leave: () => void;
}

type Listener = (saved: SavedForApproval) => void;
const listeners = new Set<Listener>();

/**
 * After a record form saved, before it leaves its screen: when the saved values need approval, the dialog opens over the
 * form and asks to send the record or to change it; otherwise `leave` runs at once. Never for an opportunity: it is asked
 * about only when it is closed as won, before that save (`OpportunityForm`, CRM-683).
 */
export function askForApproval(module: string, recordId: string | null | undefined, leave: () => void): void {
    if (!recordId || !isApprovalModule(module) || module === 'opportunities' || listeners.size === 0) {
        leave();
        return;
    }
    listeners.forEach((listener) => listener({ module, recordId, leave }));
}

export function onAskForApproval(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
