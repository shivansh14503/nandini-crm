'use client';

import React from 'react';
import { SaveActions } from '@/components/common/SaveActions';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';

/**
 * The Document Series page header (title, what the open tab does, and its Cancel / Save changes). Each tab saves on its
 * own, so each tab renders it with its own description and buttons.
 */
export function DocumentSeriesHeader({
    icon,
    description,
    dirty,
    saving,
    blockedReason,
    onCancel,
    onSave,
}: {
    icon: React.ReactNode;
    description: React.ReactNode;
    dirty: boolean;
    saving: boolean;
    /** Why Save is off although there are changes (fields to fix), or null. */
    blockedReason: string | null;
    onCancel: () => void;
    onSave: () => void;
}) {
    return (
        <AdminPageHeader
            icon={icon}
            title="Document Series"
            description={description}
            actions={
                <SaveActions
                    onCancel={onCancel}
                    cancelDisabled={!dirty}
                    onSave={onSave}
                    saving={saving}
                    saveDisabled={!dirty}
                    saveDisabledReason={dirty ? blockedReason : null}
                />
            }
        />
    );
}
