import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgresql://test:test@localhost:5432/eindex_test';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'test-only-jwt-secret-with-at-least-32-characters';

const { createApp, databaseFailureReason } = await import('../src/app.js');
const { databaseUrlProblem, missingRequiredEnvironment } = await import('../src/env.js');
const { buildDatasourceUrl } = await import('../src/datasource-url.js');
const passwordHash = await bcrypt.hash('Teacher123!', 4);

function fakePrisma(account) {
  const sessions = new Map();
  const user = { ...account };
  return {
    sessions,
    $queryRaw: async () => [{ result: 1 }],
    $transaction: operation => operation({
      session: {
        create: async ({ data }) => {
          const record = { id: `session-${sessions.size + 1}`, ...data, user };
          sessions.set(data.tokenHash, record);
          return record;
        }
      },
      user: {
        update: async () => ({ ...user }),
        findUnique: async () => null
      },
      auditLog: { create: async () => ({}) }
    }),
    session: {
      findUnique: async ({ where }) => sessions.get(where.tokenHash) || null,
      delete: async ({ where }) => {
        for (const [hash, record] of sessions) if (record.id === where.id) sessions.delete(hash);
      },
      deleteMany: async ({ where }) => {
        sessions.delete(where.tokenHash);
      }
    },
    user: {
      findUnique: async ({ where }) => where.email === user.email ? { ...user } : null
    },
    auditLog: { create: async () => ({}) }
  };
}

function appFor(account) {
  return createApp({
    prisma: fakePrisma(account),
    allowedOrigins: ['http://localhost:5173'],
    production: false
  });
}

test('health endpoint is available without a database session', async () => {
  const response = await request(appFor({})).get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { ok: true, db: true });
});

test('health endpoint returns a safe database failure response and logs sanitized details', async () => {
  const failure = Object.assign(
    new Error('Can’t reach database server at `private.pooler.example:5432` using postgresql://dbuser:dbpassword@private.pooler.example/postgres'),
    { code: 'P1001' }
  );
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const response = await request(createApp({
      prisma: { $queryRaw: async () => { throw failure; } },
      production: false
    })).get('/api/health');
    assert.equal(response.status, 503);
    assert.deepEqual(response.body, { ok: false, db: false, reason: 'connection_refused' });
    assert.equal(databaseFailureReason(failure), 'connection_refused');
    assert.equal(logs.length, 1);
    assert.match(logs[0], /P1001/);
    assert.doesNotMatch(logs[0], /private\.pooler\.example|dbpassword|dbuser|postgresql:\/\//);
  } finally {
    console.error = originalError;
  }
});

test('database failure reasons use safe short codes', () => {
  assert.equal(databaseFailureReason({ code: 'P1000' }), 'access_denied');
  assert.equal(databaseFailureReason({ code: 'ETIMEDOUT' }), 'timeout');
  assert.equal(databaseFailureReason({ code: 'P1011' }), 'ssl_error');
  assert.equal(databaseFailureReason({ code: 'MISSING_ENV' }), 'missing_env');
  assert.equal(databaseFailureReason({ code: 'unrecognized' }), 'unknown');
});

test('startup validation reports only missing environment variable names', () => {
  assert.deepEqual(missingRequiredEnvironment({}), ['DATABASE_URL', 'JWT_SECRET']);
  assert.deepEqual(missingRequiredEnvironment({
    DB_HOST: 'old.example.test', DB_PORT: '3306', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'd'
  }), ['DATABASE_URL', 'JWT_SECRET']);
  assert.deepEqual(missingRequiredEnvironment({
    DATABASE_URL: 'postgresql://dbuser:dbpassword@db.example.test/eindex'
  }), ['JWT_SECRET']);
});

test('database URL keeps the pooler login and requires TLS for remote hosts', () => {
  const url = new URL(buildDatasourceUrl({
    DATABASE_URL: 'postgresql://postgres.ref:p%40ss@pooler.example.test:5432/postgres',
    DB_CONNECT_TIMEOUT_MS: 10000
  }));
  assert.equal(url.username, 'postgres.ref');
  assert.equal(url.password, 'p%40ss');
  assert.equal(url.port, '5432');
  assert.equal(url.searchParams.get('sslmode'), 'require');
  assert.equal(url.searchParams.get('connection_limit'), '5');
  assert.equal(url.searchParams.get('connect_timeout'), '10');
});

test('database URL respects explicit settings', () => {
  const explicit = new URL(buildDatasourceUrl({
    DATABASE_URL: 'postgresql://u:p@db.example.test/eindex?sslmode=disable&connection_limit=2',
    DB_CONNECT_TIMEOUT_MS: 10000
  }));
  assert.equal(explicit.searchParams.get('sslmode'), 'disable');
  assert.equal(explicit.searchParams.get('connection_limit'), '2');
});

test('an invalid database URL is explained without revealing its contents', () => {
  assert.equal(databaseUrlProblem('postgresql://u:p%40ss@db.example.test:5432/postgres'), null);
  const envFile = fileURLToPath(new URL('../src/env.js', import.meta.url));
  for (const [value, reason] of [
    ['"postgresql://dbuser:hiddenpw@db.example.test:5432/postgres"', /remove the quotes/],
    ['postgresql://dbuser:hiddenpw#1@db.example.test:5432/postgres', /URL-encode/],
    ['postgresql://dbuser:hiddenpw@<POOLER_HOST>:5432/postgres', /placeholder/],
    ['mysql://dbuser:hiddenpw@db.example.test:3306/eindex', /postgresql:\/\//]
  ]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [envFile], {
      env: { ...process.env, DATABASE_URL: value }, encoding: 'utf8'
    });
    assert.notEqual(status, 0);
    assert.match(stderr, reason);
    assert.doesNotMatch(stdout + stderr, /hiddenpw|dbuser|example\.test/);
  }
});

