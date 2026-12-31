'use client';

import React, { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import ApartmentIcon from '@mui/icons-material/Apartment';

import { ROUTES } from '@/config/constants';
import type { Contact } from '@/types/contact.types';
import type { Lead } from '@/types/lead.types';
import type { Opportunity } from '@/types/opportunity.types';
import type { Quotation } from '@/types/quotation.types';
import type { Product } from '@/types/product.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Ticket } from '@/types/ticket.types';
import type { SubOpportunityListRow } from '@/types/subOpportunity.types';
import type { Contract } from '@/types/contract.types';
import type { Activity } from '@/types/activity.types';
import {
    EntityDetailDrawer,
    DrawerSectionCard,
    DrawerMetricGrid,
} from '@/components/common/Drawer';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { isShownField } from '@/utils/recordNumbers';
import { usePermissions } from '@/hooks/usePermissions';
import { isPermissionModule } from '@/utils/permissions';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { withDashboardOrigin, withListOrigin } from '@/utils/listOrigin';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Each drawer's code is fetched the first time a record of its module is opened here: see lazyOnOpen.
const ContactDetailDrawer = lazyOnOpen(() => import('@/components/contacts/ContactDetailDrawer').then((m) => m.ContactDetailDrawer));
const LeadDetailDrawer = lazyOnOpen(() => import('@/components/leads/LeadDetailDrawer').then((m) => m.LeadDetailDrawer));
const OpportunityDetailDrawer = lazyOnOpen(() => import('@/components/opportunities/OpportunityDetailDrawer').then((m) => m.OpportunityDetailDrawer));
const QuotationDetailDrawer = lazyOnOpen(() => import('@/components/quotations/QuotationDetailDrawer').then((m) => m.QuotationDetailDrawer));
const ProductDetailDrawer = lazyOnOpen(() => import('@/components/products/ProductDetailDrawer').then((m) => m.ProductDetailDrawer));
const OrganizationDetailDrawer = lazyOnOpen(() => import('@/components/organizations/OrganizationDetailDrawer').then((m) => m.OrganizationDetailDrawer));
const TicketDetailDrawer = lazyOnOpen(() => import('@/components/tickets/TicketDetailDrawer').then((m) => m.TicketDetailDrawer));
const ContractDetailDrawer = lazyOnOpen(() => import('@/components/contracts/ContractDetailDrawer').then((m) => m.ContractDetailDrawer));
const SubOpportunityDetailDrawer = lazyOnOpen(() => import('@/components/sub-opportunities/SubOpportunityDetailDrawer').then((m) => m.SubOpportunityDetailDrawer));
const ActivityDetailDrawer = lazyOnOpen(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.ActivityDetailDrawer));

export interface SecondaryDrawerEntity {
    type: string;
    data: Record<string, unknown>;
}

export interface RelatedSecondaryDrawerProps {
    entity: SecondaryDrawerEntity | null;
    /** Display label of the module the row was clicked in (used by the generic fallback drawer). */
    moduleLabel?: string;
    /** Title of the parent record that owns the related module (used as subtitle). */
    parentTitle?: string;
    onClose: () => void;
}

/**
 * Resolves and renders the stacked secondary detail drawer for a row clicked
 * inside the middle `RelatedRecordsTableView`. Shared by every master view so the
 * three-panel flow behaves identically across the CRM. A record of a module whose list
 * the user can't see opens on its own page instead (CRM-492).
 */
export function RelatedSecondaryDrawer({
    entity,
    moduleLabel = 'Related Record',
    parentTitle = '',
    onClose,
}: RelatedSecondaryDrawerProps) {
    const showNumber = useShowRecordNumber();
    const router = useRouter();
    const { canList } = usePermissions();

    // The drawer belongs to a module's list: a record of a module whose list the user's role hides (View None) opens on
    // its own page instead (CRM-492).
    const recordId = entity?.data.id;
    const listModule = entity?.type === 'sub_opportunities' ? 'sub-opportunities' : entity?.type;
    const pageHref =
        isPermissionModule(listModule) && !canList(listModule) && typeof recordId === 'string' && recordId ? recordHref(listModule, recordId) : null;
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    });
    useEffect(() => {
        if (!pageHref) return;
        router.push(withListOrigin(pageHref));
        onCloseRef.current();
    }, [pageHref, router]);

    if (!entity || pageHref) return null;
    const { type, data } = entity;

    switch (type) {
        case 'activities':
            return (
                <ActivityDetailDrawer
                    activity={data as unknown as Activity}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.ACTIVITY_EDIT(id)))}
                />
            );

        case 'contacts':
            return <ContactDetailDrawer contact={data as unknown as Contact} open onClose={onClose} />;

        case 'tickets':
            return <TicketDetailDrawer ticket={data as unknown as Ticket} open onClose={onClose} />;

        case 'contracts':
            return (
                <ContractDetailDrawer
                    contract={data as unknown as Contract}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.CONTRACT_EDIT(id)))}
                />
            );

        case 'leads':
            return (
                <LeadDetailDrawer
                    lead={data as unknown as Lead}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.LEAD_EDIT(id)))}
                />
            );

        case 'opportunities':
            return (
                <OpportunityDetailDrawer
                    opportunity={data as unknown as Opportunity}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.OPPORTUNITY_EDIT(id)))}
                />
            );

        case 'sub_opportunities':
            return <SubOpportunityDetailDrawer subOpportunity={data as unknown as SubOpportunityListRow} open onClose={onClose} />;

        case 'quotations':
            return (
                <QuotationDetailDrawer
                    quotation={data as unknown as Quotation}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.QUOTATION_EDIT(id)))}
                />
            );

        case 'products':
            return <ProductDetailDrawer product={data as unknown as Product} open onClose={onClose} />;

        case 'organizations':
            return (
                <OrganizationDetailDrawer
                    organization={data as unknown as ExtendedOrganization}
                    open
                    onClose={onClose}
                    onEdit={(id) => router.push(withDashboardOrigin(ROUTES.ORGANIZATION_EDIT(id)))}
                />
            );

        default: {
            const recordTitle = String(
                data.subject ||
                    data.name ||
                    (showNumber('ticket') ? data.ticketNumber : '') ||
                    moduleLabel
            );

            const detailFields = Object.entries(data)
                .filter(([key]) => key !== 'id' && isShownField(key, showNumber))
                .map(([key, val]) => ({
                    label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()),
                    value: String(val ?? '-'),
                }));

            return (
                <EntityDetailDrawer
                    open
                    onClose={onClose}
                    title={recordTitle}
                    subtitle={`${moduleLabel}${parentTitle ? ` • ${parentTitle}` : ''}`}
                    tabs={[
                        {
                            id: 'overview',
                            label: 'Overview',
                            icon: <ApartmentIcon sx={{ fontSize: 16 }} />,
                            content: (
                                <DrawerSectionCard title={`${moduleLabel} Details`}>
                                    <DrawerMetricGrid items={detailFields} />
                                </DrawerSectionCard>
                            ),
                        },
                    ]}
                />
            );
        }
    }
}
