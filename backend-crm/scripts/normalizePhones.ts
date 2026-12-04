import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Phone backfill (DAT-01 PR B; src/modules/duplicates/phoneBackfill.ts):
 *
 *   npm run phones:normalize                  dry run (the default): counts and lists, writes nothing
 *   npm run phones:normalize -- --dry-run     the same
 *   npm run phones:normalize -- --apply       rewrites the values, one audit entry per table (also when it stops partway)
 *
 * Rewrites stored phone numbers that aren't in E.164 form yet (Lead mobile / other phone, Contact mobile / office
 * phone / phone 3-5, Referral mobile) when they read as a valid number; unparseable values are listed and never
 * touched. Afterwards the duplicate rules' phone groups (`scanDuplicateGroups`) are right. Safe to run again (a second
 * run changes nothing) and next to users' saves (a row changed meanwhile is skipped). Not a start-up job: run it from
 * backend-crm with the production .env (DATABASE_URL), after a dry run.
 */

async function main(): Promise<void> {
    const { parsePhoneBackfillArgs, normalizeStoredPhones } = await import('../src/modules/duplicates/phoneBackfill.js');
    const { prisma } = await import('../src/config/prisma.js');
    const runId = randomUUID();
    try {
        const report = await normalizeStoredPhones({ ...parsePhoneBackfillArgs(process.argv.slice(2)), runId });
        for (const t of report.tables) {
            console.log(
                `${t.table}: ${t.checked} rows checked · ${t.rowsToRewrite} rows (${t.valuesToRewrite} values) to rewrite · ${t.unparseableCount} unparseable` +
                    (report.dryRun
                        ? ' · dry run, nothing written'
                        : ` · ${t.rewritten} rewritten (${t.valuesRewritten} values) · ${t.changedMeanwhile} changed meanwhile (skipped) · ${t.failed} failed`),
            );
            for (const u of t.unparseable) console.log(`  unparseable ${t.table}.${u.column} ${u.id}: ${JSON.stringify(u.value)}`);
            if (t.unparseableCount > t.unparseable.length) console.log(`  … and ${t.unparseableCount - t.unparseable.length} more unparseable values`);
            if (t.failed > 0) console.log(`  failed ${t.table} rows (run again to retry): ${t.failedIds.join(', ')}${t.failed > t.failedIds.length ? ' …' : ''}`);
        }
        console.log(report.dryRun ? 'Dry run. Run with --apply to rewrite the values.' : `Done (run ${report.runId}).`);
    } catch (err) {
        // The table it stopped in has an audit entry (outcome failed) under this run id.
        console.error(`Run ${runId} stopped; see its audit entries (MassAction ${runId}).`);
        throw err;
    } finally {
        await prisma.$disconnect();
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err: unknown) => {
        console.error(err instanceof Error ? err.message : err);
        process.exitCode = 1;
    });
}
