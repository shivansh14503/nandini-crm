'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Box } from '@mui/material';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import { PillTabs } from '@/components/settings/form-customization/builderUi';
import { FileNamesPanel } from './FileNamesPanel';
import { NumberingPanel } from './NumberingPanel';

export type DocumentSeriesTab = 'numbering' | 'file-names';

const isTab = (v: string | null): v is DocumentSeriesTab => v === 'numbering' || v === 'file-names';

/** Follows `?tab=` on load and on later navigations to it. Renders nothing; it reads useSearchParams. */
function TabListener({ onTab }: { onTab: (tab: DocumentSeriesTab) => void }) {
    const tab = useSearchParams().get('tab');
    useEffect(() => {
        if (isTab(tab)) onTab(tab);
    }, [tab, onTab]);
    return null;
}

/**
 * Admin › Document Series: Numbering (record numbers from prefixes, financial year and a running number) and File names
 * (the name each document's file is saved under, CRM-572; `?tab=file-names`). Each tab saves on its own; a tab stays
 * mounted after its first visit, so switching keeps unsaved edits (the tab shows the unsaved dot).
 */
export function DocumentSeriesView() {
    const router = useRouter();
    const pathname = usePathname();
    const [tab, setTab] = useState<DocumentSeriesTab>('numbering');
    const [fileNamesLoaded, setFileNamesLoaded] = useState(false);
    const [numberingDirty, setNumberingDirty] = useState(false);
    const [fileNamesDirty, setFileNamesDirty] = useState(false);

    const show = useCallback((next: DocumentSeriesTab) => {
        setTab(next);
        if (next === 'file-names') setFileNamesLoaded(true);
    }, []);
    const choose = useCallback(
        (next: DocumentSeriesTab) => {
            show(next);
            router.replace(next === 'numbering' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
        },
        [pathname, router, show],
    );

    const tabs = (
        <PillTabs<DocumentSeriesTab>
            items={[
                { key: 'numbering', label: 'Numbering', icon: <FormatListNumberedOutlinedIcon sx={{ fontSize: 18 }} />, hasUnsaved: numberingDirty, unsavedTooltip: 'Unsaved changes' },
                { key: 'file-names', label: 'File names', icon: <InsertDriveFileOutlinedIcon sx={{ fontSize: 18 }} />, hasUnsaved: fileNamesDirty, unsavedTooltip: 'Unsaved changes' },
            ]}
            value={tab}
            onChange={choose}
        />
    );

    return (
        <>
            <Suspense fallback={null}>
                <TabListener onTab={show} />
            </Suspense>
            <Box sx={{ display: tab === 'numbering' ? 'block' : 'none', minWidth: 0 }}>
                <NumberingPanel tabs={tabs} onDirtyChange={setNumberingDirty} />
            </Box>
            {fileNamesLoaded && (
                <Box sx={{ display: tab === 'file-names' ? 'block' : 'none', minWidth: 0 }}>
                    <FileNamesPanel tabs={tabs} onDirtyChange={setFileNamesDirty} />
                </Box>
            )}
        </>
    );
}
