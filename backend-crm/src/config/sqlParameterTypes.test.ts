import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sql from 'mssql';
// The client's module switches the one text type on, as the running API does.
import './prisma.js';
import { TEXT_PARAMETER_LENGTH, sendTextParametersAsOneType } from './sqlParameterTypes.js';

/** How a value is declared when it is bound the way the Prisma adapter binds it: without a type. */
function declared(value: unknown): { type: unknown; length: number | undefined } {
    const request = new sql.Request();
    request.input('P1', value);
    const { type, length } = request.parameters.P1;
    return { type, length };
}

describe('text parameters are sent as one type (CRM-757)', () => {
    it('declares text of any length up to 4,000 characters as NVARCHAR(4000)', () => {
        for (const text of ['', 'a', 'mumbai', 'x'.repeat(TEXT_PARAMETER_LENGTH)]) {
            assert.deepEqual(declared(text), { type: sql.NVarChar, length: TEXT_PARAMETER_LENGTH }, `length ${text.length}`);
        }
    });

    it('declares no value the same way, so a statement keeps one plan whether a text field is filled or not', () => {
        assert.deepEqual(declared(null), { type: sql.NVarChar, length: TEXT_PARAMETER_LENGTH });
        assert.deepEqual(declared(undefined), { type: sql.NVarChar, length: TEXT_PARAMETER_LENGTH });
    });

    it('leaves longer text to the driver, which sends it as NVARCHAR(MAX)', () => {
        assert.deepEqual(declared('x'.repeat(TEXT_PARAMETER_LENGTH + 1)), { type: sql.NVarChar, length: undefined });
    });

    it('leaves every other value to the driver', () => {
        assert.equal(declared(5).type, sql.Int);
        assert.equal(declared(5_000_000_000).type, sql.BigInt);
        assert.equal(declared(1.5).type, sql.Float);
        assert.equal(declared(true).type, sql.Bit);
        assert.equal(declared(new Date()).type, sql.DateTime);
        assert.equal(declared(Buffer.from('a')).type, sql.VarBinary);
    });

    it('leaves a parameter bound with its own type alone', () => {
        const request = new sql.Request();
        request.input('P1', sql.VarBinary, null);
        request.input('P2', sql.NVarChar(50), 'abc');
        assert.equal(request.parameters.P1.type, sql.VarBinary);
        assert.deepEqual([request.parameters.P2.type, request.parameters.P2.length], [sql.NVarChar, 50]);
    });

    it('is switched on once', () => {
        const input = sql.Request.prototype.input;
        sendTextParametersAsOneType();
        assert.equal(sql.Request.prototype.input, input);
    });
});
