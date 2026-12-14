'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { AppToast } from './AppToast';
import { useSaveFlash, type SaveFlash } from '@/utils/saveFlash';

/**
 * The "saved" toast of a record saved by a user whose role hides the module's list (CRM-492): the form goes on to the
 * record's own page instead of the list, and this (mounted once, in the root layout) shows the toast there.
 */
export function RecordPageSaveFlash() {
    const pathname = usePathname();
    const [flash, setFlash] = useState<SaveFlash | null>(null);
    useSaveFlash(pathname, setFlash, { recordPage: true });
    return <AppToast open={Boolean(flash)} message={flash?.message ?? ''} severity={flash?.severity} onClose={() => setFlash(null)} />;
}
