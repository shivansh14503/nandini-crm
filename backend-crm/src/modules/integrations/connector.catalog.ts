/**
 * The connectors of Admin › Integrations (admin plan INT-07, Jira CRM-274): every outside service the CRM talks to or
 * will talk to, in the order the All integrations tab shows them. Pure. Mirrored by frontend-crm/src/types/integration.types.ts
 * (contractSync.test.ts checks it).
 *
 * - live: built; the All integrations tab shows on / off, health, last run, last error and usage.
 * - coming_soon: the next plan item builds it (named in `planItem`).
 * - planned: a later phase.
 */

export const CONNECTOR_CATEGORIES = ['calendar', 'video', 'email', 'leads', 'messaging', 'telephony'] as const;
export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];

export const CONNECTOR_CATEGORY_LABELS: Readonly<Record<ConnectorCategory, string>> = {
    calendar: 'Calendar and email',
    video: 'Video meetings',
    email: 'Email checking',
    leads: 'Lead sources',
    messaging: 'Messaging',
    telephony: 'Phone calls',
};

export type ConnectorAvailability = 'live' | 'coming_soon' | 'planned';

export interface ConnectorDef {
    key: string;
    label: string;
    category: ConnectorCategory;
    description: string;
    availability: ConnectorAvailability;
    /** Admin plan item that builds or built it. */
    planItem: string;
    /**
     * Where it is set up: `calendar` = the Calendar & email tab (Google, Microsoft, Zoom: IntegrationProvider),
     * `overview` = the All integrations tab itself (Connector row). Null until it is built.
     */
    managedOn: 'calendar' | 'overview' | null;
}

export const CONNECTOR_CATALOG: readonly ConnectorDef[] = [
    {
        key: 'google',
        label: 'Google Workspace',
        category: 'calendar',
        description: 'Two-way calendar sync, Google Meet links, free/busy and email logging for company Gmail accounts.',
        availability: 'live',
        planItem: 'Calendar Phase 2',
        managedOn: 'calendar',
    },
    {
        key: 'microsoft',
        label: 'Microsoft 365',
        category: 'calendar',
        description: 'Two-way Outlook calendar sync, Teams links, free/busy and email logging for company Microsoft 365 mailboxes.',
        availability: 'live',
        planItem: 'Calendar Phase 2',
        managedOn: 'calendar',
    },
    {
        key: 'zoom',
        label: 'Zoom',
        category: 'video',
        description: 'Zoom meeting links on activities.',
        availability: 'coming_soon',
        planItem: 'Calendar Phase 3',
        managedOn: 'calendar',
    },
    {
        key: 'quickemailverification',
        label: 'QuickEmailVerification',
        category: 'email',
        description: 'Checks that an email address has a real mailbox when it is saved, and in bulk from Admin › Email Validation.',
        availability: 'live',
        planItem: 'INT-07',
        managedOn: 'overview',
    },
    {
        key: 'indiamart',
        label: 'IndiaMART',
        category: 'leads',
        description: 'IndiaMART buyer enquiries become leads within minutes, de-duplicated and auto-assigned.',
        availability: 'live',
        planItem: 'INT-01',
        managedOn: 'overview',
    },
    {
        key: 'whatsapp',
        label: 'WhatsApp Business',
        category: 'messaging',
        description: 'Send and receive WhatsApp messages from a record, with approved templates.',
        availability: 'planned',
        planItem: 'COM-03',
        managedOn: null,
    },
    {
        key: 'sms',
        label: 'SMS',
        category: 'messaging',
        description: 'Text messages from records and workflows through a DLT-registered provider.',
        availability: 'planned',
        planItem: 'COM-04',
        managedOn: null,
    },
    {
        key: 'telephony',
        label: 'Telephony',
        category: 'telephony',
        description: 'Click to call, call logging and recordings from a cloud phone system.',
        availability: 'planned',
        planItem: 'COM-05',
        managedOn: null,
    },
];

export const CONNECTOR_KEYS = CONNECTOR_CATALOG.map((c) => c.key);

/** Connectors whose secrets live in the Connector table (set up on the All integrations tab). */
export const HUB_CONNECTORS = ['quickemailverification', 'indiamart'] as const;
export type HubConnectorKey = (typeof HUB_CONNECTORS)[number];
export const isHubConnector = (value: unknown): value is HubConnectorKey => typeof value === 'string' && (HUB_CONNECTORS as readonly string[]).includes(value);

/** Days of usage the All integrations tab sums. */
export const USAGE_DAYS = 30;
/** Usage rows older than this are deleted by the nightly purge. */
export const USAGE_KEEP_DAYS = 400;

/** "abcd" of a secret for its hint; secrets shorter than 8 characters show nothing. */
export const last4 = (secret: string): string | null => (secret.length >= 8 ? secret.slice(-4) : null);

/** The AAD a connector's sealed secrets are bound to. */
export const connectorSecretsAad = (key: string): string => `Connector:${key}:secrets`;

/** A saved secret's hint (Connector.secretHintsJson): never the secret. */
export interface SecretHint {
    last4: string | null;
    updatedAt: string;
    updatedBy: string;
}

export function parseHints(json: string | null): Record<string, SecretHint> {
    if (!json) return {};
    try {
        return JSON.parse(json) as Record<string, SecretHint>;
    } catch {
        return {};
    }
}
