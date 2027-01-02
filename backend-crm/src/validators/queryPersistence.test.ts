/**
 * The browser's configuration copy (frontend-crm/src/lib/queryPersistence.ts, localStorage `crm.queryCache`): what it
 * may hold and when it is written again. Runs the frontend's rules file and, when the frontend's packages are
 * installed, the real cache library.
 *
 * - CRM-770: a save waiting for the network (a paused mutation) is never stored. A password changed while offline
 *   used to sit in localStorage in plain text.
 * - CRM-768: only a change to an allow-listed query writes the copy again, never a list, a record or a notification.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const FRONTEND = path.resolve(import.meta.dirname, '../../../frontend-crm');
const FRONTEND_SRC = path.join(FRONTEND, 'src');
const RULES = path.join(FRONTEND_SRC, 'lib/queryPersistenceRules.ts');
const WRITER = path.join(FRONTEND_SRC, 'lib/queryPersistence.ts');
const QUERY_CORE = path.join(FRONTEND, 'node_modules/@tanstack/query-core/build/modern/index.js');
const skip = existsSync(RULES) ? false : `frontend-crm/src/lib/queryPersistenceRules.ts not found at ${RULES}`;
const skipLibrary = skip || (existsSync(QUERY_CORE) ? false : 'frontend-crm packages are not installed');

type Key = readonly unknown[];
interface FakeQuery {
    queryKey: Key;
    state: { status: string };
}
interface Rules {
    PERSISTED_QUERY_KEYS: readonly Key[];
    isPersistedQueryKey(key: Key): boolean;
    dehydrateOptions: { shouldDehydrateQuery(query: FakeQuery): boolean; shouldDehydrateMutation(mutation: unknown): boolean };
    changesStoredCopy(event: { type: string; query: FakeQuery }): boolean;
}
const loadRules = async (): Promise<Rules> => (await import(pathToFileURL(RULES).href)) as Rules;

const query = (queryKey: Key, status = 'success'): FakeQuery => ({ queryKey, state: { status } });

/** Query keys of record data: never in the copy, and their changes never write it. */
const RECORD_KEYS: Key[] = [
    ['leads', 'list', { page: 1 }],
    ['contacts', 'detail', 'abc'],
    ['masters'],
    ['notifications', 'unread-count'],
    ['profile'],
    ['currencies', 'admin-overview'],
    ['document-series'],
];

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(full);
        return /\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

