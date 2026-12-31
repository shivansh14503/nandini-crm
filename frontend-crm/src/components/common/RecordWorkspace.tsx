'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import {
    RelatedModulesSidebar,
    DrawerStackContext,
    DOCK,
    dockContentOffset,
    useDockAsButton,
    useDockExpandedWidth,
    type DrawerStackContextValue,
} from './Drawer';
import type { RelatedModuleItem } from './Drawer/RelatedModulesSidebar';
import { RelatedSecondaryDrawer, type SecondaryDrawerEntity } from './RelatedSecondaryDrawer';
import { lazyOnOpen } from './lazyOnOpen';
import { whenIdle } from '@/utils/whenIdle';
import { useRelatedModulesForEntity, type CrmEntityType } from '@/config/relatedModules.config';
import { useListOrigin } from '@/utils/listOrigin';
import { RecordEditableProvider } from './RecordEditAccess';
import type { OwnedRecord, PermissionModule } from '@/utils/permissions';
import { usePermissions } from '@/hooks/usePermissions';
import { useListPathVisible } from '@/hooks/useRecordReturn';
import { subOpportunityOwner } from '@/components/sub-opportunities/subOpportunityUi';
import type { SubOpportunity } from '@/types/subOpportunity.types';

// The related lists (a table that knows every module's columns, the record's Emails tab) are fetched when a submodule
// is first opened, or once a record's page is idle, not with every form. If they can't be fetched the record shows again.
const RelatedRecordsTableView = lazyOnOpen(() => import('./Drawer/RelatedRecordsTableView').then((m) => m.RelatedRecordsTableView), {
    whenUnavailable: (props) => props.onBack?.(),
});

// The dashboard's drawer comes with it: loaded when the first product is pressed.
const ProductOpportunitiesDrawer = dynamic(() => import('@/components/organizations/ProductOpportunitiesDrawer').then((m) => m.ProductOpportunitiesDrawer), { ssr: false });

/** The dock's pinned choice, remembered per browser (localStorage; falls back to in-memory when unavailable). */
const DOCK_PINNED_KEY = 'crm.recordDock.pinned';
const dockPinnedListeners = new Set<() => void>();
let dockPinnedMemory = false;

function readDockPinned(): boolean {
    try {
        return window.localStorage.getItem(DOCK_PINNED_KEY) === '1';
    } catch {
        return dockPinnedMemory;
    }
}

function writeDockPinned(next: boolean) {
    dockPinnedMemory = next;
    try {
        window.localStorage.setItem(DOCK_PINNED_KEY, next ? '1' : '0');
    } catch {
        /* storage unavailable: memory only */
    }
    dockPinnedListeners.forEach((listener) => listener());
}

function subscribeDockPinned(listener: () => void) {
    dockPinnedListeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
        dockPinnedListeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
}
/** The dock's first entry: the record's own details, shown again when a module table is closed this way (CRM-376). */
const DETAILS_ID = '__details';
const DETAILS_ITEM: RelatedModuleItem = { id: DETAILS_ID, label: 'Details', icon: <ArticleOutlinedIcon />, count: 0, hideCount: true };

/** The permission module of each record page's record. */
const ENTITY_MODULE: Record<CrmEntityType, PermissionModule> = {
    organization: 'organizations',
    contact: 'contacts',
    lead: 'leads',
    opportunity: 'opportunities',
    'sub-opportunity': 'sub-opportunities',
    product: 'products',
    quotation: 'quotations',
    ticket: 'tickets',
    contract: 'contracts',
    referral: 'referrals',
};

/** Width of the record drawer on desktop (EntityDetailDrawer's default `md` width). */
const DRAWER_WIDTH = 580;

export interface RecordWorkspaceProps {
    entityType: CrmEntityType;
    /** The record shown on this page; the sidebar fills in once it has loaded. */
    entity: { id: string } | null | undefined;
    /** The record's display title, used to match its related records. */
    title: string;
    /** The record's own module list, used for "back" when the page wasn't reached from a list. */
    listHref: string;
    /** The page itself (navbar + detail view). */
    children: React.ReactNode;
}

/**
 * Detail page workspace: the record's related modules sidebar on the left with the detail view beside it.
 * Picking a module lays that module's table over the detail view; clicking a row opens the row's drawer beside the
 * table (sidebar + table + drawer); a product of an organization opens the organization's opportunities for it instead
 * (CRM-764). The drawer's eye button opens that record's own detail page, and so on. The dock's
 * Details entry and the table's back button show the record again (CRM-376); closing the module table returns to the
 * list the user started from.
 */
