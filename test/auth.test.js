import test from 'node:test';
import assert from 'node:assert/strict';

import AccountSession, {
  credentialsFromFacebook,
  credentialsFromGoogle,
} from '../src/auth/AccountSession.js';
import { AuthRealm } from '../src/protocol/account-protocol.js';

function makeJwt(expSeconds) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.sig`;
}

test('credentialsFromFacebook and credentialsFromGoogle parse expiry deadlines', () => {
  const now = 1_700_000_000_000;
  const fb = credentialsFromFacebook(
    { authResponse: { accessToken: 'fb-tok', expiresIn: 120 } },
    now,
  );
  assert.deepEqual(fb, { token: 'fb-tok', expiresAt: now + 120_000 });

  const jwt = makeJwt(Math.floor((now + 300_000) / 1000));
  const google = credentialsFromGoogle(
    { id_token: jwt, expires_at: now + 600_000 },
    now,
  );
  assert.equal(google.token, jwt);
  assert.equal(google.expiresAt, now + 300_000);
});

test('AccountSession refreshes near expiry and cancels stale refreshes on clear', async () => {
  let clock = 1_000_000;
  let refreshCount = 0;
  const session = new AccountSession({
    provider: 'facebook',
    realm: AuthRealm.Facebook,
    now: () => clock,
    refreshSkewMs: 60_000,
    refresh: async () => {
      refreshCount++;
      return { token: `refreshed-${refreshCount}`, expiresAt: clock + 300_000 };
    },
  });

  assert.equal(session.update({ token: 'initial', expiresAt: clock + 120_000 }), true);
  const first = await session.getValidCredentials();
  assert.equal(first.token, 'initial');
  assert.equal(refreshCount, 0);

  // Advance into refresh skew window
  clock += 70_000;
  const second = await session.getValidCredentials();
  assert.equal(second.token, 'refreshed-1');
  assert.equal(refreshCount, 1);

  // Invalidate triggers refresh on next call
  session.invalidate();
  const third = await session.getValidCredentials();
  assert.equal(third.token, 'refreshed-2');
  assert.equal(refreshCount, 2);

  // Clear wipes session
  session.clear();
  assert.equal(session.usableCredentials(), null);
  assert.equal(await session.getValidCredentials(), null);
});
