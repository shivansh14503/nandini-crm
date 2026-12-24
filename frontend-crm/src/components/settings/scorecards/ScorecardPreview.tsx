'use client';

import React, { useMemo, useState } from 'react';
import NextLink from 'next/link';
import { Box, Typography } from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { StatusSummaryCards, StatusSummaryCardsSkeleton, type StatusSummaryItem } from '@/components/common/StatusSummaryCards';
import { SCORECARD_MODULES, scorecardAmountsOf } from '@/components/common/scorecard/scorecardModules';
import {
    SCORECARD_ALL_ID,
    buildScorecardCards,
    defaultScorecardConfig,
    scorecardCountsFromSummary,
    type DefaultScorecard,
    type ScorecardCounts,
} from '@/components/common/scorecard/scorecardItems';
import { scorecardSumBy } from '@/components/common/scorecard/useModuleScorecard';
import { resolveScorecard, type ResolvedScorecard } from '@/components/common/scorecard/scorecardUtils';
import { leadStatusSummaryItemsFromCounts } from '@/components/leads/master/leadStatusCards';
import { devProjectSummaryItemsFromCounts } from '@/components/development-projects/devProjectBadges';
import { useActivityWindowCondition } from '@/components/activities/useActivityWindowCondition';
import { ROUTES } from '@/config/constants';
import { useModuleListSummary } from '@/hooks/queries/useListEngineQueries';
import { summaryMatches, type ListSummaryQuery } from '@/services/listQuery.service';
import { CRM_MODULE_LABELS, type CrmModuleKey, type FormConfigsPayload } from '@/types/formConfig.types';
import { panelHeaderSx, surfaceSx } from '../form-customization/builderUi';
import { draftConfig, type DraftMode, type ScorecardDraft } from './scorecardDraft';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** Lists whose built-in cards (no scorecard saved) are coded buckets over the status counts, not a default scorecard. */
const BUILT_IN_STATUS_CARDS: Partial<Record<CrmModuleKey, (groups: readonly { value: string; count: number }[]) => StatusSummaryItem<string>[]>> = {
    leads: leadStatusSummaryItemsFromCounts,
    'development-projects': devProjectSummaryItemsFromCounts,
};

/** Each module's list screen. */
const LIST_ROUTE: Record<CrmModuleKey, string> = {
    leads: ROUTES.LEADS,
    opportunities: ROUTES.OPPORTUNITIES,
    quotations: ROUTES.QUOTATIONS,
    organizations: ROUTES.ORGANIZATIONS,
    contacts: ROUTES.CONTACTS,
    products: ROUTES.PRODUCTS,
    tickets: ROUTES.TICKETS,
    contracts: ROUTES.CONTRACTS,
    'development-projects': ROUTES.DEVELOPMENT_PROJECTS,
    activities: ROUTES.ACTIVITIES,
    referrals: ROUTES.REFERRALS,
};

/** "opportunities" → "opportunity", "leads" → "lead". */
const singular = (noun: string) => (noun.endsWith('ies') ? `${noun.slice(0, -3)}y` : noun.replace(/s$/, ''));

/** No counts (a field the server can't group by): every card shows 0, "All" the record count. */
const zeroCounts = (total: number): ScorecardCounts => ({ byValue: new Map(), total, totalAmount: 0 });

/**
 * The module's counts by the cards' field, from its list's summary (`POST /api/<module>/summary`, over every record
 * the user may see: no pill, no filter), so the preview never downloads the module's records. Activities count over
 * the Activities list's default load window (last 30 days – next 60 days), as the list's own cards do. `groupBy`
 * null asks nothing.
 */
function usePreviewSummary(module: CrmModuleKey, groupBy: string | null, sumBy: string | null) {
    const activityWindow = useActivityWindowCondition();
    const windowCriteria = module === 'activities' ? activityWindow : null;
    const body = useMemo<ListSummaryQuery | null>(
        () => (groupBy ? { criteria: windowCriteria ? { conditions: { window: windowCriteria } } : null, pill: 'all', groupBy, sumBy } : null),
        [groupBy, sumBy, windowCriteria]
    );
    const query = useModuleListSummary(module, body);
    const data = query.data;
    // A previous field's counts kept on screen while the next load are not shown under the new labels.
    const matches = groupBy !== null && summaryMatches(data, groupBy, sumBy);
    // The server answered for this field but grouped by its default instead: it can't count this field.
    const unsupported = groupBy !== null && data !== undefined && !query.isPlaceholderData && !matches;
    return {
        summary: matches ? data : undefined,
        total: data && !query.isPlaceholderData ? data.total : undefined,
        unsupported,
        loading: groupBy !== null && !matches && !unsupported && !query.isError,
        failed: query.isError,
    };
}

export interface ScorecardPreviewProps {
    module: CrmModuleKey;
    configs: FormConfigsPayload | null;
    draft: ScorecardDraft;
    mode: DraftMode;
    /** The screen's built-in cards (Opportunities, Quotations, Contracts), for the "built-in" preview. */
    defaults: DefaultScorecard | null;
}

