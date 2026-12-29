import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgresql://test:test@localhost:5432/eindex_test';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'test-only-jwt-secret-with-at-least-32-characters';

const { createApp } = await import('../src/app.js');
const { SESSION_COOKIE } = await import('../src/auth.js');

function fixture(role = 'ADMIN') {
  const user = { id: 'u1', email: 'u1@example.test', fullName: 'Test User', role, status: 'APPROVED' };
  const token = 'session-token';
  const db = { colleges: [{ id: 'c1', code: 'CAS', name: 'College of Arts and Sciences', isActive: true }], audit: [] };
  const client = {
    session: { findUnique: async ({ where }) => where.tokenHash === createHash('sha256').update(token).digest('hex') ? { id: 's', expiresAt: new Date(Date.now() + 60_000), user } : null },
    college: {
      findMany: async ({ where } = {}) => db.colleges.filter(item => where?.isActive === undefined || item.isActive === where.isActive),
      create: async ({ data }) => {
        const college = { id: `c${db.colleges.length + 1}`, isActive: false, ...data };
        db.colleges.push(college);
        return college;
      }
    },
    auditLog: { create: async ({ data }) => { db.audit.push(data); } }
  };
  const app = createApp({ prisma: { ...client, $transaction: operation => operation(client) }, production: false });
  const add = (body, cookie = `${SESSION_COOKIE}=${token}`) => request(app).post('/api/data/colleges').set('Cookie', cookie).send(body);
  return { db, add, app };
}

test('only administrators can add colleges', async () => {
  const teacher = fixture('TEACHER');
  assert.equal((await teacher.add({ code: 'NEW', name: 'New College' })).status, 403);
  assert.equal((await teacher.add({ code: 'NEW', name: 'New College' }, 'none=1')).status, 401);
  assert.equal(teacher.db.colleges.length, 1);
});

test('a new college is trimmed, uppercased, inactive, audited and not offered to teachers', async () => {
  const { db, add, app } = fixture();
  const response = await add({ code: ' law ', name: '  College   of Law ', isActive: true });
  assert.equal(response.status, 201);
  assert.deepEqual([db.colleges[1].code, db.colleges[1].name, db.colleges[1].isActive], ['LAW', 'College of Law', false]);
  assert.deepEqual([db.audit.length, db.audit[0].type, db.audit[0].target, db.audit[0].actorId], [1, 'COLLEGE_CREATED', 'College of Law', 'u1']);
  const choices = await request(app).get('/api/auth/colleges');
  assert.deepEqual(choices.body.map(item => item.code), ['CAS']);
});

test('duplicate codes and names are refused in any letter case, with a clear message', async () => {
  const { db, add } = fixture();
  const code = await add({ code: 'cas', name: 'Something Else' });
  assert.deepEqual([code.status, code.body.error.message], [409, 'The college code CAS is already used by College of Arts and Sciences.']);
  const name = await add({ code: 'NEW', name: 'COLLEGE of  arts and SCIENCES' });
  assert.deepEqual([name.status, name.body.error.message], [409, 'A college named College of Arts and Sciences already exists.']);
  assert.deepEqual([db.colleges.length, db.audit.length], [1, 0]);
});

test('_, % and \\ in college codes and names are literal, and letter case is still ignored', async () => {
  const { add } = fixture();
  for (const [code, name] of [['C_S', 'College of Arts and Science_'], ['C%', 'College%'], ['%', '%'], ['C\\S', 'College\\Arts']]) {
    assert.equal((await add({ code, name })).status, 201, code);
  }
  for (const [code, name] of [['c_s', 'New'], ['c%', 'New'], ['c\\s', 'New'], ['NEW', 'COLLEGE%'], ['NEW', 'college\\arts']]) {
    assert.equal((await add({ code, name })).status, 409, `${code} ${name}`);
  }
});

test('college code and name are required and limited in length', async () => {
  const { db, add } = fixture();
  for (const [body, message] of [
    [{ name: 'A' }, 'College code is required.'], [{ code: '  ', name: 'A' }, 'College code is required.'],
    [{ code: 'ABCDEFGHI', name: 'A' }, 'College code must be 8 characters or fewer.'],
    [{ code: 'A' }, 'College name is required.'], [{ code: 'A', name: ' ' }, 'College name is required.'],
    [{ code: 'A', name: 'x'.repeat(121) }, 'College name must be 120 characters or fewer.']
  ]) {
    const response = await add(body);
    assert.deepEqual([response.status, response.body.error.details[0].message], [400, message]);
  }
  assert.equal(db.colleges.length, 1);
  assert.equal((await add({ code: 'ABCDEFGH', name: 'x'.repeat(120) })).status, 201);
});
