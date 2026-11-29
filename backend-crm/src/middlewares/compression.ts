import compression from 'compression';
import type { Request, RequestHandler, Response } from 'express';

/** Responses smaller than this go out as they are: gzip saves nothing on a tiny body. */
export const COMPRESSION_THRESHOLD_BYTES = 1024;

/**
 * Bodies that are already compressed (or are not worth it): zip / xlsx / docx and other Office files, PDFs, images
 * other than SVG, audio, video, fonts. `compression`'s own check skips most of these already; this list makes the
 * downloads explicit so a wrongly-typed file is never compressed twice.
 */
const ALREADY_COMPRESSED =
    /^(application\/(zip|gzip|x-gzip|x-zip-compressed|x-7z-compressed|x-rar-compressed|pdf|octet-stream|vnd\.openxmlformats-officedocument\.[\w.-]+|vnd\.ms-excel)|image\/(?!svg\+xml)|audio\/|video\/|font\/)/i;

function contentType(res: Response): string {
    const value = res.getHeader('Content-Type');
    return typeof value === 'string' ? value.toLowerCase() : '';
}

/**
 * Which responses are compressed (CRM-154). Never a server-sent event stream: it would sit in the gzip buffer instead of
 * reaching the browser. Such a stream is also marked `no-transform` and `X-Accel-Buffering: no`, so the Next.js
 * proxy in front of the API (same-origin `/api` rewrite, which gzips anything compressible unless told not to) and an
 * nginx in front of either one pass each event straight through.
 */
export function shouldCompress(req: Request, res: Response): boolean {
    const type = contentType(res);
    if (type.startsWith('text/event-stream')) {
        if (!res.headersSent) {
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('X-Accel-Buffering', 'no');
        }
        return false;
    }
    if (ALREADY_COMPRESSED.test(type)) return false;
    return compression.filter(req, res);
}

/** gzip / deflate / brotli (whichever the client accepts) for JSON and text responses of 1 KB and more. */
export function compressionMiddleware(): RequestHandler {
    return compression({ threshold: COMPRESSION_THRESHOLD_BYTES, filter: shouldCompress });
}
