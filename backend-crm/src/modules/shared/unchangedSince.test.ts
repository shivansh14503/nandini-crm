import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unchangedSince } from './unchangedSince.js';

const MODULES = fileURLToPath(new URL('..', import.meta.url));

describe('unchangedSince (CRM-676)', () => {
    it('covers the whole millisecond that was read, and nothing else', () => {
        const readAt = new Date('2026-12-21T12:00:00.123Z');
        assert.deepEqual(unchangedSince(readAt), { gte: readAt, lt: new Date('2026-12-21T12:00:00.124Z') });
    });

    it('is what every STALE_WRITE check compares with', () => {
        const exact = readdirSync(MODULES, { recursive: true, encoding: 'utf8' })
            .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
            .filter((file) => {
                const source = readFileSync(join(MODULES, file), 'utf8');
                return source.includes("'STALE_WRITE'") && /where: \{[^}]*updatedAt: \w+\.updatedAt\b/.test(source);
            });
        assert.deepEqual(exact, [], 'Compare a stored updatedAt through unchangedSince()');
    });
});
