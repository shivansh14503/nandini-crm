'use client';

import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useScorecard } from '@/hooks/queries/useScorecards';
import type { CrmModuleKey } from '@/types/formConfig.types';
import { useDefaultScorecard } from './scorecardModules';
import { defaultScorecardConfig } from './scorecardItems';
import { resolveScorecard } from './scorecardUtils';

/**
 * The card color of each value of a stage field (Sales Stage …), so detail views, drawers and lists color a value
 * like the list's score cards: the admin's scorecard color when their scorecard counts by this field, else the
 * screen's default stage cards (Admin › List Scorecards). `undefined` for a value no card colors.
 */
export function useScorecardValueColor(module: CrmModuleKey, fieldKey: string): (value: string) => string | undefined {
    const configs = useFormConfigs();
    const saved = useScorecard(module);
    const defaults = useDefaultScorecard(module);

    return useMemo(() => {
        const own = saved?.fieldKey === fieldKey ? resolveScorecard(saved, configs, module) : null;
        const builtIn = defaults?.fieldKey === fieldKey ? defaults : null;
        const resolvedBuiltIn = builtIn ? resolveScorecard(defaultScorecardConfig(module, builtIn), configs, module) : null;
        // Before the form config loads (or with the field gone from it), the coded default colors still apply.
        const coded = new Map((builtIn?.options ?? []).map((o) => [o.value, o.color]));
        return (value: string) => (value ? (own?.colorOf(value) ?? resolvedBuiltIn?.colorOf(value) ?? coded.get(value)) : undefined);
    }, [saved, defaults, configs, module, fieldKey]);
}
