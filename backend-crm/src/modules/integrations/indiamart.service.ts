import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { secretBox } from '../../services/secretBox.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { loadAutoAssignment } from '../auto-assignment/autoAssign.setting.js';
import { runInTransaction } from '../shared/transactions.js';
import { USAGE_DAYS, connectorSecretsAad, last4, parseHints, type SecretHint } from './connector.catalog.js';
import type { ConnectorHealth } from './connector.service.js';
import { reloadConnectors } from './connector.store.js';
import { INDIAMART, MAX_ATTEMPTS } from './indiamart.intake.js';
import { isBehind, loadIndiamartState, nextScheduledAt, pullNow, runHistory, testIndiamartKey, type KeyTestResult } from './indiamart.pull.js';
import { indiamartSettingsSchema, readIndiamartSettings, type IndiamartSettings } from './indiamart.settings.js';

/**
 * IndiaMART on Admin › Integrations › All integrations (INT-01, Jira CRM-282): the card's status, the sealed Pull API
 * key, the settings, Pull now, the key test and the run log. The key is write-only: no DTO carries it.
 */

export interface ConnectorRunDto {
    id: string;
    trigger: string;
    triggeredBy: string | null;
    status: string;
    windowStart: string;
    windowEnd: string;
    startedAt: string;
    finishedAt: string | null;
    fetched: number;
    created: number;
    linked: number;
    skipped: number;
    failed: number;
    error: string | null;
}

export interface ConnectorItemDto {
    id: string;
    externalId: string;
    receivedAt: string;
    kind: string | null;
    senderName: string | null;
    summary: string | null;
    outcome: string;
    recordModule: string | null;
    recordId: string | null;
    /** The record's code and name, when it still exists. */
    recordLabel: string | null;
    error: string | null;
    attempts: number;
    /** A failed enquiry the pulls no longer retry. */
    givenUp: boolean;
    updatedAt: string;
}

export interface IndiamartSetupDto {
    savedKey: SecretHint | null;
    /** INTEGRATIONS_ENCRYPTION_KEY is set (needed to save a key). */
    encryptionReady: boolean;
    /** The saved key can't be opened (the encryption key changed). */
    unreadable: boolean;
    settings: IndiamartSettings;
    /** Lead auto-assignment (AUT-02) is on: its rules pick the owner, the card's person gets what they leave. */
    autoAssign: boolean;
    /** The latest pull (schedule or Pull now) that finished. */
    lastPull: ConnectorRunDto | null;
    /** A pull running now. */
    running: ConnectorRunDto | null;
    nextPullAt: string | null;
    /** Catching up after downtime (windows of 7 days, one every 5 minutes). */
    behind: boolean;
    /** Failed enquiries the next pulls retry. */
    retrying: number;
    /** Failed enquiries retried MAX_ATTEMPTS times: left for an admin. */
    givenUp: number;
}

export interface IndiamartStatus {
    enabled: boolean;
    health: ConnectorHealth;
    healthText: string;
    lastRunAt: string | null;
    lastOkAt: string | null;
    lastErrorAt: string | null;
    lastError: string | null;
    usage: { value: number; label: string };
    indiamart: IndiamartSetupDto;
}

type RunRow = Awaited<ReturnType<typeof prisma.connectorRun.findMany>>[number];

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export const toRunDto = (r: RunRow): ConnectorRunDto => ({
    id: r.id,
    trigger: r.trigger,
    triggeredBy: r.triggeredBy,
    status: r.status,
    windowStart: r.windowStart.toISOString(),
    windowEnd: r.windowEnd.toISOString(),
    startedAt: r.startedAt.toISOString(),
    finishedAt: iso(r.finishedAt),
    fetched: r.fetched,
    created: r.created,
    linked: r.linked,
    skipped: r.skipped,
    failed: r.failed,
    error: r.error,
});

