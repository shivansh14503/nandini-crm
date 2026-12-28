import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeDevice } from './signInDevice.js';

const office = '203.0.113.5';
const chrome = { label: 'Chrome on Windows', ip: office };
const phone = { label: 'Chrome on Android', ip: '198.51.100.7' };

describe('a sign-in from a browser whose cookie is unknown (CRM-712)', () => {
    it('the first sign-in ever is noted without a word', () => {
        assert.equal(judgeDevice(chrome, [], []).isNew, false);
    });

    it('before any device was kept, the browser and address of an earlier sign-in count as the same device', () => {
        assert.equal(judgeDevice(chrome, [], [phone, chrome]).isNew, false);
        assert.deepEqual(judgeDevice(phone, [], [chrome]), { isNew: true, newPlace: true });
        assert.equal(judgeDevice({ ...chrome, ip: '198.51.100.9' }, [], [chrome]).isNew, true, 'the same browser elsewhere');
    });

    it('once a device is kept, one without its cookie is new, however much it looks like it', () => {
        assert.deepEqual(judgeDevice(chrome, [chrome], [chrome]), { isNew: true, newPlace: false }, 'a colleague’s PC beside theirs');
    });

    it('is a new place when no device or sign-in of theirs had the address, or it can’t be told', () => {
        assert.equal(judgeDevice(phone, [chrome], []).newPlace, true);
        assert.equal(judgeDevice({ ...phone, ip: office }, [chrome], []).newPlace, false);
        assert.equal(judgeDevice({ ...phone, ip: office }, [phone], [chrome]).newPlace, false);
        assert.equal(judgeDevice({ ...chrome, ip: null }, [chrome], []).newPlace, true);
        assert.equal(judgeDevice({ ...chrome, ip: '127.0.0.1' }, [{ ...chrome, ip: '127.0.0.1' }], []).newPlace, true, 'behind a proxy that isn’t trusted');
    });
});
