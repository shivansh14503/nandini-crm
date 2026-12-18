'use client';

import React, { createContext, useContext } from 'react';

/**
 * Records a user can't edit are view-only (CRM-489): when the role's Edit doesn't reach the record shown (Edit None,
 * or Own / Group and it's someone else's), its drawer and page show what it holds but no action on it: no Edit, Send
 * email, PDF, Create Quote, development project or activity from it (Create Sub-opportunity follows the role's own
 * Sub-opportunities rights, CRM-639). The drawer (EntityDetailDrawer),
 * the record page (CommonFormLayout's view) and its workspace (RecordWorkspace) say so here; the action buttons read
 * it and render nothing. The API refuses the same actions, so this only keeps buttons that would fail out of sight.
 */
const RecordEditableContext = createContext(true);

/** Marks what is inside as the actions of a record the user may (`editable`) or may not edit. */
export function RecordEditableProvider({ editable, children }: { editable: boolean; children: React.ReactNode }) {
    return <RecordEditableContext.Provider value={editable}>{children}</RecordEditableContext.Provider>;
}

/** Whether the record whose drawer / page this is in may be edited (true outside any record). */
export function useRecordEditable(): boolean {
    return useContext(RecordEditableContext);
}
