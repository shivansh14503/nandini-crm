import type { prisma, TransactionClient } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { ModuleFieldConfig } from '../../form-configs/customFieldValidator.js';
import type { MergeModel } from '../../shared/mergedRecords.js';
import type { MergeEmailRow } from '../recordMerge.emails.js';
import type { Dto, MergeIssue, MergeSide } from '../recordMerge.fields.js';
import type { MergeModule } from '../recordMerge.modules.js';

export type Db = TransactionClient | typeof prisma;

/** A lead, contact or organization row as the merge reads it (any state), with its email rows. */
export interface MergeRow {
    id: string;
    isDeleted: boolean;
    mergedIntoId: string | null;
    assignedTo: string | null;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
    [column: string]: unknown;
}

/** What the survivor's update is built from. */
export interface SurvivorWriteArgs {
    merged: Dto;
    groupSides: Record<string, MergeSide>;
    survivor: MergeRow;
    loser: MergeRow;
    user: AuthUser;
    fieldConfig: ModuleFieldConfig;
    /** Keys whose value comes from the loser (the custom field checks run for those). */
    submitted: Set<string>;
}

export interface SurvivorWrite {
    /** Columns to write (only the changed ones are written). */
    data: Record<string, unknown>;
    /** Values for the duplicate rules (the email list is added by the runner). */
    ruleValues: Record<string, unknown>;
}

/** Per-module part of a record merge (admin plan DAT-02, build spec §4.1). */
export interface MergeAdapter {
    module: MergeModule;
    /** `lockRecords` entity, and the merged-record model. */
    entity: 'lead' | 'contact' | 'organization';
    model: MergeModel;
    /** Audit entity type, also the table name in the manifest. */
    auditEntity: 'Lead' | 'Contact' | 'Organization';
    load(db: Db, id: string): Promise<MergeRow | null>;
    toDto(row: MergeRow): Dto;
    emails(row: MergeRow): MergeEmailRow[];
    label(row: MergeRow): string;
    code(row: MergeRow): string;
    survivorData(tx: TransactionClient, args: SurvivorWriteArgs): Promise<SurvivorWrite>;
    /** Blockers and warnings that read only the two rows. */
    checks(survivor: MergeRow, loser: MergeRow): { blockers: MergeIssue[]; warnings: MergeIssue[] };
    /** Lock keys besides the two records (primary-contact keys). */
    extraLocks(survivor: MergeRow, loser: MergeRow): string[];
    /** Extra edit check on a record (organizations: the Inactive lock). */
    assertEditable?(user: AuthUser, row: MergeRow): void;
}

/** The Prisma delegate of a merge model, as the runner uses it. */
export interface MergeDelegate {
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
    findUnique(args: { where: { id: string }; select?: Record<string, boolean> }): Promise<Record<string, unknown> | null>;
}

export const delegateOf = (db: Db, model: MergeModel): MergeDelegate => (db as unknown as Record<MergeModel, MergeDelegate>)[model];

/** EntityEmail rows of a loaded record, in order. */
export function emailRowsOf(rows: unknown): MergeEmailRow[] {
    return ((rows as MergeEmailRow[] | undefined) ?? []).map((row) => ({
        id: row.id,
        email: row.email,
        isPrimary: row.isPrimary,
        isOptedOut: row.isOptedOut,
        isInvalidBounce: row.isInvalidBounce,
        sortOrder: row.sortOrder,
        verificationStatus: row.verificationStatus ?? null,
    }));
}
