import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { testLimiter } from '../integrations/integration.routes.js';
import { connectorService, qevSaveSchema, qevTestSchema } from './connector.service.js';

/**
 * /api/admin/connectors (Admin › Integrations hub, INT-07; Channels and integrations admin area). Secrets are
 * write-only: no response carries one.
 *
 *   GET    /                                  → ConnectorDto[] in catalog order (key, label, category, description,
 *                                                availability, planItem, managedOn, enabled, health, healthText,
 *                                                lastRunAt, lastOkAt, lastErrorAt, lastError, usage, setup?)
 *   PUT    /quickemailverification            { enabled?, apiKey? (write-only, sealed) } → ConnectorDto. 503
 *                                                INTEGRATIONS_NOT_READY without INTEGRATIONS_ENCRYPTION_KEY. Audited.
 *   DELETE /quickemailverification/key        → ConnectorDto (the server's key, if any, is used again). Audited.
 *   POST   /quickemailverification/test       { apiKey? } → { ok, code, message, remainingCredits, testedAt, keySource }
 *                                                (one credit; 6 / min per admin like the calendar tests; 409
 *                                                CONNECTOR_NOT_CONFIGURED when there is no key)
 */
const router = Router();
router.use(authenticate, requireAdminArea('channels'));

router.get('/', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await connectorService.list());
});

router.put('/quickemailverification', validateRequest({ body: qevSaveSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await connectorService.saveQev(req.body, requireUser(req)), 'Saved');
});

router.delete('/quickemailverification/key', async (req: Request, res: Response) => {
    sendSuccess(res, await connectorService.removeQevKey(requireUser(req)), 'Key removed');
});

router.post('/quickemailverification/test', testLimiter, validateRequest({ body: qevTestSchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await connectorService.testQev(req.body));
});

export default router;