export function RecordWorkspace({ entityType, entity, title, listHref, children }: RecordWorkspaceProps) {
    const router = useRouter();
    const theme = useTheme();
    const listOrigin = useListOrigin(listHref);
    const listVisible = useListPathVisible();

    // Pinned docks push the page over; on small screens a pinned dock floats over the page instead.
    const isSmallScreen = useMediaQuery(theme.breakpoints.down('md'));
    const pinned = useSyncExternalStore(subscribeDockPinned, readDockPinned, () => false);
    const togglePinned = useCallback(() => writeDockPinned(!readDockPinned()), []);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
                e.preventDefault();
                togglePinned();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [togglePinned]);

    const [activeModuleId, setActiveModuleId] = useState<string | null>(null);
    const [drawerEntity, setDrawerEntity] = useState<SecondaryDrawerEntity | null>(null);
    // A product pressed on an organization's Products tab: its opportunities for that product (CRM-764).
    const [pressedProduct, setPressedProduct] = useState<Record<string, unknown> | null>(null);
    const [drawerCollapsed, setDrawerCollapsed] = useState(false);

    // `cacheComponents` keeps a left page alive (hidden) and restores its state on return, so opening the record
    // again would bring back the module table. Leaving the page (effects clean up when it hides) starts it fresh.
    useEffect(
        () => () => {
            setActiveModuleId(null);
            setDrawerEntity(null);
            setPressedProduct(null);
            setDrawerCollapsed(false);
        },
        []
    );

    const modules = useRelatedModulesForEntity(entityType, entity ?? null);
    // A record with related modules: have their table here before one is opened.
    const hasModules = modules.length > 0;
    useEffect(() => (hasModules ? whenIdle(RelatedRecordsTableView.preload) : undefined), [hasModules]);
    // A record the user can't edit is view-only (CRM-489): its related tables offer no Create … from it. Drawers opened
    // here say so for their own record.
    const { canRecord } = usePermissions();
    // A sub-opportunity is its parent opportunity's owner's and creator's (CRM-639).
    const owned = entityType === 'sub-opportunity' && entity ? subOpportunityOwner(entity as SubOpportunity) : (entity as OwnedRecord | null | undefined);
    const editable = canRecord(ENTITY_MODULE[entityType], 'edit', owned);
    const dockItems = useMemo(() => [DETAILS_ITEM, ...modules], [modules]);
    const dockWidth = useDockExpandedWidth(dockItems.map((m) => m.label));
    // Phones: the dock is a floating "Related" button, so the page keeps its full width.
    const dockAsButton = useDockAsButton();
    const sidebarWidth = dockAsButton ? 0 : dockContentOffset(pinned && !isSmallScreen, dockWidth);
    const activeModule = modules.find((m) => m.id === activeModuleId);

    const selectModule = useCallback((moduleId: string) => {
        setActiveModuleId(moduleId === DETAILS_ID ? null : moduleId);
        setDrawerEntity(null);
    }, []);
    const showDetails = useCallback(() => selectModule(DETAILS_ID), [selectModule]);

    // Stable handlers: the drawer re-runs its expand-on-open effect whenever `onCollapseReset` changes identity.
    const toggleDrawerCollapsed = useCallback(() => setDrawerCollapsed((prev) => !prev), []);
    const expandDrawer = useCallback(() => setDrawerCollapsed(false), []);
    const stackValue = useMemo<DrawerStackContextValue>(
        () => ({
            isCollapsed: drawerCollapsed,
            onToggleCollapse: toggleDrawerCollapsed,
            onCollapseReset: expandDrawer,
            showBookmark: true,
            persistent: true,
        }),
        [drawerCollapsed, toggleDrawerCollapsed, expandDrawer]
    );

    return (
        <RecordEditableProvider editable={editable}>
            <RelatedModulesSidebar
                modules={dockItems}
                activeModuleId={activeModuleId ?? DETAILS_ID}
                onModuleSelect={selectModule}
                pinned={pinned}
                onTogglePinned={togglePinned}
                expandedWidth={dockWidth}
            />

            {/* The navbar (<header>) keeps the full width; only the page below it makes room for the floating dock. */}
            <Box
                sx={{
                    minWidth: 0,
                    '& > :not(header)': {
                        // Phones: no dock beside the page, so the page keeps its own left padding.
                        ...(!dockAsButton && { paddingLeft: `${sidebarWidth}px` }),
                        transition: 'padding-left 0.22s cubic-bezier(0.2, 0, 0, 1)',
                        // A module table floats over the page: hide the detail view so the glass sits on a calm background.
                        visibility: activeModuleId ? 'hidden' : 'visible',
                    },
                }}
            >
                {children}
            </Box>

            {entity && activeModuleId && (
                <RelatedRecordsTableView
                    key={activeModuleId}
                    open
                    moduleId={activeModuleId}
                    moduleTitle={activeModule?.label || 'Related Records'}
                    parentRecordId={entity.id}
                    parentEntityTitle={title}
                    entityData={entity}
                    entityType={entityType}
                    leftOffset={sidebarWidth}
                    // The drawer floats 12px in from the edge; leave the same 12px gap before it.
                    rightOffset={drawerEntity ? DRAWER_WIDTH + DOCK.inset * 2 : 0}
                    isRightDrawerCollapsed={drawerCollapsed}
                    onBack={showDetails}
                    // A list the user's role hides (CRM-492): closing the table shows the record again.
                    onClose={listVisible(listOrigin) ? () => router.push(listOrigin) : showDetails}
                    closeTooltip={listVisible(listOrigin) ? 'Close & return to list' : 'Close'}
                    onRowClick={(row, moduleKey) => {
                        if (entityType === 'organization' && moduleKey === 'products') setPressedProduct(row);
                        else setDrawerEntity({ type: moduleKey, data: row });
                    }}
                />
            )}

            {entity && pressedProduct && (
                <ProductOpportunitiesDrawer
                    organizationId={entity.id}
                    product={{ productId: String(pressedProduct.productId ?? ''), productName: String(pressedProduct.productName ?? '') }}
                    onViewProduct={
                        pressedProduct.productId
                            ? () => {
                                  setDrawerEntity({ type: 'products', data: pressedProduct });
                                  setPressedProduct(null);
                              }
                            : undefined
                    }
                    onClose={() => setPressedProduct(null)}
                />
            )}

            <DrawerStackContext.Provider value={stackValue}>
                {drawerEntity && (
                    <RelatedSecondaryDrawer
                        key={`${drawerEntity.type}:${String(drawerEntity.data.id ?? '')}`}
                        entity={drawerEntity}
                        moduleLabel={activeModule?.label}
                        parentTitle={title}
                        onClose={() => setDrawerEntity(null)}
                    />
                )}
            </DrawerStackContext.Provider>
        </RecordEditableProvider>
    );
}
