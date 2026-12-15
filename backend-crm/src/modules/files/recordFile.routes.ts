import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { HttpError } from '../../utils/httpError.js';
import { idParamSchema } from '../../validators/common.js';
import { readMultipartUpload } from '../../utils/multipartUpload.js';
import { contentDisposition } from '../pdf/pdfRender.service.js';
import { RECORD_FILE_LARGEST_BYTES, recordFileByteLimit, recordFileService } from './recordFile.service.js';

/**
 * /api/files   (mounted before the global 1 MB JSON parser; uploads are multipart forms read as a stream, each module's
 *               size: opportunities 10 MB, development-projects 25 MB; recordFile.service.ts RECORD_FILE_RULES)
 *   POST   /        multipart/form-data: `module` (opportunities | development-projects), `fileName`?, `mimeType`?, then
 *                    the `file` part → { id, fileName, mimeType, sizeBytes, url }   (type from the file's extension;
 *                    `fileName` defaults to the part's own file name)
 *   GET    /:id     the file, decrypted (PDF and images inline, others as a download), only for who can see a record
 *                    it is on: its development project, its opportunity (Opportunities or Documents View), or the
 *                    ticket whose email carried it (SVC-02); a file on
 *                    no saved record yet only for who uploaded it. Anyone else: 404. Key missing / wrong on the
 *                    server: 500 FILE_KEY_UNAVAILABLE.
 */
const router = Router();
// Sign-in first, so a stranger can't make the API read a large body (code review S5).
router.use(authenticate);
/** The largest file plus room for the form's fields and boundaries. */
const UPLOAD_BODY_LIMIT = RECORD_FILE_LARGEST_BYTES + 64 * 1024;

router.post('/', async (req: Request, res: Response) => {
    const user = requireUser(req);
    const { fields, file } = await readMultipartUpload(req, {
        fileField: 'file',
        maxBodyBytes: UPLOAD_BODY_LIMIT,
        // `module` comes before the file, so reading stops at that module's own limit.
        maxBytes: (read) => recordFileByteLimit(read.module),
    });
    if (!file) throw HttpError.badRequest('Choose a file to upload.', [{ message: 'File is required.', path: ['file'] }]);
    const uploaded = await recordFileService.upload({ fields: { fileName: file.fileName, mimeType: file.mimeType || undefined, ...fields }, data: file.data, truncated: file.truncated }, user);
    sendCreated(res, uploaded, 'File uploaded');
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