/** The card's health, from the set-up and the latest pulls (pure). */
export function indiamartHealth(s: {
    encryptionReady: boolean;
    keySaved: boolean;
    unreadable: boolean;
    enabled: boolean;
    lastPull: Pick<ConnectorRunDto, 'status' | 'error'> | null;
    behind: boolean;
    givenUp: number;
    pullMinutes: number;
}): { health: ConnectorHealth; healthText: string } {
    if (!s.keySaved) return { health: 'not_configured', healthText: s.encryptionReady ? 'Add the Pull API key from IndiaMART Lead Manager to start.' : 'Set INTEGRATIONS_ENCRYPTION_KEY on the server, then add the Pull API key.' };
    if (s.unreadable) return { health: 'error', healthText: 'The saved key can’t be opened (the encryption key changed). Save the key again.' };
    if (!s.enabled) return { health: 'off', healthText: 'Set up, switched off: no enquiries are pulled.' };
    if (s.lastPull && s.lastPull.status !== 'ok') return { health: 'error', healthText: s.lastPull.error ? `The last pull failed: ${s.lastPull.error.replace(/^[a-z_]+: /, '')}` : 'The last pull failed.' };
    if (s.givenUp > 0) return { health: 'warning', healthText: `${s.givenUp} ${s.givenUp === 1 ? 'enquiry' : 'enquiries'} could not be added. See the run log.` };
    if (s.behind) return { health: 'warning', healthText: 'Catching up on the enquiries received while pulls weren’t running.' };
    if (!s.lastPull) return { health: 'ok', healthText: 'On. The first pull runs within a minute.' };
    return { health: 'ok', healthText: `Working. Pulls every ${s.pullMinutes} minutes.` };
}

interface ConnectorRowFacts {
    enabled: boolean;
    lastRunAt: Date | null;
    lastOkAt: Date | null;
    lastErrorAt: Date | null;
    lastError: string | null;
}

async function setupOf(now: Date): Promise<{ row: ConnectorRowFacts | null; setup: IndiamartSetupDto }> {
    const [row, state, history, autoAssignment, lastPull, running, retrying, givenUp] = await Promise.all([
        prisma.connector.findUnique({ where: { key: INDIAMART }, select: { enabled: true, secretsEnc: true, secretHintsJson: true, lastRunAt: true, lastOkAt: true, lastErrorAt: true, lastError: true } }),
        loadIndiamartState(),
        runHistory(),
        loadAutoAssignment(),
        prisma.connectorRun.findFirst({ where: { connector: INDIAMART, trigger: { not: 'test' }, status: { not: 'running' } }, orderBy: { startedAt: 'desc' } }),
        prisma.connectorRun.findFirst({ where: { connector: INDIAMART, status: 'running' }, orderBy: { startedAt: 'desc' } }),
        prisma.connectorItem.count({ where: { connector: INDIAMART, outcome: 'failed', attempts: { lt: MAX_ATTEMPTS } } }),
        prisma.connectorItem.count({ where: { connector: INDIAMART, outcome: 'failed', attempts: { gte: MAX_ATTEMPTS } } }),
    ]);
    const hints = parseHints(row?.secretHintsJson ?? null);
    const pulling = Boolean(state.enabled && state.apiKey);
    const next = pulling ? nextScheduledAt(history, state.settings) : null;
    return {
        row,
        setup: {
            savedKey: row?.secretsEnc && hints.apiKey ? hints.apiKey : null,
            encryptionReady: secretBox.ready(),
            unreadable: state.unreadable,
            settings: state.settings,
            autoAssign: autoAssignment.leads.enabled,
            lastPull: lastPull ? toRunDto(lastPull) : null,
            running: running ? toRunDto(running) : null,
            nextPullAt: pulling ? (next && next > now ? next : now).toISOString() : null,
            behind: isBehind(history),
            retrying,
            givenUp,
        },
    };
}

