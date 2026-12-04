import { z } from 'zod';
import type { TransactionClient } from '../../config/prisma.js';
import type { EntityEmail } from '../../generated/prisma/client.js';
import { optionalEmail } from '../../validators/common.js';

/** `CorporateEmail` from frontend-crm/src/types/organization.types.ts. */
export interface CorporateEmailDto {
    id: string;
    email: string;
    isPrimary: boolean;
    isOptedOut: boolean;
    isInvalidBounce: boolean;
    /** Automatic check result (`valid` | `risky` | `invalid`); null = not checked yet or undecided. Read-only. */
    verificationStatus: string | null;
    verificationReason: string | null;
    verifiedAt: string | null;
}

export const MAX_EMAILS_PER_RECORD = 20;

/** One row of an email list as the forms send it (ids are client-generated and ignored). */
export const corporateEmailInputSchema = z.object({
    id: z.string().optional(),
    email: optionalEmail,
    isPrimary: z.boolean().default(false),
    isOptedOut: z.boolean().default(false),
    isInvalidBounce: z.boolean().default(false),
});

export const corporateEmailListSchema = z
    .array(corporateEmailInputSchema)
    .max(MAX_EMAILS_PER_RECORD, { message: `At most ${MAX_EMAILS_PER_RECORD} email addresses are allowed.` });

export type CorporateEmailInput = z.infer<typeof corporateEmailInputSchema>;

export interface NormalizedEmail {
    email: string;
    isPrimary: boolean;
    isOptedOut: boolean;
    isInvalidBounce: boolean;
}

/**
 * Drops blank rows, de-duplicates addresses (case-insensitively) and guarantees exactly one primary
 * whenever at least one address remains, mirroring the frontend's RhfEmailList behaviour.
 */
export function normalizeEmails(rows: readonly CorporateEmailInput[] | undefined): NormalizedEmail[] {
    const seen = new Set<string>();
    const result: NormalizedEmail[] = [];
    for (const row of rows ?? []) {
        const email = row.email?.trim().toLowerCase();
        if (!email || seen.has(email)) continue;
        seen.add(email);
        result.push({ email, isPrimary: row.isPrimary, isOptedOut: row.isOptedOut, isInvalidBounce: row.isInvalidBounce });
    }
    const primaryIndex = Math.max(result.findIndex((row) => row.isPrimary), 0);
    return result.map((row, index) => ({ ...row, isPrimary: result.length > 0 && index === primaryIndex }));
}

export function toEmailDtos(rows: readonly EntityEmail[] | undefined): CorporateEmailDto[] {
    return [...(rows ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((row) => ({
            id: row.id,
            email: row.email,
            isPrimary: row.isPrimary,
            isOptedOut: row.isOptedOut,
            isInvalidBounce: row.isInvalidBounce,
            verificationStatus: row.verificationStatus,
            verificationReason: row.verificationReason,
            verifiedAt: row.verifiedAt?.toISOString() ?? null,
        }));
}

export type EmailOwner = { organizationId: string } | { contactId: string } | { leadId: string } | { referralId: string };

/**
 * Replaces an owner's email list (delete + insert) inside the caller's transaction. Addresses that were already
 * on the record keep their verification result; an address already checked on another record takes that result
 * (an address in the database counts as checked); the rest start unchecked (see `queueEmailVerification`).
 * `isNew`: the owner was created in this transaction, so it has no emails yet and the read and delete of its old
 * list are skipped (CRM-170).
 */
export async function replaceEmails(tx: TransactionClient, owner: EmailOwner, emails: readonly NormalizedEmail[], { isNew = false } = {}): Promise<void> {
    if (isNew && emails.length === 0) return;
    const select = { email: true, verificationStatus: true, verificationReason: true, verifiedAt: true } as const;
    const previous = isNew ? [] : await tx.entityEmail.findMany({ where: owner, select });
    const verificationByEmail = new Map(previous.map(({ email, ...verification }) => [email, verification]));
    const unknown = emails.map((row) => row.email).filter((email) => !verificationByEmail.has(email));
    if (unknown.length > 0) {
        const known = await tx.entityEmail.findMany({
            where: { email: { in: unknown }, verificationStatus: { not: null } },
            orderBy: { verifiedAt: 'desc' },
            select,
        });
        for (const { email, ...verification } of known) {
            if (!verificationByEmail.has(email)) verificationByEmail.set(email, verification);
        }
    }
    if (!isNew) await tx.entityEmail.deleteMany({ where: owner });
    if (emails.length === 0) return;
    await tx.entityEmail.createMany({
        data: emails.map((row, index) => ({ ...row, ...verificationByEmail.get(row.email), ...owner, sortOrder: index })),
    });
}

/**
 * The email lists of records created in this transaction, in one lookup and one insert per batch (an import chunk's bulk
 * save, CRM-179): each list as `replaceEmails(…, { isNew: true })` writes it.
 */
export async function insertEmailsOfNewRecords(tx: TransactionClient, lists: readonly { owner: EmailOwner; emails: readonly NormalizedEmail[] }[]): Promise<void> {
    const addresses = [...new Set(lists.flatMap((list) => list.emails.map((row) => row.email)))];
    if (addresses.length === 0) return;
    const known = await tx.entityEmail.findMany({
        where: { email: { in: addresses }, verificationStatus: { not: null } },
        orderBy: { verifiedAt: 'desc' },
        select: { email: true, verificationStatus: true, verificationReason: true, verifiedAt: true },
    });
    const verificationByEmail = new Map<string, Omit<(typeof known)[number], 'email'>>();
    for (const { email, ...verification } of known) {
        if (!verificationByEmail.has(email)) verificationByEmail.set(email, verification);
    }
    const rows = lists.flatMap(({ owner, emails }) =>
        emails.map((row, index) => ({ ...row, ...verificationByEmail.get(row.email), ...owner, sortOrder: index })),
    );
    // 13 columns a row: stay under SQL Server's 2,100 parameters per statement.
    for (let i = 0; i < rows.length; i += EMAIL_INSERT_BATCH) await tx.entityEmail.createMany({ data: rows.slice(i, i + EMAIL_INSERT_BATCH) });
}

const EMAIL_INSERT_BATCH = 150;

/** Prisma `include` / `orderBy` fragment for loading a record's emails in display order. */
export const emailsInclude = { orderBy: { sortOrder: 'asc' } } as const;
