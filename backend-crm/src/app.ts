import type { Server } from 'node:http';
import express, { type Express, type Request, type Response } from 'express';
import cors from 'cors';
import { compressionMiddleware } from './middlewares/compression.js';
import { requireSessionToken } from './middlewares/authMiddleware.js';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { ENV } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, prisma, startDatabaseKeepAlive, stopDatabaseKeepAlive } from './config/prisma.js';
import { connectRedis, isRedisReady, redis } from './config/redis.js';
import { cacheService } from './services/cache.service.js';
import { auditContextMiddleware, REQUEST_ID_HEADER } from './services/auditContext.js';
import authRouter from './modules/auth/auth.routes.js';
import productRouter from './modules/products/product.routes.js';
import organizationRouter from './modules/organizations/organization.routes.js';
import contactRouter from './modules/contacts/contact.routes.js';
import leadRouter from './modules/leads/lead.routes.js';
import opportunityRouter from './modules/opportunities/opportunity.routes.js';
import subOpportunityRouter from './modules/sub-opportunities/subOpportunity.routes.js';
import quotationRouter from './modules/quotations/quotation.routes.js';
import ticketRouter from './modules/tickets/ticket.routes.js';
import contractRouter from './modules/contracts/contract.routes.js';
import developmentProjectRouter from './modules/development-projects/devProject.routes.js';
import activityRouter from './modules/activities/activity.routes.js';
import documentRouter from './modules/documents/document.routes.js';
import referralRouter from './modules/referrals/referral.routes.js';
import searchRouter from './modules/search/search.routes.js';
import lookupRouter from './modules/lookups/lookup.routes.js';
import relatedRouter from './modules/related/related.routes.js';
import cityRouter from './modules/cities/city.routes.js';
import auditRouter from './modules/audit/audit.routes.js';
import auditAdminRouter from './modules/audit/auditAdmin.routes.js';
import importRouter from './modules/imports/import.routes.js';
import formConfigRouter from './modules/form-configs/formConfig.routes.js';
import documentSeriesRouter from './modules/document-series/documentSeries.routes.js';
import companyFormatsRouter from './modules/company-formats/companyFormats.routes.js';
import companySettingsRouter from './modules/company-settings/companySettings.routes.js';
import companyBrandingRouter from './modules/company-settings/companyBranding.public.routes.js';
import holidayRouter from './modules/holidays/holiday.routes.js';
import emailValidationRouter from './modules/email-verification/emailValidation.routes.js';
import { resumeEmailValidationRuns } from './modules/email-verification/emailValidation.admin.service.js';
import massActionRouter from './modules/mass-actions/massAction.routes.js';
import bulkUpdateRouter from './modules/mass-actions/bulkUpdate.routes.js';
import duplicateRouter from './modules/duplicates/duplicate.routes.js';
import recordMergeRouter from './modules/record-merge/recordMerge.routes.js';
import duplicateRulesAdminRouter from './modules/duplicates/duplicateRules.admin.routes.js';
import { startMassActionResume, stopMassActionResume } from './modules/mass-actions/massAction.service.js';
import { startRecordMergeResume, stopRecordMergeResume } from './modules/record-merge/recordMerge.runner.js';
import importHistoryRouter from './modules/imports/importHistory.routes.js';
import exportHistoryRouter from './modules/exports/exportHistory.routes.js';
import recycleBinRouter from './modules/recycle-bin/recycleBin.routes.js';
import businessHoursRouter from './modules/business-hours/businessHours.routes.js';
import { currencyAdminRouter, currencyRouter } from './modules/currencies/currency.routes.js';
import { autoAssignAdminRouter, autoAssignRouter } from './modules/auto-assignment/autoAssign.routes.js';
import { workflowAdminRouter } from './modules/workflows/workflow.routes.js';
import { approvalAdminRouter, approvalRouter } from './modules/approvals/approval.routes.js';
import { discountPolicyAdminRouter, discountPolicyRouter } from './modules/discount-policy/discountPolicy.routes.js';
import { recordPickersRouter } from './modules/record-pickers/recordPickers.routes.js';
import { helpdeskTeamAdminRouter, helpdeskTeamRouter } from './modules/helpdesk-teams/helpdeskTeam.routes.js';
import { slaPolicyAdminRouter } from './modules/sla/sla.routes.js';
import { startRecycleBinPurge } from './modules/recycle-bin/recycleBin.purge.js';
import { startImportRunSweep, stopImportRunSweep } from './modules/imports/importRun.sweep.js';
import { startSecurityAlertSweep, stopSecurityAlertSweep } from './modules/security-alerts/securityAlert.sweep.js';
import systemHealthRouter from './modules/system-health/systemHealth.routes.js';
import { startSystemHealthCheck, stopSystemHealthCheck } from './modules/system-health/systemHealth.check.js';
import tableFilterRouter from './modules/table-filters/tableFilter.routes.js';
import reportRouter from './modules/reports/report.routes.js';
import dashboardRouter from './modules/dashboards/dashboard.routes.js';
import reportScheduleRouter from './modules/report-schedules/schedule.routes.js';
import scorecardRouter from './modules/scorecards/scorecard.routes.js';
import settingsRouter from './modules/settings/settings.routes.js';
import mergeFieldsRouter from './modules/merge-fields/mergeFields.routes.js';
import notificationRouter from './modules/notifications/notification.routes.js';
import { dropUnreadCountsOnRedisReady } from './modules/notifications/notification.producer.js';
import { drawerLayoutRouter, drawerPieceRouter } from './modules/drawer-layouts/drawerLayout.routes.js';
import { seedFormConfigsSafely } from './modules/form-configs/formConfig.seed.js';
import { seedCompaniesSafely } from './modules/company-settings/company.service.js';
import { loadProductCatalogSheetSafely } from './modules/products/productCatalog.load.js';
import { recalculateLineItemTotalsOnceSafely } from './modules/shared/lineItemTotals.recalculate.js';
import { hashLegacyPasswordsSafely } from './modules/auth/legacyPasswords.js';
import { pdfAssetRouter, pdfSavedItemRouter, pdfTemplateRouter } from './modules/pdf/pdf.routes.js';
import recordFileRouter from './modules/files/recordFile.routes.js';
import profileRouter from './modules/profile/profile.routes.js';
import pushRouter from './modules/push/push.routes.js';
import notificationCenterRouter from './modules/notifications/notificationCenter.routes.js';
import { emailTemplatesRouter, recordEmailsRouter } from './modules/customer-emails/customerEmail.routes.js';
import { SEND_BODY_LIMIT } from './modules/customer-emails/customerEmail.constants.js';
import userPhotoRouter from './modules/profile/userPhoto.routes.js';
import { seedPdfTemplatesSafely } from './modules/pdf/pdfTemplate.seed.js';
import { shutdownPdfRenderer } from './modules/pdf/renderer/puppeteerRenderer.js';
import { closeMail } from './services/mail.service.js';
import { closeQueues } from './jobs/queues.js';
import { startWorkers, stopWorkers } from './jobs/workers/index.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import integrationRouter from './modules/integrations/integration.routes.js';
import { startConnectorRefresh, stopConnectorRefresh } from './modules/integrations/connector.store.js';
import { startIndiamartPulls, stopIndiamartPulls } from './modules/integrations/indiamart.pull.js';
import userAdminRouter from './modules/user-admin/userAdmin.routes.js';
import sessionsAdminRouter from './modules/sessions-admin/sessionsAdmin.routes.js';
import roleRouter from './modules/roles/role.routes.js';
import securityGroupRouter from './modules/security-groups/securityGroup.routes.js';
import { seedRolesSafely } from './modules/roles/roleSeed.js';
import { serializeRequestForLog } from './utils/redactUrl.js';
import { isAppOrigin } from './config/origins.js';
import { requireSameOriginForChanges } from './middlewares/requestOrigin.js';
import calendarConnectionRouter from './modules/calendar-sync/connection.routes.js';
import calendarWebhookRouter from './modules/calendar-sync/webhook.routes.js';
import bookingLinkRouter from './modules/booking-links/bookingLink.routes.js';
import publicBookingRouter from './modules/booking-links/bookingLink.public.routes.js';
import webFormRouter from './modules/web-forms/webForm.routes.js';
import jobsRouter from './modules/jobs/jobs.routes.js';
import { startWorkersWatch, stopWorkersWatch } from './modules/jobs/jobs.watch.js';
import publicWebFormRouter from './modules/web-forms/webForm.public.routes.js';
import emailLogRouter from './modules/email-log/emailLog.routes.js';
import emailLogAdminRouter from './modules/email-log/emailLogAdmin.routes.js';
import emailAdminRouter from './modules/email/email.routes.js';
import { startMailConfigRefresh, stopMailConfigRefresh } from './modules/email/email.settings.js';
import { startJobSchedulesRefresh, stopJobSchedulesRefresh } from './modules/jobs/jobSchedules.apply.js';