/** The card's status for the All integrations list. */
export async function indiamartStatus(now: Date): Promise<IndiamartStatus> {
    const since = new Date(now.getTime() - USAGE_DAYS * 86_400_000);
    const [{ row, setup }, enquiries] = await Promise.all([setupOf(now), prisma.connectorItem.count({ where: { connector: INDIAMART, createdAt: { gte: since } } })]);
    const enabled = row?.enabled ?? false;
    const { health, healthText } = indiamartHealth({
        encryptionReady: setup.encryptionReady,
        keySaved: Boolean(setup.savedKey),
        unreadable: setup.unreadable,
        enabled,
        lastPull: setup.lastPull,
        behind: setup.behind,
        givenUp: setup.givenUp,
        pullMinutes: setup.settings.pullMinutes,
    });
    return {
        enabled,
        health,
        healthText,
        lastRunAt: iso(row?.lastRunAt),
        lastOkAt: iso(row?.lastOkAt),
        lastErrorAt: iso(row?.lastErrorAt),
        lastError: row?.lastError ?? null,
        usage: { value: enquiries, label: `${enquiries === 1 ? 'enquiry' : 'enquiries'} in the last ${USAGE_DAYS} days` },
        indiamart: setup,
    };
}

// ── Saving ────────────────────────────────────────────────────────────────────────────────────────────────────

const keySchema = z.string().trim().min(20, 'The key looks too short. Copy the whole Pull API key.').max(200);

export const indiamartSaveSchema = z
    .object({
        enabled: z.boolean().optional(),
        /** Write-only. */
        apiKey: keySchema.optional(),
        settings: indiamartSettingsSchema.optional(),
    })
    .strict()
    .refine((b) => b.enabled !== undefined || b.apiKey !== undefined || b.settings !== undefined, { message: 'Nothing to save.' });

export const indiamartTestSchema = z.object({ apiKey: keySchema.optional() }).strict();

