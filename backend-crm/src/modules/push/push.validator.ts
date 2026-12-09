import { z } from 'zod';

/** A browser's push subscription as `PushSubscription.toJSON()` gives it (COM-02). Unknown keys are ignored. */
export const pushSubscribeSchema = z.object({
    endpoint: z
        .url({ protocol: /^https$/, error: 'The browser gave an invalid push address.' })
        .max(2000, { message: 'The browser gave an invalid push address.' }),
    keys: z.object(
        {
            p256dh: z.string({ error: 'The browser gave no push key.' }).trim().min(16).max(200),
            auth: z.string({ error: 'The browser gave no push secret.' }).trim().min(8).max(100),
        },
        { error: 'The browser gave no push keys.' },
    ),
});
export type PushSubscribeBody = z.infer<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.string({ error: 'Endpoint is required.' }).trim().min(1).max(2000) });

export const pushDeviceParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