/**
 * Live preview of the draft: the cards the module's list would show with these settings, counted over the
 * module's real records (built with the list screens' own code, so it can't drift from them).
 */
export function ScorecardPreview({ module, configs, draft, mode, defaults }: ScorecardPreviewProps) {
    const info = SCORECARD_MODULES[module];
    // The scorecard the preview draws, and so the field it counts by and the total it shows.
    const scorecard = useMemo((): ResolvedScorecard | null => {
        if (mode === 'off' || (mode === 'builtin' && BUILT_IN_STATUS_CARDS[module])) return null;
        if (mode === 'builtin') return defaults ? resolveScorecard(defaultScorecardConfig(module, defaults), configs, module) : null;
        return resolveScorecard(draftConfig(module, draft), configs, module);
    }, [mode, module, defaults, configs, draft]);
    // The Leads and Development Projects lists' built-in cards count by status (as their master views ask for them).
    const builtinCards = mode === 'builtin' ? BUILT_IN_STATUS_CARDS[module] : undefined;
    const groupBy = builtinCards ? 'status' : (scorecard?.field.fieldKey ?? null);
    const sumBy = builtinCards ? null : scorecardSumBy(scorecard, module);
    const { summary, total, unsupported, loading: summaryLoading, failed } = usePreviewSummary(module, groupBy, sumBy);
    const loading = mode !== 'off' && summaryLoading;
    const [activeId, setActiveId] = useState<string>(SCORECARD_ALL_ID);
    const noun = CRM_MODULE_LABELS[module].toLowerCase();
    useDisplayFormats(); // the record count below follows the company number grouping

    const items = useMemo((): StatusSummaryItem<string>[] | null => {
        if (mode === 'off') return null;
        if (builtinCards) return builtinCards(summary?.groups ?? []);
        if (!scorecard) return null;
        // Server counts (a failed or unsupported load shows every card at 0).
        const counts = summary ? scorecardCountsFromSummary(summary) : zeroCounts(total ?? 0);
        const allLabel = mode === 'builtin' ? info.allLabel : draft.allLabel.trim() || info.allLabel;
        return buildScorecardCards({ scorecard, rows: [], counts, allLabel, allIcon: info.allIcon, amounts: scorecardAmountsOf<unknown>(module) }).items;
    }, [mode, builtinCards, scorecard, summary, total, module, draft.allLabel, info]);
    const recordCount = summary?.total ?? total ?? 0;

    // A card that is no longer shown falls back to the first ("All") card.
    const shownActiveId = items?.some((i) => i.id === activeId) ? activeId : (items?.[0]?.id ?? SCORECARD_ALL_ID);

    let body: React.ReactNode;
    if (mode === 'off') {
        body = (
            <Box sx={{ py: 3, px: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 0.75 }}>
                <VisibilityOffOutlinedIcon sx={{ color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>No cards on the {CRM_MODULE_LABELS[module]} list</Typography>
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 420 }}>
                    Switch the cards on to show a summary row above the list.
                    {draft.listViewColor || draft.drawerViewColor ? ' The list column and drawer colors below still apply.' : ''}
                </Typography>
            </Box>
        );
    } else if (loading || !configs) {
        body = <StatusSummaryCardsSkeleton count={Math.min(draft.options.filter((o) => !o.hidden).length + 1, 8) || 5} withAmount={Boolean(info.amounts?.length)} />;
    } else if (!items) {
        body = (
            <Typography sx={{ py: 3, px: 2, textAlign: 'center', fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                Pick a dropdown field to see the cards.
            </Typography>
        );
    } else {
        body = <StatusSummaryCards<string> items={items} activeId={shownActiveId} onChange={setActiveId} />;
    }

    return (
        <Box component="section" aria-label="Preview" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Preview
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {mode === 'builtin'
                            ? `The list's built-in cards, counted over your ${noun}.`
                            : `How the cards will look on the ${CRM_MODULE_LABELS[module]} list, counted over your ${noun}.`}
                    </Typography>
                </Box>
                <Box
                    component={NextLink}
                    href={LIST_ROUTE[module]}
                    target="_blank"
                    rel="noopener"
                    sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.5,
                        minHeight: 32,
                        px: 1,
                        borderRadius: '8px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        textDecoration: 'none',
                        color: 'var(--crm-text-blue-700)',
                        '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-600)' },
                    }}
                >
                    Open the list
                    <OpenInNewRoundedIcon sx={{ fontSize: 14 }} />
                </Box>
            </Box>
            <Box sx={{ p: { xs: 1.5, md: 2 }, minWidth: 0 }}>{body}</Box>
            {mode !== 'off' && !loading && configs && (
                <Typography sx={{ px: 2, pb: 1.5, mt: -0.5, fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                    {failed
                        ? `Couldn't load the ${noun}, so every card shows 0.`
                        : recordCount === 0
                          ? `No ${noun} yet, so every card shows 0.`
                          : `${fmtCount(recordCount)} ${recordCount === 1 ? singular(noun) : noun}.${unsupported ? ' The server does not count by this field yet, so its cards show 0.' : ''} On the list, the cards count the records in the view you have open.`}
                </Typography>
            )}
        </Box>
    );
}
