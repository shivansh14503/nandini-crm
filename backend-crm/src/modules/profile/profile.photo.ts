import { StatusCodes } from 'http-status-codes';
import { HttpError } from '../../utils/httpError.js';
import { decodeBase64, detectImageMime, type ImageMime } from '../pdf/pdfAsset.service.js';
import { PHOTO_MAX_BASE64_CHARS, PHOTO_MAX_BYTES, PHOTO_MAX_LABEL, PHOTO_MIME_TYPES, type PhotoThumbSize, type PhotoUploadInput } from './profile.validator.js';

/** Checking an uploaded profile photo (PUT /api/me/photo) before it is stored. No database access. */

export const INVALID_IMAGE_MESSAGE = 'Upload a PNG, JPEG or WebP image.';
export const IMAGE_TOO_LARGE_MESSAGE = `The photo must be ${PHOTO_MAX_LABEL} or smaller.`;

const invalidImage = (path: 'data' | 'mimeType' = 'data') =>
    new HttpError(INVALID_IMAGE_MESSAGE, StatusCodes.BAD_REQUEST, { code: 'INVALID_IMAGE', errors: [{ message: INVALID_IMAGE_MESSAGE, path: [path] }] });

const tooLarge = () =>
    new HttpError(IMAGE_TOO_LARGE_MESSAGE, StatusCodes.BAD_REQUEST, { code: 'IMAGE_TOO_LARGE', errors: [{ message: IMAGE_TOO_LARGE_MESSAGE, path: ['data'] }] });

const isPhotoType = (value: string): value is ImageMime => (PHOTO_MIME_TYPES as readonly string[]).includes(value);

/**
 * The photo's bytes and their real type. The declared `mimeType` must be PNG, JPEG or WebP, and so must the bytes
 * (checked by their signature); the detected type is the one kept, so a browser that encoded a PNG when asked for WebP
 * still works. Throws 400 INVALID_IMAGE or IMAGE_TOO_LARGE.
 */
export function preparePhoto(input: Pick<PhotoUploadInput, 'mimeType' | 'data'>): { data: Buffer; mimeType: ImageMime } {
    if (!isPhotoType(input.mimeType.toLowerCase())) throw invalidImage('mimeType');
    // Size first, before decoding anything big (a data: URI prefix doesn't count).
    if (input.data.replace(/^data:[^,]{0,100},/i, '').length > PHOTO_MAX_BASE64_CHARS) throw tooLarge();

    const data = decodeBase64(input.data, () => invalidImage());
    if (data.length === 0) throw invalidImage();
    if (data.length > PHOTO_MAX_BYTES) throw tooLarge();

    const detected = detectImageMime(data);
    if (!detected) throw invalidImage();
    return { data, mimeType: detected };
}

/** Resized copies kept in memory: photo ids never change content (a new upload is a new id), so entries never go stale. */
const THUMB_CACHE_MAX = 500;
const thumbCache = new Map<string, { data: Buffer; mimeType: string }>();

/**
 * The photo (`load`ed only when no resized copy is cached) scaled down to `size` × `size` (cover crop, WebP). Photos already that small come back unchanged; a photo
 * sharp can't read is served as stored rather than failing the avatar.
 */
export async function photoThumbnail(
    id: string,
    size: PhotoThumbSize,
    load: () => Promise<{ data: Buffer; mimeType: string }>,
): Promise<{ data: Buffer; mimeType: string }> {
    const key = `${id}:${size}`;
    const cached = thumbCache.get(key);
    if (cached) {
        // Refresh its place so the least recently used entry is the one dropped.
        thumbCache.delete(key);
        thumbCache.set(key, cached);
        return cached;
    }
    // A missing photo throws here (404), before anything is cached.
    const photo = await load();
    let result = photo;
    try {
        const { default: sharp } = await import('sharp');
        const image = sharp(photo.data, { failOn: 'error' });
        const meta = await image.metadata();
        if ((meta.width ?? 0) > size || (meta.height ?? 0) > size) {
            const data = await image.resize(size, size, { fit: 'cover' }).webp({ quality: 82 }).toBuffer();
            result = { data, mimeType: 'image/webp' };
        }
    } catch {
        result = photo;
    }
    thumbCache.set(key, result);
    if (thumbCache.size > THUMB_CACHE_MAX) thumbCache.delete(thumbCache.keys().next().value as string);
    return result;
}