export const runsQuerySchema = z.object({ before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict();
export const itemsQuerySchema = z.object({ outcome: z.enum(['created', 'linked', 'skipped', 'failed']).optional() }).strict();
export const runParamSchema = z.object({ id: z.string().uuid() });

/** The owner is an active person (not a group login) and every rule names an active Product Category. */
async function checkSettings(settings: IndiamartSettings): Promise<void> {
    if (settings.owner) {
        const user = await prisma.user.findFirst({ where: { username: settings.owner, isActive: true, isGroupUser: false }, select: { username: true } });
        if (!user) throw HttpError.badRequest('Select an active user.', [{ message: 'Select an active user.', path: ['settings', 'owner'] }]);
        settings.owner = user.username;
    }
    const categories = [...new Set(settings.productMap.map((r) => r.category))];
    if (categories.length) {
        const active = await prisma.dropdownOption.findMany({
            where: { value: { in: categories }, isActive: true, category: { key: 'shared_product_category', deletedAt: null } },
            select: { value: true },
        });
        const known = new Set(active.map((o) => o.value));
        const index = settings.productMap.findIndex((r) => !known.has(r.category));
        if (index >= 0) throw HttpError.badRequest('Pick an active Product Category.', [{ message: 'Pick an active Product Category.', path: ['settings', 'productMap', String(index), 'category'] }]);
    }
}

function settingsChanges(before: IndiamartSettings, after: IndiamartSettings): Record<string, unknown> {
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(after) as (keyof IndiamartSettings)[]) {
        if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes[key] = { from: before[key], to: after[key] };
    }
    return changes;
}

export const indiamartService = {
    /** Saves the key (sealed), the settings and / or on / off. Switching on needs a saved key. Audited without the key. */
    async save(body: z.infer<typeof indiamartSaveSchema>, user: AuthUser): Promise<void> {
        if (body.apiKey !== undefined && !secretBox.ready()) {
            throw new HttpError('Set INTEGRATIONS_ENCRYPTION_KEY on the server before saving a key here.', 503, { code: 'INTEGRATIONS_NOT_READY' });
        }
        if (body.settings) await checkSettings(body.settings);
        await runInTransaction(async (tx) => {
            const before = await tx.connector.findUnique({ where: { key: INDIAMART } });
            const hints = parseHints(before?.secretHintsJson ?? null);
            const data: { enabled?: boolean; secretsEnc?: string; keyId?: string | null; secretHintsJson?: string; settingsJson?: string; updatedBy: string } = { updatedBy: user.username };
            const changes: Record<string, unknown> = {};
            const wasEnabled = before?.enabled ?? false;
            if (body.enabled === true && !before?.secretsEnc && body.apiKey === undefined) {
                throw new HttpError('Save the Pull API key before switching IndiaMART on.', 409, { code: 'CONNECTOR_NOT_CONFIGURED' });
            }
            if (body.enabled !== undefined && body.enabled !== wasEnabled) {
                data.enabled = body.enabled;
                changes.enabled = { from: wasEnabled, to: body.enabled };
            }
            if (body.apiKey !== undefined) {
                data.secretsEnc = secretBox.seal(JSON.stringify({ apiKey: body.apiKey }), connectorSecretsAad(INDIAMART));
                data.keyId = secretBox.activeKid();
                data.secretHintsJson = JSON.stringify({ ...hints, apiKey: { last4: last4(body.apiKey), updatedAt: new Date().toISOString(), updatedBy: user.username } });
                changes.apiKey = before?.secretsEnc ? 'replaced' : 'added';
            }
            if (body.settings) {
                const settingChanges = settingsChanges(readIndiamartSettings(before?.settingsJson), body.settings);
                if (Object.keys(settingChanges).length) {
                    data.settingsJson = JSON.stringify(body.settings);
                    Object.assign(changes, settingChanges);
                }
            }
            // A new connector starts switched off until it is switched on (the first key save switches it on).
            const created = { key: INDIAMART, enabled: body.enabled ?? body.apiKey !== undefined, ...data };
            if (!before && created.enabled) changes.enabled = { from: false, to: true };
            await tx.connector.upsert({ where: { key: INDIAMART }, create: created, update: data });
            if (Object.keys(changes).length) {
                await auditService.record(tx, { entityType: 'Connector', entityId: INDIAMART, action: before ? 'UPDATE' : 'CREATE', changedBy: user.username, changes });
            }
        });
        await reloadConnectors();
    },

    /** Removes the saved key and switches IndiaMART off (enquiries already added stay). */
    async removeKey(user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            const before = await tx.connector.findUnique({ where: { key: INDIAMART } });
            if (!before?.secretsEnc) return;
            const hints = parseHints(before.secretHintsJson);
            delete hints.apiKey;
            await tx.connector.update({ where: { key: INDIAMART }, data: { secretsEnc: null, keyId: null, secretHintsJson: JSON.stringify(hints), enabled: false, updatedBy: user.username } });
            const changes: Record<string, unknown> = { apiKey: 'removed' };
            if (before.enabled) changes.enabled = { from: true, to: false };
            await auditService.record(tx, { entityType: 'Connector', entityId: INDIAMART, action: 'UPDATE', changedBy: user.username, changes });
        });
        await reloadConnectors();
    },

    test(body: z.infer<typeof indiamartTestSchema>, user: AuthUser): Promise<KeyTestResult> {
        return testIndiamartKey(body.apiKey, user.username);
    },

    /** Pull now: the run that started (it carries on in the background). */
    async pull(user: AuthUser): Promise<ConnectorRunDto> {
        const id = await pullNow(user.username);
        return toRunDto(await prisma.connectorRun.findUniqueOrThrow({ where: { id } }));
    },

    /** The run log, newest first (tests included). */
    async runs(query: z.infer<typeof runsQuerySchema>): Promise<ConnectorRunDto[]> {
        const rows = await prisma.connectorRun.findMany({
            where: { connector: INDIAMART, ...(query.before ? { startedAt: { lt: query.before } } : {}) },
            orderBy: { startedAt: 'desc' },
            take: query.limit ?? 25,
        });
        return rows.map(toRunDto);
    },

    /** The enquiries a run handled (last handled by it), oldest first. */
    async runItems(runId: string): Promise<ConnectorItemDto[]> {
        const run = await prisma.connectorRun.findFirst({ where: { id: runId, connector: INDIAMART }, select: { id: true } });
        if (!run) throw HttpError.notFound('Run not found');
        return itemDtos(await prisma.connectorItem.findMany({ where: { runId }, orderBy: { receivedAt: 'asc' }, take: 500 }));
    },

    /** Enquiries by outcome (the card's "could not be added" list), newest first. */
    async items(query: z.infer<typeof itemsQuerySchema>): Promise<ConnectorItemDto[]> {
        return itemDtos(
            await prisma.connectorItem.findMany({ where: { connector: INDIAMART, ...(query.outcome ? { outcome: query.outcome } : {}) }, orderBy: { receivedAt: 'desc' }, take: 200 }),
        );
    },

    /** A failed enquiry the pulls gave up on is retried by the next pull. */
    async retryItem(id: string, user: AuthUser): Promise<ConnectorItemDto> {
        const item = await prisma.connectorItem.findFirst({ where: { id, connector: INDIAMART } });
        if (!item) throw HttpError.notFound('Enquiry not found');
        if (item.outcome !== 'failed' || !item.payloadJson) throw HttpError.conflict('Only an enquiry that could not be added can be retried.');
        const updated = await runInTransaction(async (tx) => {
            const row = await tx.connectorItem.update({ where: { id }, data: { attempts: 0 } });
            await auditService.record(tx, { entityType: 'Connector', entityId: INDIAMART, action: 'UPDATE', changedBy: user.username, changes: { retryEnquiry: item.externalId } });
            return row;
        });
        return (await itemDtos([updated]))[0] as ConnectorItemDto;
    },
};

