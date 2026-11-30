import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { photoThumbnail } from './profile.photo.js';
import { photoQuerySchema } from './profile.validator.js';

const square = (size: number) =>
    sharp({ create: { width: size, height: size, channels: 3, background: { r: 37, g: 99, b: 235 } } }).png().toBuffer();

describe('photoThumbnail', () => {
    it('scales a 256 px photo down to the asked size as WebP', async () => {
        const data = await square(256);
        const thumb = await photoThumbnail(randomUUID(), 64, async () => ({ data, mimeType: 'image/png' }));
        assert.equal(thumb.mimeType, 'image/webp');
        const meta = await sharp(thumb.data).metadata();
        assert.equal(meta.width, 64);
        assert.equal(meta.height, 64);
        assert.ok(thumb.data.length < data.length);
    });

    it('keeps a photo that is already small enough, and caches the result', async () => {
        const data = await square(48);
        const id = randomUUID();
        let loads = 0;
        const load = async () => {
            loads += 1;
            return { data, mimeType: 'image/png' };
        };
        const first = await photoThumbnail(id, 128, load);
        const second = await photoThumbnail(id, 128, load);
        assert.equal(first.mimeType, 'image/png');
        assert.equal(first.data, data);
        assert.equal(second, first);
        assert.equal(loads, 1);
    });

    it('serves unreadable bytes as stored instead of failing', async () => {
        const data = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
        const thumb = await photoThumbnail(randomUUID(), 64, async () => ({ data, mimeType: 'image/png' }));
        assert.equal(thumb.data, data);
    });
});

describe('photoQuerySchema', () => {
    it('accepts 64 and 128 only', () => {
        assert.deepEqual(photoQuerySchema.parse({ size: '64' }), { size: 64 });
        assert.deepEqual(photoQuerySchema.parse({}), {});
        assert.equal(photoQuerySchema.safeParse({ size: '32' }).success, false);
        assert.equal(photoQuerySchema.safeParse({ size: 'big' }).success, false);
    });
});
