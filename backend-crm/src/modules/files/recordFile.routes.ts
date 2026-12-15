import express, { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { idParamSchema } from '../../validators/common.js';
import { contentDisposition } from '../pdf/pdfRender.service.js';
import { RECORD_FILE_LARGEST_BYTES, recordFileService } from './recordFile.service.js';

/**
 * /api/files   (mounted before the global 1 MB JSON parser; uploads are base64 JSON, each module's size once decoded:
 *               opportunities 10 MB, development-projects 25 MB; recordFile.service.ts RECORD_FILE_RULES)
 *   POST   /        { module: opportunities | development-projects, fileName, mimeType?, data (base64) }
 *                    → { id, fileName, mimeType, sizeBytes, url }   (type from the file's extension)
 *   GET    /:id     the file, decrypted (PDF and images inline, others as a download), only for who can see a record
 *                    it is on: its development project, its opportunity (Opportunities or Documents View), or the
 *                    ticket whose email carried it (SVC-02); a file on
 *                    no saved record yet only for who uploaded it. Anyone else: 404. Key missing / wrong on the
 *                    server: 500 FILE_KEY_UNAVAILABLE.
 */
const router = Router();
// Sign-in first, so a stranger can't make the API read a large body (code review S5).
router.use(authenticate);
// Base64 is 4/3 of the bytes, plus the JSON around it.
router.use(express.json({ limit: Math.ceil((RECORD_FILE_LARGEST_BYTES * 4) / 3) + 64 * 1024 }));

router.post('/', async (req: Request, res: Response) => {
    sendCreated(res, await recordFileService.upload(req.body, requireUser(req)), 'File uploaded');
});

router.get('/:id', validateRequest({ params: idParamSchema }), async (req: Request, res: Response) => {
    const file = await recordFileService.get(String(req.params.id), requireUser(req));
    // Binary responses never go through the JSON envelope; errors still do (thrown → errorHandler).
    res.status(200)
        .set({
            'Content-Type': file.mimeType,
            'Content-Length': String(file.data.length),
            'Content-Disposition': contentDisposition(file.inline ? 'inline' : 'attachment', file.fileName),
            // Never kept in the browser's cache (code review S14): on a shared PC an opened contract or document must
            // not stay readable after sign-out or once the user loses access. Profile photos and PDF template images,
            // which aren't documents, keep their long caching.
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'cross-origin',
        })
        .end(file.data);
});

export default router;