type ItemRow = Awaited<ReturnType<typeof prisma.connectorItem.findMany>>[number];

async function itemDtos(rows: ItemRow[]): Promise<ConnectorItemDto[]> {
    const ids = (module: string) => [...new Set(rows.filter((r) => r.recordModule === module && r.recordId).map((r) => r.recordId as string))];
    const [leads, contacts, organizations] = await Promise.all([
        ids('leads').length ? prisma.lead.findMany({ where: { id: { in: ids('leads') }, isDeleted: false }, select: { id: true, leadCode: true, name: true } }) : [],
        ids('contacts').length ? prisma.contact.findMany({ where: { id: { in: ids('contacts') }, isDeleted: false }, select: { id: true, contactCode: true, name: true } }) : [],
        ids('organizations').length
            ? prisma.organization.findMany({ where: { id: { in: ids('organizations') }, isDeleted: false }, select: { id: true, accountCode: true, organizationName: true } })
            : [],
    ]);
    const labels = new Map<string, string>([
        ...leads.map((r) => [`leads:${r.id}`, `${r.leadCode} ${r.name}`] as const),
        ...contacts.map((r) => [`contacts:${r.id}`, `${r.contactCode} ${r.name}`] as const),
        ...organizations.map((r) => [`organizations:${r.id}`, `${r.accountCode} ${r.organizationName}`] as const),
    ]);
    return rows.map((r) => ({
        id: r.id,
        externalId: r.externalId,
        receivedAt: r.receivedAt.toISOString(),
        kind: r.kind,
        senderName: r.senderName,
        summary: r.summary,
        outcome: r.outcome,
        recordModule: r.recordModule,
        recordId: r.recordId,
        recordLabel: r.recordModule && r.recordId ? (labels.get(`${r.recordModule}:${r.recordId}`) ?? null) : null,
        error: r.error,
        attempts: r.attempts,
        givenUp: r.outcome === 'failed' && r.attempts >= MAX_ATTEMPTS,
        updatedAt: r.updatedAt.toISOString(),
    }));
}
