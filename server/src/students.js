import { Router } from 'express';
import { z } from 'zod';
import {
  MAX_IMPORT_ROWS, MAX_STUDENT_ID_LENGTH, MAX_STUDENT_TEXT_LENGTH, STUDENT_ID_PATTERN, STUDENT_STATUSES, YEAR_LEVELS
} from '../../shared/students.js';
import { asyncHandler, HttpError } from './errors.js';
import { requireRole } from './auth.js';

const text = label => z.string(`${label} is required.`).trim()
  .min(1, `${label} is required.`)
  .max(MAX_STUDENT_TEXT_LENGTH, `${label} must be ${MAX_STUDENT_TEXT_LENGTH} characters or fewer.`);
const studentId = z.string('Student ID is required.').trim()
  .min(1, 'Student ID is required.')
  .max(MAX_STUDENT_ID_LENGTH, `Student ID must be ${MAX_STUDENT_ID_LENGTH} characters or fewer.`)
  .regex(new RegExp(`^${STUDENT_ID_PATTERN}$`), 'Student ID can use only letters, numbers, hyphens, periods and underscores.');
const rfid = z.string().trim().max(MAX_STUDENT_ID_LENGTH, `RFID must be ${MAX_STUDENT_ID_LENGTH} characters or fewer.`)
  .default('').transform(value => value || null);
const yearLevel = z.enum(YEAR_LEVELS, `Year level must be one of: ${YEAR_LEVELS.join(', ')}.`);
const status = z.enum(STUDENT_STATUSES, `Status must be ${STUDENT_STATUSES.join(' or ')}.`);
const sectionIds = z.array(z.string().min(1).max(191)).max(50).transform(ids => [...new Set(ids)]);

const createSchema = z.object({
  id: studentId, name: text('Full name'), program: text('Program'), yearLevel, status, rfid, sectionIds: sectionIds.default([])
});
const importRowSchema = z.object({
  id: studentId, name: text('Full name'), program: text('Program'), yearLevel, status: status.default('Active'), rfid,
  className: z.string().trim().max(191).default(''),
  section: z.string().trim().max(191).default('')
});

// Saved records may hold older values, which stay valid while unchanged.
const updateSchema = saved => z.object({
  name: text('Full name'),
  program: text('Program'),
  yearLevel: z.union([z.literal(saved.yearLevel), yearLevel], `Year level must be one of: ${YEAR_LEVELS.join(', ')}.`),
  status: z.union([z.literal(saved.status), status], `Status must be ${STUDENT_STATUSES.join(' or ')}.`),
  rfid,
  sectionIds
});

const sameText = value => value.toLowerCase();
// A case-insensitive "equals" treats _, % and \ as pattern characters; "in" compares literal text.
const ignoringCase = values => ({ in: values, mode: 'insensitive' });

async function assertRfidAvailable(tx, value, ownId) {
  if (!value) return;
  const owner = await tx.student.findFirst({
    where: { rfid: ignoringCase([value]), ...(ownId ? { id: { not: ownId } } : {}) },
    select: { id: true }
  });
  if (owner) throw new HttpError(409, 'RFID_IN_USE', `This RFID is already assigned to student ${owner.id}.`);
}

async function assertSectionsExist(tx, ids) {
  if (ids.length && await tx.classSection.count({ where: { id: { in: ids } } }) !== ids.length) {
    throw new HttpError(400, 'SECTION_NOT_FOUND', 'One of the selected class sections no longer exists. Reload the page and try again.');
  }
}

