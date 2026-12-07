/**
 * Admin › Integrations hub (INT-07, Jira CRM-274). Mirrors backend modules/connectors (contractSync.test.ts checks the
 * catalog keys, categories and hub connectors).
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

export const HUB_CONNECTORS = ['quickemailverification'] as const;
export type HubConnectorKey = (typeof HUB_CONNECTORS)[number];

export type ConnectorAvailability = 'live' | 'coming_soon' | 'planned';
export type ConnectorHealth = 'ok' | 'warning' | 'error' | 'off' | 'not_configured' | 'unavailable';
export type QevKeySource = 'page' | 'server' | null;

export interface SecretHint {
    last4: string | null;
    updatedAt: string;
    updatedBy: string;
}

export interface QevSetup {
    keySource: QevKeySource;
    savedKey: SecretHint | null;
    serverKey: boolean;
    encryptionReady: boolean;
    serverEnabled: boolean;
    paused: boolean;
}

export interface Connector {
    key: string;
    label: string;
    category: ConnectorCategory;
    description: string;
    availability: ConnectorAvailability;
    planItem: string;
    managedOn: 'calendar' | 'hub' | null;
    enabled: boolean | null;
    health: ConnectorHealth;
    healthText: string;
    lastRunAt: string | null;
    lastOkAt: string | null;
    lastErrorAt: string | null;
    lastError: string | null;
    usage: { value: number; label: string } | null;
    setup?: QevSetup;
}

export interface QevKeyTest {
    ok: boolean;
    code: 'ok' | 'invalid_key' | 'out_of_credits' | 'rate_limited' | 'unreachable' | 'provider_error';
    message: string;
    remainingCredits: number | null;
    testedAt: string;
    keySource: QevKeySource | 'typed';
}