const app: Express = express();

// req.ip (rate limits, sessions, audit) is the client's, not a proxy's: behind a reverse proxy
// one hop in production, and in development the Next.js `/api` proxy on this machine (TRUST_PROXY overrides both).
app.set('trust proxy', ENV.TRUST_PROXY);

// ── Global Middleware ──────────────────────────────────────────────────────────
// First: a request id (X-Request-Id, log req.id) and the audit context every audit entry reads its who / where from.
app.use(auditContextMiddleware);
app.use(helmet());
app.use(
    cors({
        // Only the CRM's own origins (config/origins.ts, code review S3), in every environment. Any other origin gets no
        // CORS headers, so the browser keeps the answer from that page; the request isn't failed here (a same-origin
        // call through the /api proxy also carries an Origin, and needs no CORS).
        origin: (origin, callback) => callback(null, !origin || isAppOrigin(origin)),
        credentials: true,
        // Browsers cache a preflight for 2 h (Chrome caps it there), so a cross-origin frontend (NEXT_PUBLIC_API_URL
        // or direct mode) sends one OPTIONS per endpoint and method, not one per request. Same-origin calls (the
        // Next.js /api proxy) send none.
        maxAge: 7200,
        // The frontend reads the server's PDF file name, rate-limit retry hints and the request id (error reference).
        exposedHeaders: ['Content-Disposition', 'Retry-After', REQUEST_ID_HEADER, 'X-Export-Rows', 'X-Export-Total', 'X-Export-Limited-By'],
    }),
);
app.use(
    pinoHttp({
        logger,
        // Health probes would otherwise flood the logs.
        autoLogging: { ignore: (req) => req.url === '/api/health' },
        customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
        // OAuth codes / state, webhook validation tokens and provider sync cursors never reach a log line: the URL and
        // the parsed query / params the standard req serializer adds are all masked (redactUrl.ts).
        serializers: { req: serializeRequestForLog },
    }),
);
// JSON and text responses of 1 KB and more go out compressed (CRM-154); event streams and already-compressed
// downloads (PDF, xlsx, zip, images) are left alone (middlewares/compression.ts).
app.use(compressionMiddleware());
// Calendar webhooks from Google / Microsoft (Calendar Phase 2 P2-7): no session, signature-verified; mounted before the
// cookie and body parsers with their own (Google: headers only; Graph: JSON ≤ 256 KB), their own rate limit.
app.use('/api/webhooks', calendarWebhookRouter);
app.use(cookieParser());
// Data-changing requests that carry the sign-in cookie must come from the CRM's own pages (CSRF, code review S2).
app.use(requireSameOriginForChanges);
// Mounted before the global body parser: imports carry up to 5,000 rows and parse with their own 10 MB limit.
app.use('/api/import', importRouter);
// PDF template documents, saved library items and logo uploads (base64) parse with their own 2 MB limit.
app.use('/api/pdf-templates', pdfTemplateRouter);
app.use('/api/pdf-assets', pdfAssetRouter);
app.use('/api/pdf-saved-items', pdfSavedItemRouter);
// Record field uploads (an opportunity's Upload Doc, a development project's files; base64) parse with their own
// limit, set from the largest file a module takes (recordFile.service.ts).
app.use('/api/files', recordFileRouter);
// Public booking pages (no sign-in; Calendar Phase 4): own 16 KB parser, rate limits per IP and per link.
app.use('/api/public/booking', publicBookingRouter);
// Web forms (no sign-in; SAL-05): the same public set-up.
app.use('/api/public/web-forms', publicWebFormRouter);
// The company logo without sign-in (ORG-01: sign-in page, app header, emails); no body.
app.use('/api/public/company', companyBrandingRouter);
// The larger parsers below read a body only from a signed-in user (requireSessionToken, code review S5); their routers
// below still run the full `authenticate`.
// The company logo upload (base64, ORG-01) parses with a 2 MB limit, like PDF logos; the rest of the route below.
app.use('/api/company-settings/logo', requireSessionToken, express.json({ limit: '2mb' }));
app.use('/api/company-settings/companies/images', requireSessionToken, express.json({ limit: '2mb' }));
// My Profile › Signature (CRM-428): a PDF image, up to 1 MB once decoded.
app.use('/api/me/signature', requireSessionToken, express.json({ limit: '2mb' }));
// A customer email carries its attachments base64 encoded (COM-01: 10 MB of files at most).
app.use('/api/record-emails', requireSessionToken, express.json({ limit: SEND_BODY_LIMIT }));
app.use(express.json({ limit: '1mb' }));

