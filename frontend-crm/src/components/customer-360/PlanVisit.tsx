'use client';

import { useEffect, useEffectEvent } from 'react';
import dynamic from 'next/dynamic';
import { useRelatedRecord } from '@/components/activities/relatedRecord';
import { useDropdownOptionMeta, useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '@/utils/formConfig';

const ActivityQuickCreateDialog = dynamic(() => import('@/components/activities/ActivityQuickCreateDialog').then((m) => m.ActivityQuickCreateDialog), { ssr: false });

/** A new visit on a contract, which is read first so that its customer comes along. */
export function PlanVisit({ contractId, onClose, onFail }: { contractId: string; onClose: () => void; onFail: () => void }) {
    const { target, loading } = useRelatedRecord('contracts', contractId);
    const types = useDropdownOptions(FOLLOWUP_TYPE_CATEGORY_KEY, [], 'activities');
    const metaOf = useDropdownOptionMeta(FOLLOWUP_TYPE_CATEGORY_KEY);
    const failed = !loading && !target;
    const fail = useEffectEvent(onFail);
    useEffect(() => {
        if (failed) fail();
    }, [failed]);
    if (!target) return null;
    return (
        <ActivityQuickCreateDialog
            open
            onClose={onClose}
            prefill={{
                followupType: types.find((type) => metaOf(type)?.icon === 'visit') ?? '',
                relatedModule: 'contracts',
                relatedId: contractId,
                relatedTo: target.label,
                organizationName: target.organizationName ?? '',
                organizationId: target.organizationId ?? '',
                contact: target.contact ?? '',
                contactId: target.contactId ?? '',
            }}
        />
    );
}
