import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryKVStore } from '@nangohq/kvstore';

import { acquireSyncConflict, releaseSyncConflict, SYNC_CONFLICT_ERROR_MESSAGE, SYNC_CONFLICT_SAME_TASK_ERROR_MESSAGE } from './service.js';

import type * as KVStoreModule from '@nangohq/kvstore';

const store = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock('@nangohq/kvstore', async (importOriginal) => {
    const original = await importOriginal<typeof KVStoreModule>();
    return { ...original, getKVStore: () => Promise.resolve(store.current) };
});

const lock = { environmentId: 1, scriptType: 'sync', syncId: 'sync-1', ttlMs: 60_000 };

describe('sync conflict lock', () => {
    beforeEach(() => {
        store.current = new InMemoryKVStore();
    });

    it('refuses another task with a conflict', async () => {
        expect((await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false })).isOk()).toBe(true);

        const res = await acquireSyncConflict({ ...lock, taskId: 'task-2', refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_ERROR_MESSAGE);
    });

    it('tells a repeat of the task holding the lock apart from a conflict', async () => {
        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false });

        const res = await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_SAME_TASK_ERROR_MESSAGE);
    });

    it("doesn't release a lock another task holds", async () => {
        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false });
        await releaseSyncConflict({ ...lock, taskId: 'task-1' });
        await acquireSyncConflict({ ...lock, taskId: 'task-2', refresh: false });

        // A late release from task-1 leaves task-2's lock in place
        await releaseSyncConflict({ ...lock, taskId: 'task-1' });

        const res = await acquireSyncConflict({ ...lock, taskId: 'task-3', refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_ERROR_MESSAGE);
    });

    it('keeps working for callers that send no task id', async () => {
        expect((await acquireSyncConflict({ ...lock, refresh: false })).isOk()).toBe(true);

        const res = await acquireSyncConflict({ ...lock, refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_ERROR_MESSAGE);

        await releaseSyncConflict(lock);
        expect((await acquireSyncConflict({ ...lock, refresh: false })).isOk()).toBe(true);
    });

    it('extends its own lock on refresh', async () => {
        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false });

        expect((await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: true })).isOk()).toBe(true);

        const res = await acquireSyncConflict({ ...lock, taskId: 'task-2', refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_ERROR_MESSAGE);
    });

    it('does not bring back a released lock on refresh', async () => {
        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: false });
        await releaseSyncConflict({ ...lock, taskId: 'task-1' });

        // A refresh that was already in flight when the lock was released
        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: true });

        expect((await acquireSyncConflict({ ...lock, taskId: 'task-2', refresh: false })).isOk()).toBe(true);
    });

    it('does not take over the lock of another task on refresh', async () => {
        await acquireSyncConflict({ ...lock, taskId: 'task-2', refresh: false });

        await acquireSyncConflict({ ...lock, taskId: 'task-1', refresh: true });
        await releaseSyncConflict({ ...lock, taskId: 'task-1' });

        const res = await acquireSyncConflict({ ...lock, taskId: 'task-3', refresh: false });
        expect(res.isErr() && res.error.message).toBe(SYNC_CONFLICT_ERROR_MESSAGE);
    });
});
