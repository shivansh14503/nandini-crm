'use client';

import React from 'react';
import { Alert, Box } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useBuilder, useBuilderEnv, type PanelTab } from '../state/builderState';
import { ContentsTab } from './ContentsTab';
import { LayersTab } from './LayersTab';
import { StylingTab, type TemplateMeta } from './StylingTab';

/**
 * Left sidebar: "Contents" (what to add), "Layers" (the page as an outline) and "Styling" (settings of the selection).
 * Selecting an item opens Styling, unless Layers is open: the outline stays while items are picked from it.
 */
export function LeftPanel(props: { meta: TemplateMeta; onMetaChange: (patch: Partial<TemplateMeta>) => void; isNew: boolean; isCurrentDefault: boolean }) {
    const { panelTab, setPanelTab } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const tabs: { key: PanelTab; label: string }[] = [
        { key: 'contents', label: 'Contents' },
        { key: 'layers', label: 'Layers' },
        { key: 'styling', label: 'Styling' },
    ];
    return (
        <Box
            component="aside"
            aria-label="Template builder panel"
            sx={{
                width: { xs: '100%', md: 380 },
                // Stacked above the canvas (below `md`): a fixed height with its own scroll, so the canvas stays reachable.
                height: { xs: 'min(560px, 70vh)', md: 'auto' },
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
                borderRight: { md: '1px solid var(--crm-slate-200)' },
                borderBottom: { xs: '1px solid var(--crm-slate-200)', md: 'none' },
                backgroundColor: 'var(--mui-palette-background-paper)',
            }}
        >
            <Box role="tablist" aria-label="Panel" sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                {tabs.map((t) => {
                    const active = panelTab === t.key;
                    return (
                        <Box
                            key={t.key}
                            role="tab"
                            tabIndex={0}
                            aria-selected={active}
                            onClick={() => setPanelTab(t.key)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setPanelTab(t.key);
                                }
                            }}
                            sx={{
                                textAlign: 'center',
                                py: 1.5,
                                cursor: 'pointer',
                                fontSize: '0.9rem',
                                fontWeight: active ? 700 : 500,
                                color: active ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                                borderBottom: `2px solid ${active ? 'var(--crm-blue-700)' : 'transparent'}`,
                                mb: '-1px',
                                '&:hover': { color: 'var(--crm-slate-900)' },
                            }}
                        >
                            {t.label}
                        </Box>
                    );
                })}
            </Box>
            {readOnly && (
                <Alert severity="info" icon={<LockOutlinedIcon sx={{ fontSize: 18 }} />} sx={{ borderRadius: 0, py: 0.25, fontSize: '0.76rem', alignItems: 'center' }}>
                    Built-in template: settings are read-only. Click <strong>Duplicate to edit</strong> (top right) to change it.
                </Alert>
            )}
            {panelTab === 'contents' ? <ContentsTab /> : panelTab === 'layers' ? <LayersTab /> : <StylingTab {...props} />}
        </Box>
    );
}
