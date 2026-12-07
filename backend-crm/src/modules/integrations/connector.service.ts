import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { secretBox } from '../../services/secretBox.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runInTransaction } from '../shared/transactions.js';
import { isProviderAvailable, testQevKey, type QevKeyTest } from '../email-verification/provider.js';
import { qevKeyState, type QevKeySource } from '../email-verification/qevKey.js';
import {
    CONNECTOR_CATALOG,
    USAGE_DAYS,
    connectorSecretsAad,
    last4,
    type ConnectorAvailability,
    type ConnectorCategory,
    type HubConnectorKey,
} from './connector.catalog.js';
import { flushConnectorCalls, reloadConnectors } from './connector.store.js';

/**
 * Admin › Integrations › All integrations (INT-07, Jira CRM-274 / CRM-275): one card per connector with on / off, health, last run, last error
 * and usage, read from where each connector keeps them (IntegrationProvider + CalendarConnection for Google and
 * Microsoft, Connector + ConnectorUsage for the ones set up on that tab). Secrets are write-only: no DTO carries one.
 */

/** ok: working; warning: works with a caveat; error: failing; off: switched off; not_configured: nothing set up; unavailable: not built yet. */
export type ConnectorHealth = 'ok' | 'warning' | 'error' | 'off' | 'not_configured' | 'unavailable';

export interface SecretHint {
    last4: string | null;
    updatedAt: string;
    updatedBy: string;
}

export interface QevSetupDto {
    /** Which key the checks use now. */
    keySource: QevKeySource;
    /** The key saved on this page (hint only). */
    savedKey: SecretHint | null;
    /** A QUICKEMAILVERIFICATION_API_KEY is set on the server (used while no key is saved here). */
    serverKey: boolean;
    /** INTEGRATIONS_ENCRYPTION_KEY is set (needed to save a key). */
    encryptionReady: boolean;
    /** EMAIL_VERIFICATION_ENABLED on the server: false = no email checks at all. */
    serverEnabled: boolean;
    /** Paused for an hour after running out of credits or being rate limited. */
    paused: boolean;
}

export interface ConnectorDto {
    key: string;
    label: string;
    category: ConnectorCategory;
    description: string;
    availability: ConnectorAvailability;
    planItem: string;
    managedOn: 'calendar' | 'overview' | null;
    /** On / off; null when it can't be switched (not built). */
    enabled: boolean | null;
    health: ConnectorHealth;
    /** One sentence on the health, for the card. */
    healthText: string;
    lastRunAt: string | null;
    lastOkAt: string | null;
    lastErrorAt: string | null;
    lastError: string | null;
    /** e.g. { value: 42, label: 'checks in the last 30 days' }. */
    usage: { value: number; label: string } | null;
    /** QuickEmailVerification only. */
    setup?: QevSetupDto;
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const latest = (...dates: (Date | null | undefined)[]): Date | null => dates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);

function parseHints(json: string | null): Record<string, SecretHint> {
    if (!json) return {};
    try {
        return JSON.parse(json) as Record<string, SecretHint>;
    } catch {
        return {};
    }
}