// ── Health check ───────────────────────────────────────────────────────────────
app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
        status: 'ok',
        message: 'CRM API is running',
        redis: isRedisReady() ? 'connected' : 'unavailable',
    });
});

// ── Routes ─────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/products', productRouter);
app.use('/api/organizations', organizationRouter);
app.use('/api/contacts', contactRouter);
app.use('/api/leads', leadRouter);
app.use('/api/opportunities', opportunityRouter);
app.use('/api/sub-opportunities', subOpportunityRouter);
app.use('/api/quotations', quotationRouter);
app.use('/api/tickets', ticketRouter);
app.use('/api/contracts', contractRouter);
app.use('/api/development-projects', developmentProjectRouter);
app.use('/api/activities', activityRouter);
app.use('/api/documents', documentRouter);
app.use('/api/referrals', referralRouter);
app.use('/api/search', searchRouter);
app.use('/api/lookups', lookupRouter);
// A record drawer's Related tab: counts and pages of its related records (CRM-153).
app.use('/api/related', relatedRouter);
app.use('/api/cities', cityRouter);
app.use('/api/audit-logs', auditRouter);
app.use('/api/admin/audit-logs', auditAdminRouter);
app.use('/api/form-configs', formConfigRouter);
app.use('/api/document-series', documentSeriesRouter);
app.use('/api/company-formats', companyFormatsRouter);
app.use('/api/company-settings', companySettingsRouter);
app.use('/api/holidays', holidayRouter);
app.use('/api/email-validation', emailValidationRouter);
// Admin › Data › Mass Update (DAT-03): change owner / set a field / delete many records picked by filter.
app.use('/api/admin/mass-actions', massActionRouter);
app.use('/api/mass-actions', bulkUpdateRouter);
// Admin › Data › Import history (DAT-04): every bulk import, with its options, counts and failed / skipped rows.
app.use('/api/admin/imports', importHistoryRouter);
app.use('/api/admin/exports', exportHistoryRouter);
app.use('/api/admin/recycle-bin', recycleBinRouter);
app.use('/api/admin/business-hours', businessHoursRouter);
// Currencies and exchange rates (ORG-04): the quotation Currency dropdown with starting rates, and Admin › Company Formats › Currencies.
app.use('/api/currencies', currencyRouter);
app.use('/api/admin/currencies', currencyAdminRouter);
app.use('/api/admin/auto-assignment', autoAssignAdminRouter);
app.use('/api/auto-assignment', autoAssignRouter);
app.use('/api/admin/workflows', workflowAdminRouter);
// Approvals (AUT-03): the admin's processes and request log, and each person's requests.
app.use('/api/admin/approvals', approvalAdminRouter);
app.use('/api/approvals', approvalRouter);
app.use('/api/admin/discount-policy', discountPolicyAdminRouter);
app.use('/api/discount-policy', discountPolicyRouter);
// Record pickers (CRM-496): how many records a form's record picker shows, and whether it opens on recent views.
app.use('/api/record-pickers', recordPickersRouter);
app.use('/api/admin/helpdesk-teams', helpdeskTeamAdminRouter);
app.use('/api/admin/sla-policies', slaPolicyAdminRouter);
app.use('/api/helpdesk-teams', helpdeskTeamRouter);
// Duplicate rules (DAT-01): the forms' as-you-type check, and Admin › Data › Duplicate Rules' test panel.
app.use('/api/duplicates', duplicateRouter);
app.use('/api/record-merge', recordMergeRouter);
app.use('/api/admin/duplicate-rules', duplicateRulesAdminRouter);
// Admin › System Health (DAT-07 / DAT-08): database size against the Express cap, backup status, restore drills.
app.use('/api/admin/system-health', systemHealthRouter);
app.use('/api/table-filters', tableFilterRouter);
// Reports (RPT-02): saved table and summary reports on one module, run through its list engine.
app.use('/api/reports', reportRouter);
// Dashboards (RPT-01): personal and role dashboards of report widgets.
app.use('/api/dashboards', dashboardRouter);
// Scheduled reports (RPT-04): reports and dashboards emailed daily, on working days, weekly or monthly.
app.use('/api/report-schedules', reportScheduleRouter);
app.use('/api/scorecards', scorecardRouter);
app.use('/api/drawer-layouts', drawerLayoutRouter);
app.use('/api/drawer-pieces', drawerPieceRouter);
app.use('/api/notifications', notificationRouter);
// My Profile (a photo upload is ≤ 512 KB, about 700 KB as base64, so it fits the global 1 MB parser).
// Browser notifications of the signed-in user (COM-02), before the rest of /api/me.
app.use('/api/me/push', pushRouter);
app.use('/api/me', profileRouter);
app.use('/api/user-photos', userPhotoRouter);
app.use('/api/admin/integrations', integrationRouter);
// Admin › Notifications (COM-02): the notification types and what the page needs besides the setting.
app.use('/api/admin/notifications', notificationCenterRouter);
app.use('/api/email-templates', emailTemplatesRouter);
app.use('/api/record-emails', recordEmailsRouter);
app.use('/api/admin/web-forms', webFormRouter);
app.use('/api/admin/jobs', jobsRouter);
app.use('/api/admin/users', userAdminRouter);
app.use('/api/admin/sessions', sessionsAdminRouter);
app.use('/api/admin/roles', roleRouter);
app.use('/api/admin/security-groups', securityGroupRouter);
app.use('/api/calendar-connections', calendarConnectionRouter);
app.use('/api/booking-links', bookingLinkRouter);
app.use('/api/email-logs', emailLogRouter);
app.use('/api/admin/email-logging', emailLogAdminRouter);
app.use('/api/admin/email', emailAdminRouter);
app.use('/api/admin/settings', settingsRouter);
app.use('/api/admin/merge-fields', mergeFieldsRouter);