test('startup names every invalid variable without revealing its value', () => {
  const envFile = fileURLToPath(new URL('../src/env.js', import.meta.url));
  const start = overrides => spawnSync(process.execPath, [envFile], {
    env: { ...process.env, ...overrides }, encoding: 'utf8'
  });
  const { status, stderr } = start({
    DATABASE_URL: 'mysql://hiddenvalue@db.example.test/d',
    JWT_SECRET: 'hiddenvalue',
    BREVO_SENDER_EMAIL: 'hiddenvalue',
    FRONTEND_URL: 'hiddenvalue'
  });
  assert.notEqual(status, 0);
  for (const name of ['DATABASE_URL', 'JWT_SECRET', 'BREVO_SENDER_EMAIL', 'FRONTEND_URL']) {
    assert.match(stderr, new RegExp(`Error: Invalid server environment configuration.*${name}: `));
  }
  assert.doesNotMatch(stderr, /hiddenvalue/);
  assert.equal(start({ BREVO_API_KEY: '', BREVO_SENDER_EMAIL: '', FRONTEND_URL: ' ' }).status, 0);
  assert.match(start({ JWT_SECRET: '' }).stderr, /JWT_SECRET is missing/);
});

test('local loopback Vite origin is allowed in development', async () => {
  const app = createApp({ prisma: fakePrisma({}), production: false });
  const response = await request(app)
    .get('/api/health')
    .set('Origin', 'http://127.0.0.1:5173');

  assert.equal(response.status, 200);
  assert.equal(response.headers['access-control-allow-origin'], 'http://127.0.0.1:5173');
});

test('login creates an HttpOnly cookie and /me returns only safe account data', async () => {
  const app = appFor({
    id: 'teacher-1', email: 'teacher@example.test', passwordHash,
    fullName: 'Test Teacher', role: 'TEACHER', status: 'APPROVED',
    department: 'Computer Studies', collegeId: '00000000-0000-4000-8000-000000000003',
    college: {
      id: '00000000-0000-4000-8000-000000000003',
      code: 'CCS',
      name: 'College of Computer Studies (CCS)',
      isActive: false
    },
    staffId: '234566'
  });
  const agent = request.agent(app);

  const login = await agent.post('/api/auth/login').send({
    email: 'TEACHER@example.test', password: 'Teacher123!', role: 'teacher'
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.email, 'teacher@example.test');
  assert.equal(login.body.user.role, 'teacher');
  assert.equal(login.body.user.passwordHash, undefined);
  assert.equal(login.body.user.department, 'Computer Studies');
  assert.equal(login.body.user.collegeId, '00000000-0000-4000-8000-000000000003');
  assert.equal(login.body.user.collegeName, 'College of Computer Studies (CCS)');
  assert.equal(login.body.user.collegeIsActive, false);
  assert.match(login.headers['set-cookie'][0], /HttpOnly/i);
  assert.match(login.headers['set-cookie'][0], /SameSite=Strict/i);

  const me = await agent.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.fullName, 'Test Teacher');
  assert.equal(me.body.user.department, 'Computer Studies');
  assert.equal(me.body.user.collegeId, '00000000-0000-4000-8000-000000000003');
  assert.equal(me.body.user.collegeIsActive, false);
});

test('login without a selected portal uses the account role', async () => {
  const app = appFor({
    id: 'admin-1', email: 'admin@example.test', passwordHash,
    fullName: 'Test Administrator', role: 'ADMIN', status: 'APPROVED',
    department: 'Administration', staffId: null
  });
  const response = await request(app).post('/api/auth/login').send({
    email: 'admin@example.test', password: 'Teacher123!'
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.user.role, 'admin');
});

test('pending accounts and role mismatches cannot start a session', async t => {
  await t.test('pending teacher', async () => {
    const app = appFor({
      id: 'pending-1', email: 'pending@example.test', passwordHash,
      fullName: 'Pending Teacher', role: 'TEACHER', status: 'PENDING',
      department: 'Education', staffId: null
    });
    const response = await request(app).post('/api/auth/login').send({
      email: 'pending@example.test', password: 'Teacher123!', role: 'teacher'
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ACCOUNT_PENDING');
    assert.equal(response.headers['set-cookie'], undefined);
  });

  await t.test('wrong portal role', async () => {
    const app = appFor({
      id: 'teacher-1', email: 'teacher@example.test', passwordHash,
      fullName: 'Test Teacher', role: 'TEACHER', status: 'APPROVED',
      department: 'Education', staffId: '234566'
    });
    const response = await request(app).post('/api/auth/login').send({
      email: 'teacher@example.test', password: 'Teacher123!', role: 'admin'
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'ROLE_MISMATCH');
  });
});

test('invalid credentials return a generic authentication error', async () => {
  const app = appFor({
    id: 'teacher-1', email: 'teacher@example.test', passwordHash,
    fullName: 'Test Teacher', role: 'TEACHER', status: 'APPROVED',
    department: 'Education', staffId: '234566'
  });
  const response = await request(app).post('/api/auth/login').send({
    email: 'teacher@example.test', password: 'wrong-password', role: 'teacher'
  });
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
});

test('logout removes the persisted session and expires the cookie', async () => {
  const app = appFor({
    id: 'teacher-1', email: 'teacher@example.test', passwordHash,
    fullName: 'Test Teacher', role: 'TEACHER', status: 'APPROVED',
    department: 'Education', staffId: '234566'
  });
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({
    email: 'teacher@example.test', password: 'Teacher123!', role: 'teacher'
  });

  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 204);
  assert.match(logout.headers['set-cookie'][0], /Expires=/i);
  assert.equal((await agent.get('/api/auth/me')).status, 401);
});
