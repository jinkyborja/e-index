import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { MAX_PHOTO_BYTES } from '../../shared/profile-photo.js';
import { apiRequest, onSessionExpired } from '../../src/utils/api.js';

process.env.DATABASE_URL ||= 'postgresql://test:test@localhost:5432/eindex_test';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'test-only-jwt-secret-with-at-least-32-characters';

const { createApp } = await import('../src/app.js');
const { assertProfilePhoto } = await import('../src/photo.js');
const hash = value => createHash('sha256').update(value).digest('hex');
const dataUrl = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2];

test('profile photos must be a real PNG, JPEG, GIF or WebP within the size limit', () => {
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
  for (const photo of ['', dataUrl('image/png', PNG), dataUrl('image/jpeg', JPEG), dataUrl('image/gif', Buffer.from('GIF89a..')), dataUrl('image/webp', webp)]) {
    assert.doesNotThrow(() => assertProfilePhoto(photo));
  }
  const largest = Buffer.alloc(MAX_PHOTO_BYTES);
  Buffer.from(PNG).copy(largest);
  assert.doesNotThrow(() => assertProfilePhoto(dataUrl('image/png', largest)));
  assert.throws(() => assertProfilePhoto(dataUrl('image/png', Buffer.concat([largest, Buffer.from([0])]))), { code: 'PHOTO_TOO_LARGE' });
  for (const photo of [
    'javascript:alert(1)', 'https://example.test/photo.png', 'data:image/png;base64,', 'data:image/png;base64,not base64!',
    dataUrl('image/svg+xml', '<svg onload="alert(1)"/>'), dataUrl('text/html', '<script></script>'),
    dataUrl('image/png', '<script></script>'), dataUrl('image/png', JPEG)
  ]) assert.throws(() => assertProfilePhoto(photo), { code: 'INVALID_PHOTO' }, photo.slice(0, 40));
});

async function fixture(photo = '') {
  const user = (id, email) => ({
    id, email, fullName: `Test ${id}`, role: 'TEACHER', status: 'APPROVED', department: 'Education', collegeId: null, college: null,
    staffId: null, photo, notificationPreferences: {}, appearance: 'Light', passwordHash: ''
  });
  const users = [user('one', 'one@example.test'), user('two', 'two@example.test')];
  users[0].passwordHash = users[1].passwordHash = await bcrypt.hash('TeacherPass123!', 4);
  let sessions = [];
  let resetTokens = [{ id: 'reset-1', tokenHash: hash('reset-token'), expiresAt: new Date(Date.now() + 60_000), user: users[1] }];
  const client = {
    user: {
      findUnique: async ({ where }) => users.find(item => item.id === where.id || item.email === where.email) || null,
      update: async ({ where, data }) => Object.assign(users.find(item => item.id === where.id), data)
    },
    session: {
      create: async ({ data }) => { sessions.push({ id: `session-${sessions.length + 1}`, ...data }); },
      findUnique: async ({ where }) => {
        const session = sessions.find(item => item.tokenHash === where.tokenHash);
        return session ? { ...session, user: users.find(item => item.id === session.userId) } : null;
      },
      deleteMany: async ({ where }) => {
        sessions = sessions.filter(item => !Object.entries(where).every(([key, value]) => item[key] === value));
      }
    },
    passwordResetToken: {
      findUnique: async ({ where }) => resetTokens.find(item => item.tokenHash === where.tokenHash) || null,
      deleteMany: async ({ where }) => {
        const count = resetTokens.length;
        resetTokens = resetTokens.filter(item => item.id !== where.id);
        return { count: count - resetTokens.length };
      }
    },
    auditLog: { create: async () => ({}) }
  };
  const app = createApp({ prisma: { ...client, $transaction: operation => operation(client) }, production: false });
  const agent = request.agent(app);
  const login = await agent.post('/api/auth/login').send({ email: 'one@example.test', password: 'TeacherPass123!' });
  assert.equal(login.status, 200);
  return { agent, users, sessions: () => sessions, cookie: login.headers['set-cookie'][0].split(';')[0], app };
}

test('the profile API refuses an invalid new photo but keeps an unchanged saved one', async () => {
  const { agent, users } = await fixture('https://example.test/old-photo');
  const save = photo => agent.patch('/api/data/profile').send({ fullName: 'New Name', email: 'one@example.test', photo });
  const refused = await save('javascript:alert(1)');
  assert.deepEqual([refused.status, refused.body.error.code, users[0].fullName], [400, 'INVALID_PHOTO', 'Test one']);
  assert.equal((await save('https://example.test/old-photo')).status, 200);
  assert.equal((await save(dataUrl('image/png', PNG))).status, 200);
  assert.equal(users[0].photo, dataUrl('image/png', PNG));
});

test('resetting a password ends the session of whoever was signed in on that browser', async () => {
  const { agent, app, cookie, sessions } = await fixture();
  const response = await agent.post('/api/auth/reset-password').send({ token: 'reset-token', password: 'Brand-new-1' });
  assert.equal(response.status, 200);
  assert.match(response.headers['set-cookie'][0], /Expires=Thu, 01 Jan 1970/);
  assert.equal(sessions().length, 0);
  assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 401);
});

test('an expired session closes an open portal once, with a clear message', async () => {
  const originalFetch = globalThis.fetch;
  const reply = (status, code) => new Response(JSON.stringify({ error: { code, message: 'Server message' } }), {
    status, headers: { 'Content-Type': 'application/json' }
  });
  let open = true;
  let closed = 0;
  onSessionExpired(() => { if (!open) return false; open = false; closed += 1; return true; });
  try {
    globalThis.fetch = async () => reply(401, 'INVALID_CREDENTIALS');
    await assert.rejects(apiRequest('/x'), { message: 'Server message' });
    assert.equal(closed, 0);
    globalThis.fetch = async () => reply(401, 'UNAUTHENTICATED');
    await assert.rejects(apiRequest('/x'), { message: /session has expired/ });
    await assert.rejects(apiRequest('/x'), { message: 'Server message' });
    assert.equal(closed, 1);
  } finally {
    globalThis.fetch = originalFetch;
    onSessionExpired(() => false);
  }
});