// ── 404 + global error handler ─────────────────────────────────────────────────
app.use(notFoundHandler);
app.use(errorHandler);

// ── Start: database must be reachable; Redis connects in the background ────────
async function start(): Promise<Server> {
    if (ENV.USING_DEV_JWT_SECRET) {
        logger.warn('JWT_SECRET is not set; using an insecure development secret');
    }
    logIntegrationsReadiness();
    // Cached form configuration, lookups, search and dashboards can predate a migration (renamed field keys,
    // labels): drop them once Redis is up so a restart always serves what the database now holds. Only the
    // `cache:*` namespace; sessions and rate limits stay.
    redis.once('ready', () => void cacheService.invalidatePattern('cache:*'));
    // Unread notification counts invalidated while Redis was unreachable: dropped on every reconnect.
    dropUnreadCountsOnRedisReady();
    connectRedis();
    await connectDatabase();
    // Plain-text passwords from before bcrypt are hashed before anyone can sign in (code review S10).
    await hashLegacyPasswordsSafely();
    // Outbound email settings snapshot (isMailConfigured), refreshed every 30 s.
    startMailConfigRefresh();
    // Job schedules (SYS-01): this process's snapshot of the setting, refreshed every minute.
    startJobSchedulesRefresh();
    startConnectorRefresh();
    startDatabaseKeepAlive();
    // Missing dropdown / form-field defaults are inserted without overwriting admin customizations.
    await seedFormConfigsSafely();
    // Admin › Company Details: the first time, one company per Issuing Company option (after the dropdowns).
    await seedCompaniesSafely();
    // The Product Catalog sheet, once (after the dropdowns its products use).
    await loadProductCatalogSheetSafely();
    // Line item totals of every opportunity and quotation recomputed once with the Summary Breakdown (Jira CRM-111).
    await recalculateLineItemTotalsOnceSafely();
    // Built-in PDF templates (Classic / Modern / Compact); admin-created templates are never touched.
    await seedPdfTemplatesSafely();
    // Admin › Roles: a row for every role users hold (with the access its name gave before); saved roles untouched.
    await seedRolesSafely();
    // Bulk email checks a restart interrupted (Settings › Email Validation) carry on.
    resumeEmailValidationRuns();
    // Mass updates a restart or a crash interrupted (Admin › Data › Mass Update) carry on from their last chunk
    // (checked now and every 30 s).
    startMassActionResume();
    // Record merges (DAT-02): stalled background merges / undos carry on, and finished merges get their second
    // straggler sweep 20 s after they finished (checked now and every 30 s, with or without Redis).
    startRecordMergeResume();
    // Import history (DAT-04): queued / running imports silent for 5 minutes with no live job become `interrupted`
    // (checked now and every minute, with or without Redis; imports are never resumed).
    startImportRunSweep();
    // Security alerts (SEC-12): failed sign-ins and deletes recounted every minute (one process at a time with Redis).
    startSecurityAlertSweep();
    // Storage and backup warnings (DAT-07 / DAT-08): checked every hour from 2 minutes after start-up (one process at
    // a time with Redis).
    startSystemHealthCheck();
    // Recycle bin (DAT-06): records deleted longer ago than the setting's days are deleted for good, every 6 hours
    // (one process at a time with Redis; nothing when the setting is Never).
    startRecycleBinPurge();
    // IndiaMART (INT-01): checks every minute whether a pull is due (one pull at a time across processes).
    startIndiamartPulls();
    // Jobs monitor (SYS-02): no worker heartbeat for 3 minutes rings the Monitoring admins' bell (checked every minute
    // from 2 minutes after start-up, once per outage across processes).
    startWorkersWatch();
    if (ENV.RUN_WORKERS) startWorkers();
    const onListening = () => logger.info(`API listening on ${ENV.LISTEN_HOST ?? 'all interfaces'}, port ${ENV.PORT}`);
    return ENV.LISTEN_HOST ? app.listen(ENV.PORT, ENV.LISTEN_HOST, onListening) : app.listen(ENV.PORT, onListening);
}

