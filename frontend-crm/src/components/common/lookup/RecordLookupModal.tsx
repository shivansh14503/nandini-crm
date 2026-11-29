'use client';

import React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { resolveLookupRecord, resolvePartnerRecord, type ResolveLookupKind } from '@/hooks/queries/useRecordLookups';
import { findCrmUser, getNatureOfCalls } from '@/services/masterData.store';
import type { Contact } from '@/types/contact.types';
import type { Opportunity } from '@/types/opportunity.types';
import type { EntityLookupModalProps, LookupKind, LookupRecordMap } from '@/types/lookup.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { PartnerCompany, PartnerCompanyContact } from '@/types/partner.types';
import type { Referral } from '@/types/referral.types';
import { canonicalizeOrgName } from '@/utils/organizationName';
import { opportunityLabel } from '@/utils/opportunityLabel';
import { UserLookupModal } from './UserLookupModal';
import { OrganizationLookupModal } from './OrganizationLookupModal';
import { ContactLookupModal } from './ContactLookupModal';
import {
    NatureOfCallLookupModal,
    OpportunityLookupModal,
    PartnerCompanyLookupModal,
    PartnerCompanyContactLookupModal,
    ReferralLookupModal,
} from './PresetLookupModals';

const LOOKUP_MODALS: { [K in LookupKind]: React.ComponentType<EntityLookupModalProps<LookupRecordMap[K]>> } = {
    user: UserLookupModal,
    organization: OrganizationLookupModal,
    contact: ContactLookupModal,
    opportunity: OpportunityLookupModal,
    natureOfCall: NatureOfCallLookupModal,
    partnerCompany: PartnerCompanyLookupModal,
    partnerCompanyContact: PartnerCompanyContactLookupModal,
    referral: ReferralLookupModal,
};

/** Display value written into a lookup field for each kind of record. */
export const LOOKUP_DISPLAY_VALUE: { [K in LookupKind]: (record: LookupRecordMap[K]) => string } = {
    user: (u) => u.username,
    organization: (o) => o.organizationName,
    contact: (c) => c.name,
    opportunity: opportunityLabel,
    natureOfCall: (n) => n.name,
    partnerCompany: (p) => p.partnerName,
    partnerCompanyContact: (c) => c.name,
    referral: (r) => r.name,
};

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Finds the first record whose label matches `value` exactly (case-insensitive); empty input matches nothing. */
const findByLabel = <T,>(records: T[], label: (r: T) => string, value: string) =>
    value.trim() ? records.find((r) => sameText(label(r), value)) : undefined;

const findByCanonicalOrgName = (organizations: ExtendedOrganization[], value: string) => {
    const canonical = canonicalizeOrgName(value);
    return canonical ? organizations.find((o) => canonicalizeOrgName(o.organizationName) === canonical) : undefined;
};

/**
 * In-memory pools for `findLookupRecord`. Pickers no longer hold whole tables (CRM-153): RhfLookup resolves
 * organizations, contacts, opportunities and referrals on the server with `resolveLookupRecordValue`.
 */
export interface LookupRecordPools {
    organizations?: ExtendedOrganization[];
    contacts?: Contact[];
    opportunities?: Opportunity[];
    /** Active referrals. */
    referrals?: Referral[];
    /** Active partner companies. */
    partnerCompanies?: PartnerCompany[];
    /** Active partner contacts. */
    partnerContacts?: PartnerCompanyContact[];
}

