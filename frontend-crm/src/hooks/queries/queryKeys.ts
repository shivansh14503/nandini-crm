import type { PaginationParams } from '@/types/api.types';

/** Hierarchical keys (`all` → `lists`/`details` → one list/record) so invalidation can target any level. */
function createEntityKeys<E extends string>(entity: E) {
    const all = [entity] as const;
    return {
        all,
        lists: () => [...all, 'list'] as const,
        list: (params?: PaginationParams) => [...all, 'list', params ?? {}] as const,
        details: () => [...all, 'detail'] as const,
        detail: (id: string) => [...all, 'detail', id] as const,
    };
}

export type EntityQueryKeys = ReturnType<typeof createEntityKeys<string>>;

export const queryKeys = {
    organizations: createEntityKeys('organizations'),
    contacts: createEntityKeys('contacts'),
    tickets: createEntityKeys('tickets'),
    contracts: createEntityKeys('contracts'),
    'development-projects': createEntityKeys('development-projects'),
    activities: {
        ...createEntityKeys('activities'),
        /** Calendar feed of a window (activities plus lead / opportunity follow-ups and contract renewals). */
        calendar: (params?: PaginationParams) => ['activities', 'calendar', params ?? {}] as const,
        /** Business timezone, durations and reminders (GET /api/activities/meta). */
        meta: () => ['activities', 'meta'] as const,
        /** Colleagues' busy times of a window (GET /api/activities/busy). */
        busy: (params?: PaginationParams) => ['activities', 'busy', params ?? {}] as const,
        /** Video meeting choices of an owner (GET /api/activities/video-options). */
        videoOptions: (owner: string) => ['activities', 'video-options', owner] as const,
    },
    documents: createEntityKeys('documents'),
    leads: createEntityKeys('leads'),
    opportunities: {
        ...createEntityKeys('opportunities'),
        /** Create Quote prerequisites (GET /api/opportunities/:id/quote-readiness): refreshed by every CRM write. */
        quoteReadiness: (id: string) => ['opportunities', 'quote-readiness', id] as const,
        /** Billing summary and sub-opportunities (GET /api/opportunities/:id/billing): every opportunity write refreshes it. */
        billing: (id: string) => ['opportunities', 'billing', id] as const,
        /** The sub-opportunity editor's live totals (POST /api/opportunities/:id/sub-opportunities/preview). */
        subOpportunityPreview: (id: string, body: object) => ['opportunities', 'sub-opportunity-preview', id, body] as const,
    },
    /** Sub-opportunities (CRM-473): their list, records and the parents' billing. */
    subOpportunities: createEntityKeys('sub-opportunities'),
    quotations: createEntityKeys('quotations'),
    products: createEntityKeys('products'),
    referrals: createEntityKeys('referrals'),
    /**
     * A record's Related tab (`GET /api/related/:entityType/:id`): spans modules, so `useRelatedRecords` refreshes it
     * on any CRM write (crmSync), not through one module's key.
     */
    related: {
        all: ['related'] as const,
        record: (entityType: string, id: string) => ['related', entityType, id] as const,
        summary: (entityType: string, id: string, params: object) => ['related', entityType, id, 'summary', params] as const,
        page: (entityType: string, id: string, module: string, params: object) => ['related', entityType, id, 'page', module, params] as const,
        productOpportunities: (organizationId: string, product: object) => ['related', 'organization', organizationId, 'product-opportunities', product] as const,
    },
    pdfTemplates: {
        ...createEntityKeys('pdf-templates'),
        /** Field registry + line-item columns of a module (custom fields included). */
        fields: (module: string) => ['pdf-templates', 'fields', module] as const,
        /** Record (or sample) context the builder canvas renders with. */
        context: (module: string, recordId: string) => ['pdf-templates', 'context', module, recordId] as const,
        /** Each module's Print / PDF button text and tooltip (CRM-451). */
        printButtons: () => ['pdf-templates', 'print-buttons'] as const,
        /** Starter gallery designs of a module (CRM-432). */
        starters: (module: string) => ['pdf-templates', 'starters', module] as const,
        /** Saved sections / blocks library of a module. */
        saved: (module: string) => ['pdf-templates', 'saved', module] as const,
        /** Sample-data PDF of a saved template, per version (`updatedAt`) so an edit renders afresh. */
        preview: (id: string, updatedAt: string) => ['pdf-templates', 'preview', id, updatedAt] as const,
        /** Published versions of a template, newest first (CRM-367). */
        versions: (id: string) => ['pdf-templates', 'versions', id] as const,
        /** One version with its document (never changes once published). */
        version: (id: string, versionNo: number) => ['pdf-templates', 'version', id, versionNo] as const,
        /** Sample-data PDF of one version, or of the draft (`draft:<updatedAt>`), for Compare. */
        versionPreview: (id: string, which: string) => ['pdf-templates', 'version-preview', id, which] as const,
    },
    /** Admin › Users (`/api/admin/users`); `notifyCrmUpdate('/api/admin/users')` refreshes it. */
    users: {
        all: ['users'] as const,
        adminLists: () => ['users', 'admin', 'list'] as const,
        adminList: (params?: object) => ['users', 'admin', 'list', params ?? {}] as const,
        adminMeta: () => ['users', 'admin', 'meta'] as const,
        adminDetail: (id: number) => ['users', 'admin', 'detail', id] as const,
    },
    /** Admin › Integrations (`/api/admin/integrations`); `notifyCrmUpdate('/api/admin/integrations')` refreshes it. */
    integrations: {
        all: ['integrations'] as const,
        admin: () => ['integrations', 'admin'] as const,
        people: () => ['integrations', 'people'] as const,
        overview: () => ['integrations', 'overview'] as const,
        /** IndiaMART run log (INT-01): runs, one run's enquiries, enquiries by outcome. */
        indiamartRuns: () => ['integrations', 'indiamart', 'runs'] as const,
        indiamartRunItems: (runId: string) => ['integrations', 'indiamart', 'run-items', runId] as const,
        indiamartItems: (outcome: string) => ['integrations', 'indiamart', 'items', outcome] as const,
    },
    /** The signed-in user's own calendar connections (`/api/calendar-connections`); `notifyCrmUpdate` on that path refreshes them. */
    calendarConnections: {
        all: ['calendarConnections'] as const,
        own: () => ['calendarConnections', 'own'] as const,
    },
    /** Booking links (`/api/booking-links`, Calendar Phase 4); `notifyCrmUpdate('/api/booking-links')` refreshes them. */
    bookingLinks: {
        all: ['bookingLinks'] as const,
        access: () => ['bookingLinks', 'access'] as const,
        list: (scope: 'mine' | 'all') => ['bookingLinks', 'list', scope] as const,
        bookings: (id: string) => ['bookingLinks', 'bookings', id] as const,
        settings: () => ['bookingLinks', 'settings'] as const,
    },
    /** Email logging (`/api/email-logs`, Calendar Phase 4); `notifyCrmUpdate('/api/email-logs')` refreshes it. */
    emailLogs: {
        all: ['emailLogs'] as const,
        record: (module: string, recordId: string) => ['emailLogs', 'record', module, recordId] as const,
        own: () => ['emailLogs', 'own'] as const,
        admin: () => ['emailLogs', 'admin'] as const,
        person: (username: string) => ['emailLogs', 'person', username.toLowerCase()] as const,
    },
    /** The signed-in user's notifications (navbar bell); `notifyCrmUpdate('/api/notifications')` refreshes them. */
    notifications: {
        all: ['notifications'] as const,
        /** Pages of the bell list (an infinite query, newest first). */
        list: (params?: { unreadOnly?: boolean }) => ['notifications', 'list', params ?? {}] as const,
        /** The badge: polled every minute while the tab is visible. */
        unreadCount: () => ['notifications', 'unread-count'] as const,
    },
} as const;

