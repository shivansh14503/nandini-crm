import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { systemHealthService } from './systemHealth.service.js';

/**
 * /api/admin/system-health (Monitoring admin area only) — Admin › Storage & Backups (admin plan DAT-07 / DAT-08, Jira
 * CRM-255 / CRM-256). Warning settings are the `system.healthWarnings` setting (`/api/admin/settings/system.healthWarnings`).
 *
 *   GET  /storage → StorageStatusDto: database size against the size limit in force (`limitSource`: an admin's own
 *                   limit, the SQL Server Express cap of 10 GB or 50 GB from SQL Server 2025, or none; data in use / limit;
 *                   the log file doesn't count), files, biggest tables (`tables.available: false` + `hint` without VIEW
 *                   DATABASE STATE), audit log size and growth, 90-day size history, projection, last 10 storage warnings
 *   GET  /backups → BackupStatusDto: last full / differential / log backup from msdb (`available: false`, `reason:
 *                   permission | error`, `hint` when msdb can't be read; `level: unknown` then), age of the full backup
 *                   against `maxAgeHours`, 30 most recent backups, restore drills (last, 10 recent, overdue after 90
 *                   days), last 10 backup warnings
 *   POST /restore-drills { performedOn, result, backupFinishedAt?, restoreMinutes?, stepsDone, note? } → 201
 *                   RestoreDrillDto (audited CREATE RestoreDrill)
 * The SQL Server reads are cached in the API process for 60 s. Invalid body → 400 VALIDATION_ERROR. Roles without the
 * Monitoring area → 403 (itself audited as ACCESS_DENIED).
 */
const router = Router();

router.use(authenticate, requireAdminArea('monitoring'));

router.get('/storage', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await systemHealthService.storage());
});

router.get('/backups', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await systemHealthService.backups());
});

router.post('/restore-drills', async (req: Request, res: Response) => {
    sendCreated(res, await systemHealthService.recordDrill(req.body, requireUser(req)), 'Restore drill logged');
});

export default router;
