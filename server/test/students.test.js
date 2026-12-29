import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { academicYear, manilaGreeting } from '../../shared/manila-time.js';
import { decodeCsv, readStudentCsv } from '../../src/utils/student-import.js';

process.env.DATABASE_URL ||= 'postgresql://test:test@localhost:5432/eindex_test';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'test-only-jwt-secret-with-at-least-32-characters';

const { createApp } = await import('../src/app.js');
const { SESSION_COOKIE } = await import('../src/auth.js');

function fixture(role = 'ADMIN') {
  const user = { id: 'u1', email: 'u1@example.test', fullName: 'Test User', role, status: 'APPROVED' };
  const token = 'session-token';
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  // Like PostgreSQL: a case-insensitive "equals" is a pattern (ILIKE), while "in" compares literal text.
  const pattern = value => new RegExp(`^${value.replace(/\\([\s\S])|([%_])|([^\w\s])/g, (all, escaped, wildcard, other) => wildcard
    ? { '%': '[\\s\\S]*', _: '[\\s\\S]' }[wildcard]
    : (escaped ?? other).replace(/\W/g, '\\$&'))}$`, 'i');
  const matches = (filter, value) => value != null && (filter.in ? filter.in.some(item => same(item, value)) : pattern(filter.equals).test(value));
  const db = {
    students: [{ id: 'S-1', name: 'Saved One', program: 'BSIT', yearLevel: 'Irregular', status: 'Active', rfid: 'CARD1' }],
    sections: [{ id: 'sec-a', name: '1A', academicClass: { name: 'IT 101' } }, { id: 'sec-b', name: '2A', academicClass: { name: 'MATH 201' } }],
    enrollments: [{ studentId: 'S-1', sectionId: 'sec-a' }],
    audit: []
  };
  const client = {
    session: { findUnique: async ({ where }) => where.tokenHash === createHash('sha256').update(token).digest('hex') ? { id: 's', expiresAt: new Date(Date.now() + 60_000), user } : null },
    student: {
      findUnique: async ({ where }) => db.students.find(item => item.id === where.id) || null,
      findFirst: async ({ where }) => db.students.find(item => where.rfid
        ? matches(where.rfid, item.rfid) && item.id !== where.id?.not
        : matches(where.id, item.id)) || null,
      findMany: async ({ where }) => db.students.filter(item => where.id ? matches(where.id, item.id) : matches(where.rfid, item.rfid)),
      create: async ({ data }) => { db.students.push(data); },
      createMany: async ({ data }) => { db.students.push(...data); },
      update: async ({ where, data }) => Object.assign(db.students.find(item => item.id === where.id), data)
    },
    classSection: {
      count: async ({ where }) => db.sections.filter(item => where.id.in.includes(item.id)).length,
      findMany: async () => db.sections
    },
    studentEnrollment: {
      createMany: async ({ data }) => { for (const item of data) if (!db.enrollments.some(e => e.studentId === item.studentId && e.sectionId === item.sectionId)) db.enrollments.push(item); },
      deleteMany: async ({ where }) => { db.enrollments = db.enrollments.filter(item => item.studentId !== where.studentId || where.sectionId.notIn.includes(item.sectionId)); }
    },
    auditLog: { create: async ({ data }) => { db.audit.push(data); } }
  };
  const app = createApp({ prisma: { ...client, $transaction: operation => operation(client) }, production: false });
  const send = (method, path, body) => request(app)[method](`/api/data/students${path}`).set('Cookie', `${SESSION_COOKIE}=${token}`).send(body);
  return { db, send };
}
const student = (changes = {}) => ({ id: 'S-2', name: 'New Student', program: 'BSCS', yearLevel: '1st Year', status: 'Active', rfid: '', sectionIds: [], ...changes });

test('teachers cannot add, edit or import students', async () => {
  const { db, send } = fixture('TEACHER');
  for (const [method, path, body] of [['post', '', student()], ['patch', '/S-1', student()], ['post', '/import', { students: [student()] }]]) {
    assert.equal((await send(method, path, body)).status, 403);
  }
  assert.equal(db.students.length, 1);
});

test('adding a student saves classes and refuses duplicates and invalid values', async () => {
  const { db, send } = fixture();
  assert.equal((await send('post', '', student({ sectionIds: ['sec-a', 'sec-b', 'sec-a'] }))).status, 201);
  assert.equal(db.enrollments.filter(item => item.studentId === 'S-2').length, 2);
  assert.equal(db.students[1].rfid, null);
  assert.equal(db.audit[0].type, 'CREATE');
  for (const [changes, status] of [
    [{ id: 's-1' }, 409], [{ id: 'S-3', rfid: 'card1' }, 409], [{ id: 'S-3', sectionIds: ['missing'] }, 400],
    [{ id: 'bad/id' }, 400], [{ id: 'S-3', name: ' ' }, 400], [{ id: 'S-3', yearLevel: '9th Year' }, 400], [{ id: 'S-3', status: 'Gone' }, 400]
  ]) assert.equal((await send('post', '', student(changes))).status, status, JSON.stringify(changes));
  assert.equal(db.students.length, 2);
});