describe('the browser configuration copy', { skip }, () => {
    it('holds allow-listed queries that have data, and nothing else', async () => {
        const { PERSISTED_QUERY_KEYS, dehydrateOptions, isPersistedQueryKey } = await loadRules();
        for (const key of PERSISTED_QUERY_KEYS) {
            assert.equal(dehydrateOptions.shouldDehydrateQuery(query(key)), true, JSON.stringify(key));
            assert.equal(dehydrateOptions.shouldDehydrateQuery(query([...key, 'part'])), true, `${JSON.stringify(key)} + part`);
            assert.equal(dehydrateOptions.shouldDehydrateQuery(query(key, 'pending')), false, `${JSON.stringify(key)} pending`);
            assert.equal(dehydrateOptions.shouldDehydrateQuery(query(key, 'error')), false, `${JSON.stringify(key)} error`);
        }
        for (const key of RECORD_KEYS) {
            assert.equal(isPersistedQueryKey(key), false, JSON.stringify(key));
            assert.equal(dehydrateOptions.shouldDehydrateQuery(query(key)), false, JSON.stringify(key));
        }
    });

    it('never holds a save that is waiting for the network', async () => {
        const { dehydrateOptions } = await loadRules();
        const waiting = { state: { isPaused: true, status: 'pending', variables: { currentPassword: 'old', newPassword: 'new' } } };
        assert.equal(dehydrateOptions.shouldDehydrateMutation(waiting), false);
    });

    it('is written again only when an allow-listed query is added, updated or removed', async () => {
        const { PERSISTED_QUERY_KEYS, changesStoredCopy } = await loadRules();
        for (const key of PERSISTED_QUERY_KEYS) {
            for (const type of ['added', 'updated', 'removed']) assert.equal(changesStoredCopy({ type, query: query(key) }), true, `${type} ${JSON.stringify(key)}`);
            // Somebody started or stopped reading it: the data is the same.
            for (const type of ['observerAdded', 'observerRemoved', 'observerResultsUpdated', 'observerOptionsUpdated']) {
                assert.equal(changesStoredCopy({ type, query: query(key) }), false, `${type} ${JSON.stringify(key)}`);
            }
        }
        for (const key of RECORD_KEYS) {
            for (const type of ['added', 'updated', 'removed']) assert.equal(changesStoredCopy({ type, query: query(key) }), false, `${type} ${JSON.stringify(key)}`);
        }
    });

    it('is written by one file, through these rules', () => {
        const writer = readFileSync(WRITER, 'utf8');
        assert.match(writer, /persistQueryClientSave\(/, 'lib/queryPersistence.ts saves the copy itself');
        assert.match(writer, /changesStoredCopy\(event\)/, 'lib/queryPersistence.ts saves only on a change to the copy');
        assert.match(writer, /dehydrateOptions/, 'lib/queryPersistence.ts writes what the rules allow');
        // The library's own subscription and provider write on every change of any query or mutation, with its defaults.
        const others = sourceFiles(FRONTEND_SRC).filter((file) => /persistQueryClientSubscribe|PersistQueryClientProvider|persistQueryClient\(/.test(readFileSync(file, 'utf8')));
        assert.deepEqual(
            others.map((file) => path.relative(FRONTEND_SRC, file)),
            [],
            'the library\'s save-on-every-change subscription is not used',
        );
        const writers = sourceFiles(FRONTEND_SRC).filter((file) => /persistQueryClientSave|createSyncStoragePersister/.test(readFileSync(file, 'utf8')));
        assert.deepEqual(writers.map((file) => path.relative(FRONTEND_SRC, file).replaceAll(path.sep, '/')), ['lib/queryPersistence.ts']);
    });
});

describe('the browser configuration copy, with the cache library', { skip: skipLibrary }, () => {
    it('leaves out a password change made while offline, and every record query', async () => {
        const { dehydrateOptions } = await loadRules();
        const core = (await import(pathToFileURL(QUERY_CORE).href)) as {
            QueryClient: new () => {
                setQueryData(key: Key, data: unknown): void;
                getMutationCache(): { build(client: unknown, options: object): { execute(variables: unknown): Promise<unknown>; state: { isPaused: boolean } } };
                clear(): void;
            };
            onlineManager: { setOnline(online: boolean): void };
            dehydrate(client: unknown, options?: object): { queries: { queryKey: Key }[]; mutations: { state: { variables?: unknown } }[] };
        };
        const client = new core.QueryClient();
        core.onlineManager.setOnline(false);
        try {
            client.setQueryData(['form-configs'], { leads: { fields: [] } });
            client.setQueryData(['leads', 'list', { page: 1 }], [{ id: '1', name: 'A customer' }]);
            const mutation = client.getMutationCache().build(client, { mutationFn: async () => 'saved' });
            void mutation.execute({ currentPassword: 'old-secret', newPassword: 'new-secret' }).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.equal(mutation.state.isPaused, true, 'the save waits for the network');

            // The library's default is what used to be stored.
            assert.match(JSON.stringify(core.dehydrate(client)), /new-secret/, 'by default the library stores the waiting save');

            const copy = core.dehydrate(client, dehydrateOptions);
            assert.deepEqual(copy.mutations, []);
            assert.deepEqual(
                copy.queries.map((q) => q.queryKey),
                [['form-configs']],
            );
            assert.doesNotMatch(JSON.stringify(copy), /secret|A customer/);
        } finally {
            core.onlineManager.setOnline(true);
            client.clear();
        }
    });
});