/** Start-up lines on Admin › Integrations readiness, file encryption and virus scanning (the admin pages show the same). */
function logIntegrationsReadiness(): void {
    const { READY_REASON, PUBLIC_API_URL } = ENV.INTEGRATIONS;
    if (READY_REASON === 'key_missing') {
        logger.info('INTEGRATIONS_ENCRYPTION_KEY is not set: Admin › Integrations can\'t store secrets yet');
    }
    if (!ENV.FILES.ENCRYPTION_KEY_CONFIGURED) {
        (ENV.IS_PRODUCTION ? logger.warn : logger.info).call(logger, 'FILES_ENCRYPTION_KEY is not set: uploaded files, profile photos and PDF images are stored unencrypted');
    }
    if (!ENV.VIRUS_SCAN.HOST) {
        (ENV.IS_PRODUCTION ? logger.warn : logger.info).call(logger, 'CLAMAV_HOST is not set: uploads are not scanned for viruses');
    }
    if (ENV.INTEGRATIONS.FAKE_PROVIDER_IGNORED) {
        logger.warn('CALENDAR_FAKE_PROVIDER is ignored in production: the test calendar provider is off');
    } else if (ENV.INTEGRATIONS.FAKE_PROVIDER) {
        logger.warn('CALENDAR_FAKE_PROVIDER is on: the in-memory test calendar provider serves unclaimed company domains (development only)');
    }
    if (ENV.IS_PRODUCTION && PUBLIC_API_URL && !PUBLIC_API_URL.startsWith('https://')) {
        logger.warn('PUBLIC_API_URL is not https: calendar webhooks stay off (changes arrive by polling)');
    } else if (ENV.INTEGRATIONS.WEBHOOKS_ACTIVE) {
        logger.info('Calendar webhooks are on: channels are created for synced people (changes arrive within seconds)');
    }
}

function registerShutdown(server: Server): void {
    let shuttingDown = false;
    const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info({ signal }, 'Shutting down');
        server.close(async () => {
            stopDatabaseKeepAlive();
            stopMassActionResume();
            stopRecordMergeResume();
            stopImportRunSweep();
            stopSecurityAlertSweep();
            stopSystemHealthCheck();
            stopIndiamartPulls();
            stopWorkersWatch();
            await stopWorkers();
            closeMail();
            stopMailConfigRefresh();
            stopJobSchedulesRefresh();
            await stopConnectorRefresh();
            await Promise.allSettled([closeQueues(), shutdownPdfRenderer(), prisma.$disconnect(), redis.quit()]);
            process.exit(0);
        });
        // Don't hang forever on keep-alive connections.
        setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start()
    .then(registerShutdown)
    .catch((err: Error) => {
        logger.fatal({ err: err.message }, 'Failed to start API (database unreachable?)');
        process.exit(1);
    });

export default app;
