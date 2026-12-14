import webpush from 'web-push';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { secretBox } from '../../services/secretBox.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { currentSenderEmail } from '../email/email.settings.js';
import { connectorSecretsAad } from '../integrations/connector.catalog.js';

/**
 * The VAPID key pair browser push is signed with (admin plan COM-02, Jira CRM-338). WEB_PUSH_PUBLIC_KEY /
 * WEB_PUSH_PRIVATE_KEY win; without them the CRM generates a pair once and keeps it in the `Connector` row `web-push`
 * (public key in settingsJson, private key sealed with INTEGRATIONS_ENCRYPTION_KEY). Without either push is off.
 * Every browser subscribes with the public key: a new pair means every browser has to turn push on again.
 */

export const WEB_PUSH_CONNECTOR = 'web-push';

export interface PushKeys {
    publicKey: string;
    privateKey: string;
    subject: string;
    source: 'env' | 'generated';
}

/** Why push is off, for the screens (null when it works). */
export type PushOffReason = 'no_keys' | 'keys_unreadable' | null;

let cached: { keys: PushKeys | null; reason: PushOffReason } | null = null;
let loading: Promise<{ keys: PushKeys | null; reason: PushOffReason }> | null = null;

/**
 * WEB_PUSH_SUBJECT, else `mailto:` of the CRM's sender address, else the CRM's own https address (push services take
 * an https: URL or a mailto: contact). Never a made-up address.
 */
export function pushSubject(sender: string | null = currentSenderEmail(), appUrl: string = ENV.MAIL.APP_PUBLIC_URL): string {
    if (ENV.WEB_PUSH.SUBJECT) return ENV.WEB_PUSH.SUBJECT;
    if (sender) return `mailto:${sender}`;
    return `https://${new URL(appUrl).host}`;
}

const AAD = connectorSecretsAad(WEB_PUSH_CONNECTOR);

async function readOrCreate(): Promise<{ keys: PushKeys | null; reason: PushOffReason }> {
    if (ENV.WEB_PUSH.PUBLIC_KEY && ENV.WEB_PUSH.PRIVATE_KEY) {
        return { keys: { publicKey: ENV.WEB_PUSH.PUBLIC_KEY, privateKey: ENV.WEB_PUSH.PRIVATE_KEY, subject: pushSubject(), source: 'env' }, reason: null };
    }
    if (!secretBox.ready()) return { keys: null, reason: 'no_keys' };

    const opened = async () => {
        const row = await prisma.connector.findUnique({ where: { key: WEB_PUSH_CONNECTOR }, select: { secretsEnc: true, keyId: true, settingsJson: true } });
        if (!row) return null;
        try {
            const { publicKey } = JSON.parse(row.settingsJson ?? '{}') as { publicKey?: string };
            const { privateKey } = JSON.parse(secretBox.open(row.secretsEnc ?? '', AAD)) as { privateKey?: string };
            if (!publicKey || !privateKey) return { keys: null, reason: 'keys_unreadable' as const };
            return { keys: { publicKey, privateKey, subject: pushSubject(), source: 'generated' as const }, reason: null };
        } catch {
            return { keys: null, reason: 'keys_unreadable' as const };
        }
    };

    const stored = await opened();
    if (stored) return stored;
    const pair = webpush.generateVAPIDKeys();
    try {
        await prisma.connector.create({
            data: {
                key: WEB_PUSH_CONNECTOR,
                secretsEnc: secretBox.seal(JSON.stringify({ privateKey: pair.privateKey }), AAD),
                keyId: secretBox.activeKid(),
                settingsJson: JSON.stringify({ publicKey: pair.publicKey }),
                updatedBy: 'system',
            },
        });
        logger.info('Generated the browser push (VAPID) key pair');
    } catch (err) {
        // Another process created it first: use theirs.
        if (!isUniqueViolation(err)) throw err;
    }
    return (await opened()) ?? { keys: null, reason: 'keys_unreadable' };
}

/** The key pair in force (generated on first use), or null with the reason. Read once per process. */
export async function pushKeys(): Promise<{ keys: PushKeys | null; reason: PushOffReason }> {
    if (cached) return cached;
    loading ??= readOrCreate()
        .then((result) => {
            cached = result;
            return result;
        })
        .catch((err) => {
            logger.warn({ err: (err as Error).message }, 'Browser push keys could not be read');
            return { keys: null, reason: 'keys_unreadable' as const };
        })
        .finally(() => {
            loading = null;
        });
    return loading;
}

/** Tests: forget the cached pair. */
export function forgetPushKeysForTests(): void {
    cached = null;
}
