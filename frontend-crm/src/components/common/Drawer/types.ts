import type { CustomerEmailModule } from '@/types/customerEmail.types';
import type { ModuleKey } from '@/theme/moduleColors';
import React from 'react';
import type { SxProps, Theme } from '@mui/material';
import type { AuditEntityType } from '@/hooks/queries/useAuditLogs';
import type { RecordAuditStamp } from './RecordAuditFooter';
import type { ActivityRelatedModule } from '@/types/activity.types';
import type { EmailLogModule } from '@/types/emailLog.types';

export interface DrawerTabItem {
    id: string;
    label: string;
    icon: React.ReactNode;
    badge?: React.ReactNode | number | string;
    content: React.ReactNode;
}

export interface AuditRevisionItem {
    title: string;
    author: string;
    time: string;
    from?: string;
    to?: string;
    note?: string;
    tag?: string;
}

export interface DrawerBadgeItem {
    label: string;
    icon?: React.ReactNode;
    color?: string;
    backgroundColor?: string;
    borderColor?: string;
    isMonospace?: boolean;
    /** Shown on hover (e.g. why a lead has its Rating). */
    tooltip?: string;
}

/**
 * Standard form tab definition exported by creation forms.
 * Represents the single source of truth for tab identification, label, and icon.
 */
export interface FormTabDefinition {
    id: string;
    label: string;
    icon: React.ReactNode;
    badge?: React.ReactNode | number | string;
}


export interface DrawerActionButtonProps {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
    variant?: 'text' | 'outlined' | 'contained';
    disabled?: boolean;
    /** Text or content (e.g. a list of what is missing) shown on hover. */
    tooltip?: React.ReactNode;
    sx?: SxProps<Theme>;
}

/** The record a drawer's Activities tab belongs to: its activities, and the context new ones start with. */
export interface RecordActivitiesContext {
    module: ActivityRelatedModule;
    id: string;
    /** The record's label as the "Related To" picker shows it (lead name, opportunity label …). */
    label: string;
    /** Record number (LD-0001 …). */
    code?: string;
    organizationId?: string;
    organizationName?: string;
    contactId?: string;
    contact?: string;
    /**
     * Leads and opportunities: their current next follow-up, shown read-only at the top of the tab. It is
     * rescheduled on the record's edit form (`editHref`), where the follow-up decision lives.
     */
    nextFollowUp?: { date: string; time?: string; type?: string; editHref: string };
}

export interface EntityDetailDrawerProps {
    /** CRM module of the record: tints the header with that module's identity color. */
    module?: ModuleKey;
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    avatarText?: string;
    avatarIcon?: React.ReactNode;
    avatarBg?: string;
    verified?: boolean;
    loading?: boolean;
    badges?: DrawerBadgeItem[];
    headerActions?: {
        onEdit?: () => void;
        onSync?: () => void;
        onView?: () => void;
        custom?: React.ReactNode;
    };
    tabs?: DrawerTabItem[];
    formTabs?: readonly FormTabDefinition[] | FormTabDefinition[];
    tabContents?: Record<string, React.ReactNode>;
    children?: React.ReactNode;
    /** The record whose revision trail the 'Changes' tab loads; the tab is omitted without it. */
    auditEntity?: { type: AuditEntityType; id: string };
    /** Created At / Last Modified stamps shown at the bottom of the overview tab only. */
    recordAudit?: RecordAuditStamp;
    includeChangesTab?: boolean; // Default true: attaches the standardized 'Changes' tab (needs auditEntity)
    /** Adds an 'Activities' tab (before Changes) listing the record's activities, with buttons to log new ones. */
    activities?: RecordActivitiesContext;
    /** Adds an 'Emails' tab (after Activities) with the emails logged on the record, while email logging is on (Calendar Phase 4). */
    emails?: { module: EmailLogModule; id: string };
    /** Adds the Send email button (header) and the emails sent from the CRM to the Emails tab (COM-01). */
    customerEmail?: { module: CustomerEmailModule; id: string };
    changesTabLabel?: string; // Default 'Changes'
    defaultTabIndex?: number;
    /** Shown at the right end of the badge row (e.g. a lead's Rating box). */
    headerAside?: React.ReactNode;
    /** Shown right after the title (e.g. a product's Used / Unused chip). */
    titleAdornment?: React.ReactNode;
    /** One line under the subtitle (e.g. a product's usage counts). */
    headerNote?: React.ReactNode;
    primaryAction?: DrawerActionButtonProps;
    secondaryAction?: DrawerActionButtonProps;
    footerActions?: React.ReactNode;
    width?: number | string | { xs?: string | number; sm?: string | number; md?: string | number };
    hideBackdrop?: boolean;
    onCollapseChange?: (collapsed: boolean) => void;
    /** Controlled collapse state. Overrides the shared stack context when provided. */
    isCollapsed?: boolean;
    /** Controlled toggle handler. Overrides the shared stack context when provided. */
    onToggleCollapse?: () => void;
    /** Whether this drawer renders the floating bookmark tab (default true). */
    showBookmark?: boolean;
    /**
     * Non-modal drawer (MUI `persistent` variant): no backdrop, focus trap or scroll lock, so the page stays usable
     * while it is mounted. For page-level drawers kept open (collapsed to the bookmark) for the life of a page.
     */
    persistent?: boolean;
}

/**
 * Dynamically builds DrawerTabItem[] by mapping directly over the creation form's exported tab definitions.
 * Eliminates duplicate/hardcoded labels across side drawers and guarantees 100% sync with creation forms.
 */
export function buildDrawerTabs<T extends string = string>(
    formTabs: readonly FormTabDefinition[] | FormTabDefinition[],
    contentMap: Partial<Record<T, React.ReactNode>>
): DrawerTabItem[] {
    return formTabs.map((tab) => ({
        id: tab.id,
        label: tab.label,
        icon: tab.icon,
        badge: tab.badge,
        content: contentMap[tab.id as T] || null,
    }));
}
