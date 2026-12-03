'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Box, Chip, Tooltip, Typography } from '@mui/material';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';

import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { getQuotationVersions } from '@/services/quotation.service';
import type { Quotation } from '@/types/quotation.types';
import type { OwnedRecord } from '@/utils/permissions';
import { findCategory } from '@/utils/formConfig';
import { BUILT_IN_QUOTE_STAGES, quoteStagesByRule, type QuoteStageRule } from '@/utils/quoteStageRules';
import { QUOTE_STAGE_CATEGORY } from './quoteStageScorecard';

/**
 * Quotation revisions (Jira CRM-235 / CRM-236 / CRM-237 / CRM-250), mirroring backend quotation.revisions.ts:
 *  • "Revise Quotation" makes the next version (`<original>-R1`, `-R2`…) from the latest one; the version it revises
 *    moves to Revised and stays as it was sent (no Edit, no second revision).
 *  • A quotation at Confirmed or Closed Lost can't be revised.
 *  • Anyone whose role may create quotations (Admin › Roles) and who can see the quotation may revise it.
 */

/** Rules whose stage a quotation can't be revised from (backend NOT_REVISABLE_QUOTE_STAGE_RULES). */
const NOT_REVISABLE_RULES: readonly QuoteStageRule[] = ['confirmed', 'closed_lost', 'revised'];

type RevisableQuotation = Pick<Quotation, 'quoteStage'> & OwnedRecord;

export interface QuotationRevisionRules {
    /** An older version: at the Revised stage (a newer version or quotation replaced it). Read-only. */
    isSuperseded(quotation: Pick<Quotation, 'quoteStage'> | null | undefined): boolean;
    /** Whether the signed-in user may revise this quotation now (the API checks the same, and that it is the latest). */
    canRevise(quotation: RevisableQuotation | null | undefined): boolean;
    /** Why it can't be revised (for a tooltip), or null. */
    blocker(quotation: Pick<Quotation, 'quoteStage'> | null | undefined): string | null;
}

export function useQuotationRevisionRules(): QuotationRevisionRules {
    const configs = useFormConfigs();
    const { can, canRecord } = usePermissions();
    const options = findCategory(configs, QUOTE_STAGE_CATEGORY)?.options;
    return useMemo(() => {
        // Until the dropdown loads, the built-in stage names.
        const byRule = options ? quoteStagesByRule(options) : new Map(Object.entries(BUILT_IN_QUOTE_STAGES) as [QuoteStageRule, string][]);
        const revised = byRule.get('revised');
        const closed = new Set(NOT_REVISABLE_RULES.map((rule) => byRule.get(rule)).filter((v): v is string => Boolean(v)));
        const isSuperseded: QuotationRevisionRules['isSuperseded'] = (q) => Boolean(q && revised && q.quoteStage === revised);
        const blocker: QuotationRevisionRules['blocker'] = (q) => {
            if (!q) return null;
            if (isSuperseded(q)) return 'Already revised: revise its latest version instead';
            if (closed.has(q.quoteStage)) return `A quotation at ${q.quoteStage} can't be revised`;
            return null;
        };
        return {
            isSuperseded,
            blocker,
            canRevise: (q) => Boolean(q) && can('quotations', 'create') && canRecord('quotations', 'view', q) && blocker(q) === null,
        };
    }, [options, can, canRecord]);
}

/** Display label of a version: its number, with "Original" / "R2" when it has one. */
export function versionLabel(revisionNumber: number | undefined): string {
    return revisionNumber ? `R${revisionNumber}` : 'Original';
}

/**
 * The quotation's versions as links (original, R1, R2…), the open one highlighted. Shows nothing for a quotation
 * that was never revised.
 */
export function QuotationVersionsLine({ quotation }: { quotation: Pick<Quotation, 'id' | 'revisionRootId' | 'revisionNumber' | 'quoteStage'> | null | undefined }) {
    const id = quotation?.id;
    // A quotation that is no revision and was never revised (still at a non-Revised stage) has no other versions;
    // the query still runs for originals, as only the server knows whether a revision exists.
    const { data: versions } = useQuery({
        queryKey: [...queryKeys.quotations.all, 'versions', id ?? ''],
        queryFn: () => getQuotationVersions(id!),
        enabled: Boolean(id),
        staleTime: 30_000,
    });
    if (!quotation || !versions || versions.length < 2) return null;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, mt: 0.75, minWidth: 0 }}>
            <HistoryOutlinedIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-muted)' }} />
            <Typography component="span" sx={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>
                Versions
            </Typography>
            {versions.map((version) => {
                const current = version.id === quotation.id;
                return (
                    <Tooltip key={version.id} title={`${version.quotationCode} · ${version.quoteStage}`}>
                        <Chip
                            size="small"
                            label={versionLabel(version.revisionNumber)}
                            component={current ? 'span' : Link}
                            {...(current ? {} : { href: ROUTES.QUOTATION_DETAIL(version.id), clickable: true })}
                            aria-current={current ? 'true' : undefined}
                            sx={{
                                height: 24,
                                minWidth: 32,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                borderRadius: '6px',
                                border: '1px solid',
                                borderColor: current ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                                backgroundColor: current ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                                color: current ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-700)',
                                transition: 'all 0.15s ease',
                                '&:hover': current
                                    ? {}
                                    : { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                            }}
                        />
                    </Tooltip>
                );
            })}
        </Box>
    );
}