/** Google / Microsoft: from the provider row and the people it syncs. */
async function calendarStatuses(): Promise<Map<string, Omit<ConnectorDto, keyof (typeof CONNECTOR_CATALOG)[number]>>> {
    const [providers, groups, lastErrors] = await Promise.all([
        prisma.integrationProvider.findMany({
            select: { provider: true, enabled: true, clientId: true, secretsEnc: true, lastTestAt: true, lastTestOk: true, lastTestMessage: true, healthStatus: true, healthCode: true, healthAt: true },
        }),
        prisma.calendarConnection.groupBy({
            by: ['provider', 'status'],
            where: { status: { not: 'stopped' } },
            _count: { _all: true },
            _max: { lastSuccessAt: true, lastErrorAt: true },
        }),
        prisma.calendarConnection.findMany({
            where: { status: { not: 'stopped' }, lastErrorAt: { not: null } },
            orderBy: { lastErrorAt: 'desc' },
            select: { provider: true, lastErrorAt: true, lastErrorCode: true, lastErrorMessage: true },
            take: 20,
        }),
    ]);
    const out = new Map<string, Omit<ConnectorDto, keyof (typeof CONNECTOR_CATALOG)[number]>>();
    for (const key of ['google', 'microsoft']) {
        const p = providers.find((row) => row.provider === key);
        const mine = groups.filter((g) => g.provider === key);
        const people = mine.reduce((n, g) => n + g._count._all, 0);
        const failing = mine.filter((g) => g.status === 'error').reduce((n, g) => n + g._count._all, 0);
        const lastOk = latest(...mine.map((g) => g._max.lastSuccessAt), p?.healthStatus === 'ok' ? p.healthAt : null, p?.lastTestOk ? p.lastTestAt : null);
        const err = lastErrors.find((e) => e.provider === key);
        const appError = p?.healthStatus === 'error' ? p.healthAt : null;
        const testError = p?.lastTestOk === false ? p.lastTestAt : null;
        const lastErrorAt = latest(err?.lastErrorAt, appError, testError);
        const lastError =
            lastErrorAt && lastErrorAt === appError
                ? `${p?.healthCode ?? 'error'}: the company connection is failing`
                : lastErrorAt && lastErrorAt === testError
                  ? (p?.lastTestMessage ?? 'Test failed')
                  : err
                    ? `${err.lastErrorCode ?? 'error'}: ${err.lastErrorMessage ?? 'a person’s calendar failed'}`
                    : null;
        const configured = Boolean(p?.secretsEnc);
        let health: ConnectorHealth;
        let healthText: string;
        if (!configured) [health, healthText] = ['not_configured', 'Not set up yet.'];
        else if (!p?.enabled) [health, healthText] = ['off', 'Set up, switched off.'];
        else if (p.healthStatus === 'error') [health, healthText] = ['error', 'The company connection is failing. Open it to test the credentials.'];
        else if (failing > 0) [health, healthText] = ['warning', `${failing} ${failing === 1 ? 'person’s calendar is' : 'people’s calendars are'} failing.`];
        else [health, healthText] = ['ok', people ? 'Working.' : 'On, nobody is syncing yet.'];
        out.set(key, {
            enabled: configured ? Boolean(p?.enabled) : false,
            health,
            healthText,
            lastRunAt: iso(latest(lastOk, lastErrorAt)),
            lastOkAt: iso(lastOk),
            lastErrorAt: iso(lastErrorAt),
            lastError,
            usage: { value: people, label: people === 1 ? 'person syncing' : 'people syncing' },
        });
    }
    return out;
}

