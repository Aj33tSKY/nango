import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import db from '@nangohq/database';
import { inviteEmail, seeders, userService } from '@nangohq/shared';

import { isSuccess, runServer, shouldBeProtected, shouldRequireQueryEnv } from '../../../utils/tests.js';

import type { EnvironmentRole } from '@nangohq/types';

const route = '/api/v1/team';
let api: Awaited<ReturnType<typeof runServer>>;
describe(`GET ${route}`, () => {
    beforeAll(async () => {
        api = await runServer();
    });
    afterAll(() => {
        api.server.close();
    });

    it('should be protected', async () => {
        const res = await api.fetch(route, { method: 'GET', query: { env: 'dev' } });

        shouldBeProtected(res);
    });

    it('should enforce env query params', async () => {
        const { apiKey } = await seeders.seedAccountEnvAndUser();
        const res = await api.fetch(
            route,
            // @ts-expect-error missing query on purpose
            { token: apiKey.secret, params: { operationId: '1' } }
        );

        shouldRequireQueryEnv(res);
    });

    it('should get team', async () => {
        const { user, account, apiKey } = await seeders.seedAccountEnvAndUser();

        const res = await api.fetch(route, {
            method: 'GET',
            query: { env: 'dev' },
            token: apiKey.secret
        });

        expect(res.res.status).toBe(200);
        isSuccess(res.json);
        expect(res.json).toStrictEqual<typeof res.json>({
            data: {
                invitedUsers: [],
                isAdminTeam: false,
                account: {
                    id: account.id,
                    name: account.name,
                    created_at: expect.toBeIsoDate(),
                    updated_at: expect.toBeIsoDate(),
                    uuid: account.uuid,
                    found_us: null
                },
                users: [
                    {
                        accountId: account.id,
                        email: user.email,
                        id: user.id,
                        name: user.name,
                        uuid: user.uuid,
                        role: 'administrator',
                        gettingStartedClosed: user.getting_started_closed,
                        mfaEnabled: false
                    }
                ]
            }
        });
    });

    it('should return environment roles as stored, for members and invitations', async () => {
        const { user, account, env, apiKey } = await seeders.seedAccountEnvAndUser();
        const member = await seeders.seedUser(account.id);
        const role: [EnvironmentRole] = [{ role: 'environment_viewer', environments: [env.id] }];
        await userService.update({ id: member.id, role });
        await inviteEmail({
            email: 'invitee@example.com',
            name: 'Invitee',
            accountId: account.id,
            invitedByUserId: user.id,
            role,
            trx: db.knex
        });

        const res = await api.fetch(route, { method: 'GET', query: { env: 'dev' }, token: apiKey.secret });

        expect(res.res.status).toBe(200);
        isSuccess(res.json);
        expect(res.json.data.users.find((u) => u.id === member.id)?.role).toStrictEqual(role);
        expect(res.json.data.invitedUsers[0]?.role).toStrictEqual(role);
    });
});
