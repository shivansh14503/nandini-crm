import busboy from 'busboy';
import type { Request } from 'express';
import { HttpError } from './httpError.js';

/**
 * Reads a `multipart/form-data` upload of one file (code review P3 step 1). The request body is streamed: the file's
 * bytes are kept once, as they arrive, and reading stops keeping them as soon as the file passes `maxBytes(fields)`
 * (the rest of the body is drained and dropped, never held). There is no base64 text and no JSON copy of the file.
 *
 * Text fields sent before the file part are passed to `maxBytes`, so a form that sends `module` first gets that
 * module's limit while streaming; the caller still checks the size it gets back.
 */

export interface MultipartFile {
    /** The file name the browser sent with the part ('' when none). */
    fileName: string;
    /** The type the browser declared for the part. */
    mimeType: string;
    data: Buffer;
    /** True when the file was longer than the limit: `data` then holds only its first `maxBytes` bytes. */
    truncated: boolean;
}

export interface MultipartUpload {
    fields: Record<string, string>;
    /** The part named `fileField`, or null when the form carried none. */
    file: MultipartFile | null;
}

export interface MultipartOptions {
    /** Name of the file part. */
    fileField: string;
    /** The most file bytes kept, given the text fields read so far. */
    maxBytes: (fields: Readonly<Record<string, string>>) => number;
    /**
     * The most bytes the whole request body may have (file, fields and form boundaries): a larger `Content-Length` is
     * refused before anything is read, and a body without one is cut off there. `413 PAYLOAD_TOO_LARGE`.
     */
    maxBodyBytes: number;
    /** The most bytes of one text field (default 1 KB). */
    maxFieldBytes?: number;
    /** The most text fields (default 10). */
    maxFields?: number;
}

/** True when the request says it is a multipart form. */
export const isMultipartRequest = (req: Request): boolean => /^multipart\/form-data\b/i.test(req.headers['content-type'] ?? '');

const badForm = (message: string) => HttpError.badRequest(message, [{ message, path: ['file'] }]);
const tooLarge = () => new HttpError('The upload is too large.', 413, { code: 'PAYLOAD_TOO_LARGE', errors: [{ message: 'The upload is too large.', path: ['file'] }] });

export function readMultipartUpload(req: Request, options: MultipartOptions): Promise<MultipartUpload> {
    if (!isMultipartRequest(req)) {
        return Promise.reject(badForm('Upload the file as a multipart form (multipart/form-data).'));
    }
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > options.maxBodyBytes) return Promise.reject(tooLarge());
    return new Promise((resolve, reject) => {
        const fields: Record<string, string> = Object.create(null);
        let file: MultipartFile | null = null;
        let failure: HttpError | null = null;
        let settled = false;

        const fail = (err: HttpError) => {
            failure ??= err;
        };
        const finish = () => {
            if (settled) return;
            settled = true;
            if (failure) reject(failure);
            else resolve({ fields: { ...fields }, file });
        };

        let parser: busboy.Busboy;
        try {
            parser = busboy({
                headers: req.headers,
                limits: {
                    files: 1,
                    fields: options.maxFields ?? 10,
                    fieldSize: options.maxFieldBytes ?? 1024,
                    // One more file part, or more fields, is a malformed form, not a reason to hold more.
                    parts: (options.maxFields ?? 10) + 1,
                },
            });
        } catch {
            reject(badForm('The upload is not a valid multipart form.'));
            return;
        }

        parser.on('field', (name, value, info) => {
            if (info.valueTruncated) fail(badForm(`The form field "${name}" is too long.`));
            else fields[name] = value;
        });

        parser.on('file', (name, stream, info) => {
            if (name !== options.fileField || file) {
                stream.on('error', () => undefined);
                stream.resume();
                return;
            }
            const limit = Math.max(0, options.maxBytes(fields));
            const chunks: Buffer[] = [];
            let kept = 0;
            let truncated = false;
            stream.on('data', (chunk: Buffer) => {
                if (truncated) return;
                if (kept + chunk.length > limit) {
                    truncated = true;
                    if (limit > kept) chunks.push(chunk.subarray(0, limit - kept));
                    kept = limit;
                    return;
                }
                chunks.push(chunk);
                kept += chunk.length;
            });
            // A form that ends inside the file errors the part too; the parser's own error answers it.
            stream.on('error', () => fail(badForm('The upload is not a valid multipart form.')));
            stream.on('end', () => {
                file = { fileName: info.filename ?? '', mimeType: info.mimeType ?? '', data: Buffer.concat(chunks, kept), truncated };
            });
        });

        parser.on('filesLimit', () => fail(badForm('Upload one file at a time.')));
        parser.on('fieldsLimit', () => fail(badForm('The upload form has too many fields.')));
        parser.on('partsLimit', () => fail(badForm('The upload form has too many parts.')));
        parser.on('error', () => {
            fail(badForm('The upload is not a valid multipart form.'));
            req.unpipe(parser);
            req.resume();
            finish();
        });
        parser.on('close', finish);
        // A body sent without a length (chunked) is cut off once it passes the limit.
        let received = 0;
        req.on('data', (chunk: Buffer) => {
            received += chunk.length;
            if (received > options.maxBodyBytes && !settled) {
                fail(tooLarge());
                finish();
                req.unpipe(parser);
                req.destroy();
            }
        });
        req.on('aborted', () => {
            fail(badForm('The upload was interrupted.'));
            finish();
        });
        req.pipe(parser);
    });
}
