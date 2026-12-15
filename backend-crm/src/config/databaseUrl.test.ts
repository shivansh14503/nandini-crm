import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveDatabaseUrl, withConnectionLimit } from './databaseUrl.js';

const base = { DB_SERVER: 'sql1', DB_USER: 'crm', DB_PASSWORD: 'pw' };
const params = (env: NodeJS.ProcessEnv) => resolveDatabaseUrl(env)!.split(';').slice(1);

describe('resolveDatabaseUrl: connection encryption (CRM-340)', () => {
    it('DATABASE_URL wins as written', () => {
        assert.equal(resolveDatabaseUrl({ ...base, DATABASE_URL: 'sqlserver://x:1433;encrypt=false' }), 'sqlserver://x:1433;encrypt=false');
    });

    it('encrypts by default in production, trusting the server certificate unless told otherwise', () => {
        const p = params({ ...base, NODE_ENV: 'production' });
        assert.ok(p.includes('encrypt=true'));
        assert.ok(p.includes('trustServerCertificate=true'));
        assert.ok(params({ ...base, NODE_ENV: 'production', DB_TRUST_SERVER_CERT: 'false' }).includes('trustServerCertificate=false'));
    });

    it('keeps the explicit settings: DB_ENCRYPT=true verifies the certificate, DB_ENCRYPT=false turns it off', () => {
        assert.ok(params({ ...base, NODE_ENV: 'production', DB_ENCRYPT: 'true' }).includes('trustServerCertificate=false'));
        const off = params({ ...base, NODE_ENV: 'production', DB_ENCRYPT: 'false' });
        assert.ok(off.includes('encrypt=false'));
        assert.ok(off.includes('trustServerCertificate=true'));
    });

    it('stays unencrypted by default in development', () => {
        assert.ok(params({ ...base, NODE_ENV: 'development' }).includes('encrypt=false'));
    });
});

describe('withConnectionLimit (code review N3)', () => {
    it('sets the pool size the URL leaves unset', () => {
        assert.equal(withConnectionLimit('sqlserver://x:1433;database=CRM', 20), 'sqlserver://x:1433;database=CRM;connectionLimit=20');
        assert.equal(withConnectionLimit('sqlserver://x:1433;database=CRM;', 20), 'sqlserver://x:1433;database=CRM;connectionLimit=20');
    });

    it('keeps a pool size the URL sets itself', () => {
        assert.equal(withConnectionLimit('sqlserver://x:1433;connectionLimit=5;database=CRM', 20), 'sqlserver://x:1433;connectionLimit=5;database=CRM');
        assert.equal(withConnectionLimit('sqlserver://x:1433;database=CRM; connectionLimit=8', 20), 'sqlserver://x:1433;database=CRM; connectionLimit=8');
    });
});
