'use client';

import { Box } from '@mui/material';
import { NestedDrawerLayer } from '@/components/common/RaisedLayer';
import { dash, plainButton, type } from '@/components/dashboards/kit/dash';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { RecordsDesk } from '@/components/dashboards/records/RecordsDesk';
import { RecordsDrawer } from '@/components/dashboards/records/RecordsDrawer';
import { useProductOpportunities } from '@/hooks/queries/useRelatedRecords';
import type { ProductRef } from '@/services/related.service';
import { useBusinessToday } from '@/utils/userAvailability';

export interface ProductOpportunitiesDrawerProps {
    organizationId: string;
    product: ProductRef;
    /** Shows the product itself; left out for a typed product, which has no record. */
    onViewProduct?: () => void;
    onClose: () => void;
}

/**
 * The opportunities an organization has for one product, at any stage (CRM-764): opened from its Products tab, in the
 * dashboard's own records drawer, with the same rows and actions. It lies over the related-records table.
 */
export function ProductOpportunitiesDrawer({ organizationId, product, onViewProduct, onClose }: ProductOpportunitiesDrawerProps) {
    const today = useBusinessToday();
    const records = useProductOpportunities(organizationId, product);
    return (
        <NestedDrawerLayer>
            <TipLayer>
                <RecordsDesk open={null}>
                    <RecordsDrawer
                        title={`${product.productName} · Opportunities`}
                        action={
                            onViewProduct && (
                                <Box component="button" type="button" onClick={onViewProduct} sx={{ ...plainButton, ...type.label, fontWeight: 600, minHeight: 32, color: dash.accentText, '&:hover': { color: 'var(--crm-text-blue-700)', textDecoration: 'underline' } }}>
                                    View product
                                </Box>
                            )
                        }
                        records={records}
                        today={today}
                        onClose={onClose}
                    />
                </RecordsDesk>
            </TipLayer>
        </NestedDrawerLayer>
    );
}