export type QueryEntity = keyof typeof queryKeys;

/**
 * Maps a `notifyCrmUpdate` entity (services pass their endpoint, e.g. `/api/tickets`) to its query-key
 * namespace, or undefined when no queries are cached under it.
 */
export function queryEntityFromSync(entity?: string): QueryEntity | undefined {
    // Endpoints are kebab-case (`/api/pdf-templates`); query namespaces are camelCase (`pdfTemplates`).
    const name = entity
        ?.split('/')
        .filter(Boolean)
        .pop()
        ?.toLowerCase()
        .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    return name && name in queryKeys ? (name as QueryEntity) : undefined;
}

/**
 * Key of a Filter dialog's server count (`POST /<module>/count`): under the module's `lists()` key, so the module's
 * writes (which invalidate `all`) refresh the "N matching records" line and the "N match" chip. Shared by the
 * applied filter's count and the dialog's draft count, so applying a draft that was counted asks nothing again.
 * Screens without query keys (Admin › Audit Log) get a key of their own.
 */
export function tableFilterCountKey(scope: string, conditions: unknown) {
    const entity = queryEntityFromSync(scope);
    const keys = entity ? (queryKeys[entity] as Partial<EntityQueryKeys>) : undefined;
    const base: readonly unknown[] = keys?.lists ? keys.lists() : ['table-filter', scope];
    return [...base, 'filter-count', conditions ?? null] as const;
}
