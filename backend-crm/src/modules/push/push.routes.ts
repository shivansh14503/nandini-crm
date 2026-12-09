import { Router, type Request, type Response } from 'express';
import { authenticate, forbidWhileImpersonating } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { pushService } from './push.service.js';
import { pushDeviceParamSchema, pushSubscribeSchema, pushUnsubscribeSchema, type PushSubscribeBody } from './push.validator.js';

/**
 * /api/me/push — browser notifications of the signed-in user (admin plan COM-02, Jira CRM-338; My Profile ›
 * Notifications). Every route acts on the caller only; writes are refused while impersonating.
 *   GET    /                → PushStatusDto { available, reason: no_keys | keys_unreadable | null, publicKey, devices:
 *                             [{ id, label, createdAt, lastSentAt }] }
 *   POST   /subscriptions   { endpoint (https), keys: { p256dh, auth } } → 201 PushDeviceDto (this browser; moved to the
 *                             caller when another user had it). 400 while push isn't set up
 *   DELETE /subscriptions   { endpoint } → this browser turned it off (no error when it wasn't on)
 *   DELETE /devices/:id     → removes one of the caller's devices. 404 when it isn't theirs
 *   POST   /test            → { sent, failed }: a test push to every device. 400 without a device or while not set up
 */
const router = Router();

router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await pushService.status(requireUser(req)));
});

router.post('/subscriptions', forbidWhileImpersonating, validateRequest({ body: pushSubscribeSchema }), async (req: Request, res: Response) => {
    sendCreated(res, await pushService.subscribe(requireUser(req), req.body as PushSubscribeBody, req.get('user-agent')), 'Browser notifications turned on');
});

router.delete('/subscriptions', forbidWhileImpersonating, validateRequest({ body: pushUnsubscribeSchema }), async (req: Request, res: Response) => {
    await pushService.unsubscribe(requireUser(req), (req.body as { endpoint: string }).endpoint);
    sendSuccess(res, null, 'Browser notifications turned off');
});

router.delete('/devices/:id', forbidWhileImpersonating, validateRequest({ params: pushDeviceParamSchema }), async (req: Request, res: Response) => {
    await pushService.removeDevice(requireUser(req), String(req.params.id));
    sendSuccess(res, null, 'Device removed');
});

router.post('/test', forbidWhileImpersonating, async (req: Request, res: Response) => {
    const result = await pushService.test(requireUser(req));
    sendSuccess(res, result, result.failed > 0 ? `Sent to ${result.sent} device(s); ${result.failed} failed` : 'Test notification sent');
});

export default router;
