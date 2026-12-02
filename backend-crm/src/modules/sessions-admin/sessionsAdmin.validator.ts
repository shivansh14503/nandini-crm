import { z } from 'zod';

export const sessionUserParamSchema = z.object({ userId: z.coerce.number().int().positive() });

export const sessionParamSchema = sessionUserParamSchema.extend({ sessionId: z.string().trim().min(1).max(100) });
