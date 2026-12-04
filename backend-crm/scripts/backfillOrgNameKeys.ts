import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Organization name key backfill (DAT-02; src/modules/organizations/orgNameKeyBackfill.ts):
 *
 *   npm run orgs:namekeys                  dry run (the default): counts, writes nothing
 *   npm run orgs:namekeys -- --dry-run     the same
 *   npm run orgs:namekeys -- --apply       fills / rewrites the keys, one audit entry per run (also when it stops partway)
 *
 * Fills `Organization.nameKey` / `tradeNameKey` (the duplicate finder's "Same company name" groups) for rows saved
 * before the keys existed. Run it once after deploying DAT-02 PR 1, and again whenever `canonicalizeOrgName`
 * (src/utils/organizationName.ts) changes. Safe to run again and next to users' saves. Not a start-up job: run it from
 * backend-crm with the production .env (DATABASE_URL), after a dry run.
 */

async function main(): Promise<void> {
    const { parseNameKeyArgs, backfillOrganizationNameKeys } = await import('../src/modules/organizations/orgNameKeyBackfill.js');
    const { prisma } = await import('../src/config/prisma.js');
    const runId = randomUUID();
    try {
        const r = await backfillOrganizationNameKeys({ ...parseNameKeyArgs(process.argv.slice(2)), runId });
        console.log(
            `Organization: ${r.checked} rows checked · ${r.toRewrite} to fill or rewrite` +
                (r.dryRun ? ' · dry run, nothing written' : ` · ${r.rewritten} written · ${r.changedMeanwhile} changed meanwhile (skipped) · ${r.failed} failed`),
        );
        if (r.failed > 0) console.log(`  failed rows (run again to retry): ${r.failedIds.join(', ')}${r.failed > r.failedIds.length ? ' …' : ''}`);
        console.log(r.dryRun ? 'Dry run. Run with --apply to write the keys.' : `Done (run ${r.runId}).`);
    } catch (err) {
        console.error(`Run ${runId} stopped; see its audit entry (MassAction ${runId}).`);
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