// Returns the validated rows, or every problem found with its row number.
async function checkImport(tx, rows) {
  const problems = [];
  const parsed = rows.flatMap((row, index) => {
    const result = importRowSchema.safeParse(row);
    if (result.success) return [{ ...result.data, row: index + 1 }];
    problems.push(...result.error.issues.map(issue => ({ row: index + 1, message: issue.message })));
    return [];
  });
  const ids = parsed.map(item => item.id);
  const rfids = parsed.map(item => item.rfid).filter(Boolean);
  const [savedIds, savedRfids, sections] = await Promise.all([
    tx.student.findMany({ where: { id: ignoringCase(ids) }, select: { id: true } }),
    rfids.length ? tx.student.findMany({ where: { rfid: ignoringCase(rfids) }, select: { rfid: true } }) : [],
    parsed.some(item => item.className || item.section)
      ? tx.classSection.findMany({ select: { id: true, name: true, academicClass: { select: { name: true } } } })
      : []
  ]);
  const usedIds = new Set(savedIds.map(item => sameText(item.id)));
  const usedRfids = new Set(savedRfids.map(item => sameText(item.rfid)));
  const seenIds = new Set();
  const seenRfids = new Set();
  const sectionByName = new Map(sections.map(item => [JSON.stringify([sameText(item.academicClass.name), sameText(item.name)]), item.id]));

  for (const item of parsed) {
    const add = message => problems.push({ row: item.row, message });
    const id = sameText(item.id);
    if (usedIds.has(id)) add(`Student ID ${item.id} already exists.`);
    else if (seenIds.has(id)) add(`Student ID ${item.id} appears more than once in this file.`);
    seenIds.add(id);
    if (item.rfid) {
      const card = sameText(item.rfid);
      if (usedRfids.has(card)) add(`RFID ${item.rfid} is already assigned to another student.`);
      else if (seenRfids.has(card)) add(`RFID ${item.rfid} appears more than once in this file.`);
      seenRfids.add(card);
    }
    if (item.className || item.section) {
      if (!item.className || !item.section) add('Enter both a class and a section, or leave both blank.');
      else {
        item.sectionId = sectionByName.get(JSON.stringify([sameText(item.className), sameText(item.section)]));
        if (!item.sectionId) add(`Class ${item.className}, section ${item.section} was not found.`);
      }
    }
  }
  return { parsed, problems: problems.sort((a, b) => a.row - b.row) };
}

export function createStudentRouter(prisma, { auditData }) {
  const router = Router();
  router.use(requireRole('ADMIN'));

  router.post('/', asyncHandler(async (req, res) => {
    const { sectionIds: selected, ...data } = createSchema.parse(req.body);
    await prisma.$transaction(async tx => {
      const existing = await tx.student.findFirst({ where: { id: ignoringCase([data.id]) }, select: { id: true } });
      if (existing) throw new HttpError(409, 'STUDENT_ID_IN_USE', `Student ID ${existing.id} already exists.`);
      await assertRfidAvailable(tx, data.rfid);
      await assertSectionsExist(tx, selected);
      await tx.student.create({ data });
      if (selected.length) await tx.studentEnrollment.createMany({ data: selected.map(sectionId => ({ studentId: data.id, sectionId })) });
      await tx.auditLog.create({ data: auditData(req.user, 'CREATE', `Added student ${data.name}`, data.id) });
    });
    res.status(201).json({ student: { id: data.id } });
  }));

  router.post('/import', asyncHandler(async (req, res) => {
    const { students } = z.object({
      students: z.array(z.unknown())
        .min(1, 'The file has no students.')
        .max(MAX_IMPORT_ROWS, `Import up to ${MAX_IMPORT_ROWS} students at a time.`)
    }).parse(req.body);
    const count = await prisma.$transaction(async tx => {
      const { parsed, problems } = await checkImport(tx, students);
      if (problems.length) throw new HttpError(400, 'IMPORT_INVALID', 'No students were imported. Fix the rows listed and try again.', problems);
      await tx.student.createMany({
        data: parsed.map(({ row, className, section, sectionId, ...student }) => student)
      });
      const enrollments = parsed.filter(item => item.sectionId).map(item => ({ studentId: item.id, sectionId: item.sectionId }));
      if (enrollments.length) await tx.studentEnrollment.createMany({ data: enrollments });
      await tx.auditLog.create({
        data: auditData(req.user, 'IMPORT', `Imported ${parsed.length} student${parsed.length === 1 ? '' : 's'}`, 'Students')
      });
      return parsed.length;
    }, { timeout: 20000 });
    res.status(201).json({ imported: count });
  }));

  router.patch('/:id', asyncHandler(async (req, res) => {
    const id = z.string().min(1).max(191).parse(req.params.id);
    await prisma.$transaction(async tx => {
      const saved = await tx.student.findUnique({ where: { id } });
      if (!saved) throw new HttpError(404, 'NOT_FOUND', 'The student was not found.');
      const { sectionIds: selected, ...data } = updateSchema(saved).parse(req.body);
      if (data.rfid !== saved.rfid) await assertRfidAvailable(tx, data.rfid, id);
      await assertSectionsExist(tx, selected);
      await tx.student.update({ where: { id }, data });
      // Attendance and grades belong to the section, so they stay when a class is removed.
      await tx.studentEnrollment.deleteMany({ where: { studentId: id, sectionId: { notIn: selected } } });
      if (selected.length) {
        await tx.studentEnrollment.createMany({ data: selected.map(sectionId => ({ studentId: id, sectionId })), skipDuplicates: true });
      }
      await tx.auditLog.create({ data: auditData(req.user, 'UPDATE', `Updated student ${data.name}`, id) });
    });
    res.json({ student: { id } });
  }));

  return router;
}