async function hubUsage(key: string, now: Date): Promise<number> {
    const since = new Date(`${new Date(now.getTime() - (USAGE_DAYS - 1) * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
    const agg = await prisma.connectorUsage.aggregate({ where: { connector: key, day: { gte: since } }, _sum: { calls: true } });
    return agg._sum.calls ?? 0;
}

async function qevStatus(now: Date): Promise<Omit<ConnectorDto, keyof (typeof CONNECTOR_CATALOG)[number]>> {
    const row = await prisma.connector.findUnique({ where: { key: 'quickemailverification' } });
    const hints = parseHints(row?.secretHintsJson ?? null);
    const state = qevKeyState();
    const serverEnabled = ENV.EMAIL_VERIFICATION.ENABLED;
    const paused = Boolean(state.key) && !isProviderAvailable();
    const setup: QevSetupDto = {
        keySource: state.source,
        savedKey: row?.secretsEnc && hints.apiKey ? hints.apiKey : null,
        serverKey: Boolean(ENV.EMAIL_VERIFICATION.QEV_API_KEY),
        encryptionReady: secretBox.ready(),
        serverEnabled,
        paused,
    };
    const recentError = row?.lastErrorAt && (!row.lastOkAt || row.lastErrorAt > row.lastOkAt);
    let health: ConnectorHealth;
    let healthText: string;
    if (!serverEnabled) [health, healthText] = ['off', 'Email checks are turned off on the server (EMAIL_VERIFICATION_ENABLED).'];
    else if (state.switchedOff) [health, healthText] = ['off', 'Switched off: only the free checks (address format, domain takes mail) run.'];
    else if (state.unreadable) [health, healthText] = ['error', 'The saved key can’t be opened (the encryption key changed). Save the key again.'];
    else if (!state.key) [health, healthText] = ['not_configured', 'No API key: only the free checks run. Add a key to check mailboxes too.'];
    else if (paused) [health, healthText] = ['warning', 'Paused for an hour: the account ran out of credits or was rate limited.'];
    else if (recentError) [health, healthText] = ['error', 'The last call failed. Test the key.'];
    else [health, healthText] = ['ok', state.source === 'server' ? 'Working, with the key set on the server. Save it here to manage it on this page.' : 'Working.'];
    const calls = await hubUsage('quickemailverification', now);
    return {
        enabled: row ? row.enabled : true,
        health,
        healthText,
        lastRunAt: iso(row?.lastRunAt),
        lastOkAt: iso(row?.lastOkAt),
        lastErrorAt: iso(row?.lastErrorAt),
        lastError: row?.lastError ?? null,
        usage: { value: calls, label: `${calls === 1 ? 'check' : 'checks'} in the last ${USAGE_DAYS} days` },
        setup,
    };
}

const UNAVAILABLE = (availability: ConnectorAvailability): Omit<ConnectorDto, keyof (typeof CONNECTOR_CATALOG)[number]> => ({
    enabled: null,
    health: 'unavailable',
    healthText: availability === 'coming_soon' ? 'Coming soon.' : 'Planned for a later release.',
    lastRunAt: null,
    lastOkAt: null,
    lastErrorAt: null,
    lastError: null,
    usage: null,
});

export const qevSaveSchema = z
    .object({
        enabled: z.boolean().optional(),
        /** Write-only. */
        apiKey: z.string().trim().min(8, 'The API key looks too short.').max(200).optional(),
    })
    .strict()
    .refine((b) => b.enabled !== undefined || b.apiKey !== undefined, { message: 'Nothing to save.' });

export const qevTestSchema = z.object({ apiKey: z.string().trim().min(8, 'The API key looks too short.').max(200).optional() }).strict();

const QEV: HubConnectorKey = 'quickemailverification';

export const connectorService = {
    async list(now: Date = new Date()): Promise<ConnectorDto[]> {
        await flushConnectorCalls();
        const [calendar, qev] = await Promise.all([calendarStatuses(), qevStatus(now)]);
        return CONNECTOR_CATALOG.map((def) => {
            const status = def.key === QEV ? qev : calendar.get(def.key) ?? UNAVAILABLE(def.availability);
            return { ...def, ...status };
        });
    },

    async get(key: string): Promise<ConnectorDto> {
        const found = (await connectorService.list()).find((c) => c.key === key);
        if (!found) throw HttpError.notFound('Connector not found');
        return found;
    },

    /** Saves the QuickEmailVerification key (sealed) and / or switches the connector on or off. Audited without the key. */
    async saveQev(body: z.infer<typeof qevSaveSchema>, user: AuthUser): Promise<ConnectorDto> {
        if (body.apiKey !== undefined && !secretBox.ready()) {
            throw new HttpError('Set INTEGRATIONS_ENCRYPTION_KEY on the server before saving a key here.', 503, { code: 'INTEGRATIONS_NOT_READY' });
        }
        await runInTransaction(async (tx) => {
            const before = await tx.connector.findUnique({ where: { key: QEV } });
            const hints = parseHints(before?.secretHintsJson ?? null);
            const data: { enabled?: boolean; secretsEnc?: string; keyId?: string | null; secretHintsJson?: string; updatedBy: string } = { updatedBy: user.username };
            const changes: Record<string, unknown> = {};
            if (body.enabled !== undefined && body.enabled !== (before?.enabled ?? true)) {
                data.enabled = body.enabled;
                changes.enabled = { from: before?.enabled ?? true, to: body.enabled };
            }
            if (body.apiKey !== undefined) {
                data.secretsEnc = secretBox.seal(JSON.stringify({ apiKey: body.apiKey }), connectorSecretsAad(QEV));
                data.keyId = secretBox.activeKid();
                data.secretHintsJson = JSON.stringify({ ...hints, apiKey: { last4: last4(body.apiKey), updatedAt: new Date().toISOString(), updatedBy: user.username } });
                changes.apiKey = before?.secretsEnc ? 'replaced' : 'added';
            }
            await tx.connector.upsert({ where: { key: QEV }, create: { key: QEV, ...data }, update: data });
            if (Object.keys(changes).length) {
                await auditService.record(tx, { entityType: 'Connector', entityId: QEV, action: before ? 'UPDATE' : 'CREATE', changedBy: user.username, changes });
            }
        });
        await reloadConnectors();
        return connectorService.get(QEV);
    },

    /** Removes the saved key: the server's key (if any) is used again. */
    async removeQevKey(user: AuthUser): Promise<ConnectorDto> {
        await runInTransaction(async (tx) => {
            const before = await tx.connector.findUnique({ where: { key: QEV } });
            if (!before?.secretsEnc) return;
            const hints = parseHints(before.secretHintsJson);
            delete hints.apiKey;
            await tx.connector.update({ where: { key: QEV }, data: { secretsEnc: null, keyId: null, secretHintsJson: JSON.stringify(hints), updatedBy: user.username } });
            await auditService.record(tx, { entityType: 'Connector', entityId: QEV, action: 'UPDATE', changedBy: user.username, changes: { apiKey: 'removed' } });
        });
        await reloadConnectors();
        return connectorService.get(QEV);
    },

    /** Tests a typed key, or the key the checks use now. One credit. The key is never echoed. */
    async testQev(body: z.infer<typeof qevTestSchema>): Promise<QevKeyTest & { testedAt: string; keySource: QevKeySource | 'typed' }> {
        const key = body.apiKey ?? qevKeyState().key;
        if (!key) throw new HttpError('There is no API key to test. Type one in first.', 409, { code: 'CONNECTOR_NOT_CONFIGURED' });
        const result = await testQevKey(key);
        return { ...result, testedAt: new Date().toISOString(), keySource: body.apiKey ? 'typed' : qevKeyState().source };
    },
};