test('editing a student replaces classes and keeps an unchanged older year level', async () => {
  const { db, send } = fixture();
  const edit = changes => send('patch', '/S-1', { name: 'Renamed', program: 'BSIT', yearLevel: 'Irregular', status: 'Inactive', rfid: 'CARD1', sectionIds: ['sec-b'], ...changes });
  assert.equal((await edit()).status, 200);
  assert.deepEqual([db.students[0].name, db.students[0].status, db.enrollments], ['Renamed', 'Inactive', [{ studentId: 'S-1', sectionId: 'sec-b' }]]);
  assert.equal((await edit({ yearLevel: 'Other' })).status, 400);
  assert.equal((await edit({ sectionIds: undefined })).status, 400);
  assert.equal((await send('patch', '/none', student())).status, 404);
});

test('_, % and \\ in student IDs and RFIDs are literal, and letter case is still ignored', async () => {
  const { db, send } = fixture();
  const add = changes => send('post', '', student(changes));
  assert.equal((await add({ id: 'AXB', rfid: 'CXD' })).status, 201);
  assert.equal((await add({ id: 'A_B', rfid: 'C_D' })).status, 201);
  assert.equal((await add({ id: 'P-1', rfid: 'C%' })).status, 201);
  assert.equal((await add({ id: 'P-2', rfid: '%' })).status, 201);
  assert.equal((await add({ id: 'P-3', rfid: 'c\\d' })).status, 201);
  for (const [changes, code] of [
    [{ id: 'a_b' }, 'STUDENT_ID_IN_USE'], [{ id: 'P-4', rfid: 'c_d' }, 'RFID_IN_USE'],
    [{ id: 'P-4', rfid: 'c%' }, 'RFID_IN_USE'], [{ id: 'P-4', rfid: 'C\\D' }, 'RFID_IN_USE']
  ]) assert.equal((await add(changes)).body.error.code, code, JSON.stringify(changes));
  const edit = rfid => send('patch', '/P-2', { ...student(), rfid });
  for (const rfid of ['C__', 'c\\_d', 'CX%']) assert.equal((await edit(rfid)).status, 200, rfid);
  for (const rfid of ['c_D', 'C\\D']) assert.equal((await edit(rfid)).status, 409, rfid);
  assert.equal(db.students.length, 6);
});

test('an import saves every row, or none with each problem listed', async () => {
  const { db, send } = fixture();
  const row = (id, changes = {}) => ({ id, name: `Name ${id}`, program: 'BSIT', yearLevel: '1st Year', ...changes });
  const bad = await send('post', '/import', { students: [
    row('N-1'), row('n-1'), row('s-1'), row('N-2', { rfid: 'card1' }), row('N-3', { className: 'IT 101', section: 'Z' }), row('N-4', { className: 'IT 101' }), row('N-5', { name: '' }), 'text'
  ] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'IMPORT_INVALID');
  assert.deepEqual([...new Set(bad.body.error.details.map(item => item.row))], [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(db.students.length, 1);
  assert.equal((await send('post', '/import', { students: [] })).status, 400);
  assert.equal((await send('post', '/import', { students: Array(501).fill(row('X')) })).status, 400);
  const good = await send('post', '/import', { students: [row('N-1', { className: 'it 101', section: '1a' }), row('N-2')] });
  assert.deepEqual([good.status, good.body.imported, db.students.length], [201, 2, 3]);
  assert.ok(db.enrollments.some(item => item.studentId === 'N-1' && item.sectionId === 'sec-a'));
  assert.deepEqual(Object.keys(db.students[1]).sort(), ['id', 'name', 'program', 'rfid', 'status', 'yearLevel']);
});

test('student CSV files are read with quotes, Excel encoding and flexible headers', () => {
  const rows = readStudentCsv('\uFEFFStudent ID;Full Name;Program;Year Level;Status\r\n1;"Dela Cruz; ""JP"" Juan";BSIT;2;inactive\r\n\r\n');
  assert.deepEqual(rows, [{ id: '1', name: 'Dela Cruz; "JP" Juan', program: 'BSIT', yearLevel: '2nd Year', status: 'Inactive', rfid: '', className: '', section: '' }]);
  assert.equal(readStudentCsv('id,name,program,year\n1,A,B,4th year')[0].yearLevel, '4th Year');
  assert.equal(decodeCsv(Uint8Array.from([0x50, 0x65, 0xf1, 0x61])), 'Peña');
  assert.equal(decodeCsv(new TextEncoder().encode('Peña')), 'Peña');
  assert.throws(() => readStudentCsv('name\nA'), /Student ID, Program, Year Level/);
  assert.throws(() => readStudentCsv('id,name,program,year'), /no students/);
});

test('the academic year changes in June and the greeting follows Manila time', () => {
  assert.equal(academicYear(new Date('2027-01-05T00:00:00Z')), '2026-2027');
  assert.equal(academicYear(new Date('2027-05-31T15:59:00Z')), '2026-2027');
  assert.equal(academicYear(new Date('2027-05-31T16:00:00Z')), '2027-2028');
  const greetings = ['16:00', '03:59', '04:00', '09:59', '10:00', '15:59'].map(time => manilaGreeting(new Date(`2026-12-29T${time}:00Z`)));
  assert.deepEqual(greetings, ['Good Morning', 'Good Morning', 'Good Afternoon', 'Good Afternoon', 'Good Evening', 'Good Evening']);
});