/** Resolves a typed / autocompleted field value back to its record (exact, case-insensitive match). */
export function findLookupRecord<K extends LookupKind>(
    kind: K,
    value: string,
    pools: LookupRecordPools = {}
): LookupRecordMap[K] | undefined {
    switch (kind) {
        case 'user':
            return findCrmUser(value) as LookupRecordMap[K] | undefined;
        case 'organization':
            // Exact name first, else the same legal name written differently ("ABC Private Limited" → "ABC Pvt Ltd").
            return (findByLabel(pools.organizations ?? [], (o) => o.organizationName, value) ??
                findByCanonicalOrgName(pools.organizations ?? [], value)) as LookupRecordMap[K] | undefined;
        case 'contact':
            return findByLabel(pools.contacts ?? [], (c) => c.name, value) as LookupRecordMap[K] | undefined;
        case 'opportunity':
            return findByLabel(pools.opportunities ?? [], opportunityLabel, value) as LookupRecordMap[K] | undefined;
        case 'natureOfCall':
            return findByLabel(getNatureOfCalls(), (n) => n.name, value) as LookupRecordMap[K] | undefined;
        case 'partnerCompany':
            return findByLabel(pools.partnerCompanies ?? [], (p) => p.partnerName, value) as LookupRecordMap[K] | undefined;
        case 'partnerCompanyContact':
            return findByLabel(pools.partnerContacts ?? [], (c) => c.name, value) as LookupRecordMap[K] | undefined;
        case 'referral':
            return findByLabel(pools.referrals ?? [], (r) => r.name, value) as LookupRecordMap[K] | undefined;
    }
}

/** Kinds whose records live on the server (resolved with `POST /api/<module>/resolve`); the rest are master data. */
const SERVER_RESOLVED: { [K in LookupKind]?: ResolveLookupKind } = {
    organization: 'organization',
    contact: 'contact',
    opportunity: 'opportunity',
    referral: 'referral',
};

/** Partner masters: matched by name among the server's search answer (`GET /api/lookups/partner-*?search`). */
const PARTNER_RESOLVED: { [K in LookupKind]?: 'partnerCompany' | 'partnerContact' } = {
    partnerCompany: 'partnerCompany',
    partnerCompanyContact: 'partnerContact',
};

/** Whether `kind`'s typed values are resolved on the server (async) rather than from master data. */
export const isServerResolvedLookupKind = (kind: LookupKind): boolean => SERVER_RESOLVED[kind] !== undefined || PARTNER_RESOLVED[kind] !== undefined;

/**
 * The record a typed / autocompleted field value names, with the same rules as the pickers: organizations by exact
 * name, else the same legal name written differently; contacts by name, still in their job first; opportunities by
 * label, those of `preferOrganization` (contains) first; Active referrals by name. Those four ask the server (within
 * the user's View scope, no table download); active partner companies and contacts (a contact of
 * `preferPartnerCompany` first) ask the partner lookups; users and nature of calls come from master data.
 */
export async function resolveLookupRecordValue<K extends LookupKind>(
    queryClient: QueryClient,
    kind: K,
    value: string,
    options: { preferOrganization?: string; preferPartnerCompany?: string } = {}
): Promise<LookupRecordMap[K] | undefined> {
    const partnerKind = PARTNER_RESOLVED[kind];
    if (partnerKind) {
        const record = await resolvePartnerRecord(queryClient, partnerKind, value, { partnerCompany: options.preferPartnerCompany });
        return (record ?? undefined) as LookupRecordMap[K] | undefined;
    }
    const serverKind = SERVER_RESOLVED[kind];
    if (!serverKind) return findLookupRecord(kind, value);
    if (!value.trim()) return undefined;
    const org = options.preferOrganization?.trim();
    const prefer = serverKind === 'opportunity' && org ? { conditions: { organizationName: { op: 'contains' as const, value: org } } } : null;
    const record = await resolveLookupRecord(queryClient, serverKind, value, { prefer });
    return (record ?? undefined) as LookupRecordMap[K] | undefined;
}

export interface RecordLookupModalProps<K extends LookupKind> extends EntityLookupModalProps<LookupRecordMap[K]> {
    kind: K;
}

/** Renders the built-in lookup modal for `kind`. */
export function RecordLookupModal<K extends LookupKind>({ kind, ...props }: RecordLookupModalProps<K>) {
    const Modal: React.ComponentType<EntityLookupModalProps<LookupRecordMap[K]>> = LOOKUP_MODALS[kind];
    return <Modal {...props} />;
}
