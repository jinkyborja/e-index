import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { MAX_CONFIRMATION_REFERENCE_LENGTH, MAX_EMAIL_LENGTH, MAX_REMARKS_LENGTH } from '../../shared/limits.js';
import { isCalendarDate, manilaDate, manilaTime } from '../../shared/manila-time.js';
import { env } from './env.js';
import {
  EmailDeliveryError,
  sendPasswordResetEmail,
  sendTeacherRegistrationDecisionEmail as deliverTeacherRegistrationDecisionEmail
} from './brevo.js';
import { asyncHandler, HttpError } from './errors.js';
import { requireAuth, requireRole } from './auth.js';
import { assertProfilePhoto } from './photo.js';
import { createStudentRouter } from './students.js';
import {
  assertCollegeAvailable,
  collegeAssignmentFields,
  collegeSelectionFields,
  departmentValue,
  newCollegeSchema,
  resolveCollegeSelection
} from './colleges.js';

const roleName = role => role === 'ADMIN' ? 'admin' : 'teacher';
const displayStatus = status => status.toLowerCase().replace(/^\w/, letter => letter.toUpperCase());
const formatDate = value => value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
const attendanceStatus = status => displayStatus(status);
const attendanceStatusValue = z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']);

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(MAX_EMAIL_LENGTH, `Email must be ${MAX_EMAIL_LENGTH} characters or fewer.`).transform(value => value.toLowerCase()),
  ...collegeSelectionFields,
  photo: z.string().optional()
});

const preferencesSchema = z.object({
  notificationPreferences: z.object({
    updates: z.boolean(),
    attendance: z.boolean(),
    announcements: z.boolean()
  }),
  appearance: z.enum(['Light', 'Dark'])
});

function auditData(user, type, detail, target) {
  return {
    type,
    action: user.fullName,
    detail,
    target,
    actorId: user.id
  };
}

function hashResetToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function loginUrlFor(req) {
  const origin = req.get('origin');
  const sameOrigin = origin === `${req.protocol}://${req.get('host')}`;
  const baseOrigin = origin && (env.allowedOrigins.includes(origin) || sameOrigin)
    ? origin
    : env.FRONTEND_URL || env.allowedOrigins[0];
  return new URL('/login', `${baseOrigin}/`).toString();
}

async function createStaffId(tx) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const staffId = String(randomInt(100000, 1000000));
    const existing = await tx.user.findUnique({ where: { staffId }, select: { id: true } });
    if (!existing) return staffId;
  }
  throw new HttpError(503, 'STAFF_ID_UNAVAILABLE', 'A staff ID could not be assigned. Try again.');
}

async function syncPendingRegistration(tx, userId, status) {
  if (!['APPROVED', 'REJECTED'].includes(status)) return;
  await tx.teacherRegistration.updateMany({
    where: { userId, status: 'PENDING' },
    data: { status, decidedAt: new Date() }
  });
}

// Pending, rejected, or deactivated before ever being approved.
function needsApproval(teacher) {
  if (teacher.status === 'APPROVED') return false;
  return ['PENDING', 'REJECTED'].includes(teacher.status)
    || Boolean(teacher.registration && teacher.registration.status !== 'APPROVED');
}

function rejectReturnToPending(teacher, status) {
  if (status === 'PENDING' && teacher.status !== 'PENDING') {
    throw new HttpError(409, 'INVALID_STATUS_CHANGE', 'This teacher can no longer be set back to Pending. Use Inactive to block access.');
  }
}

// Approves teachers who are not approved yet, exactly as Pending Approvals does.
async function approveTeachers(tx, actor, teachers) {
  const approved = [];
  for (const teacher of teachers) {
    const staffId = teacher.staffId || await createStaffId(tx);
    const claimed = await tx.user.updateMany({
      where: { id: teacher.id, status: teacher.status },
      data: { status: 'APPROVED', staffId }
    });
    if (claimed.count !== 1) throw new HttpError(409, 'ALREADY_DECIDED', 'This registration has already been reviewed.');
    approved.push({ ...teacher, staffId });
  }
  await tx.teacherRegistration.updateMany({
    where: { userId: { in: approved.map(teacher => teacher.id) }, status: { not: 'APPROVED' } },
    data: { status: 'APPROVED', decidedAt: new Date() }
  });
  await tx.notification.createMany({ data: approved.map(teacher => decisionNotification(teacher.id, 'APPROVED')) });
  await tx.auditLog.createMany({ data: approved.map(teacher => decisionAudit(actor, teacher, 'APPROVED')) });
  return approved;
}

function decisionNotification(userId, status) {
  return {
    userId,
    title: `Teacher registration ${status.toLowerCase()}`,
    detail: status === 'APPROVED' ? 'Your teacher account is ready to use.' : 'Your teacher access request was not approved.'
  };
}

function decisionAudit(actor, teacher, status) {
  return auditData(actor, status, `${displayStatus(status)} teacher registration for ${teacher.fullName}`, teacher.email);
}

function serializeTeacher(user) {
  return {
    id: user.staffId || user.id,
    accountId: user.id,
    name: user.fullName,
    department: departmentValue(user),
    ...collegeAssignmentFields(user),
    email: user.email,
    role: 'Teacher',
    status: displayStatus(user.status),
    active: user.status === 'APPROVED',
    registered: formatDate(user.registeredAt),
    last: formatDate(user.lastLoginAt)
  };
}

export function createDataRouter(prisma, {
  sendTeacherRegistrationDecisionEmail = deliverTeacherRegistrationDecisionEmail
} = {}) {
  const router = Router();
  router.use(requireAuth);
  router.use('/students', createStudentRouter(prisma, { auditData }));

  async function emailDecision(req, teacher, status) {
    try {
      await sendTeacherRegistrationDecisionEmail(teacher.email, {
        status,
        fullName: teacher.fullName,
        department: teacher.department,
        staffId: teacher.staffId || '',
        loginUrl: loginUrlFor(req)
      });
      return 'submitted';
    } catch (error) {
      if (error instanceof EmailDeliveryError) {
        console.error('Brevo registration decision email failed:', error.code, error.status || '');
      } else {
        console.error('Brevo registration decision email failed.');
      }
      return 'failed';
    }
  }

  router.get('/', asyncHandler(async (req, res) => {
    const admin = req.user.role === 'ADMIN';
    const teacherFilter = admin ? { role: 'TEACHER' } : { id: req.user.id, role: 'TEACHER' };
    const classFilter = admin ? {} : { teachers: { some: { teacherId: req.user.id } } };
    const enrollmentFilter = admin ? {} : {
      section: { academicClass: { teachers: { some: { teacherId: req.user.id } } } }
    };
    const studentFilter = admin ? {} : { enrollments: { some: enrollmentFilter } };
    const attendanceFilter = admin ? {} : { teacherId: req.user.id };
    const gradeFilter = admin ? {} : {
      section: { academicClass: { teachers: { some: { teacherId: req.user.id } } } }
    };
    const auditFilter = admin ? {} : { actorId: req.user.id };

    const [users, classes, students, attendance, grades, registrations, audit, notifications, colleges] = await Promise.all([
      prisma.user.findMany({
        where: teacherFilter,
        select: {
          id: true, staffId: true, fullName: true, email: true, department: true,
          collegeId: true, organizationUnit: true, status: true, registeredAt: true, lastLoginAt: true,
          college: { select: { id: true, code: true, name: true, isActive: true } }
        },
        orderBy: { registeredAt: 'desc' },
        take: 5000
      }),
      prisma.academicClass.findMany({
        where: classFilter,
        include: { sections: { orderBy: { name: 'asc' } } },
        orderBy: { name: 'asc' },
        take: 1000
      }),
      prisma.student.findMany({
        where: studentFilter,
        include: {
          enrollments: {
            where: enrollmentFilter,
            include: { section: { include: { academicClass: true } } },
            orderBy: [{ section: { academicClass: { name: 'asc' } } }, { section: { name: 'asc' } }]
          }
        },
        orderBy: { name: 'asc' },
        take: 10000
      }),
      prisma.attendance.findMany({
        where: attendanceFilter,
        include: { student: true, section: { include: { academicClass: true } } },
        orderBy: [{ date: 'desc' }, { time: 'desc' }],
        take: 10000
      }),
      prisma.grade.findMany({
        where: gradeFilter,
        include: { section: { include: { academicClass: true } } },
        take: 10000
      }),
      admin ? prisma.teacherRegistration.findMany({
        include: {
          user: {
            select: {
              id: true, fullName: true, email: true, department: true, collegeId: true,
              college: { select: { id: true, code: true, name: true, isActive: true } }
            }
          }
        },
        orderBy: { submittedAt: 'desc' },
        take: 5000
      }) : Promise.resolve([]),
      prisma.auditLog.findMany({
        where: auditFilter,
        include: { actor: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500
      }),
      prisma.notification.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 100
      }),
      admin
        ? prisma.college.findMany({ orderBy: { name: 'asc' } })
        : Promise.resolve([])
    ]);

    const teacherName = req.user.fullName.split(/\s+/);
    const settingsKey = admin ? 'admin' : `teacher:${req.user.email}`;
    const data = {
      teachers: users.map(serializeTeacher),
      classes: classes.map(item => ({
        id: item.id,
        name: item.name,
        sections: item.sections.length,
        course: item.course,
        year: item.yearLevel,
        schedule: item.schedule,
        sectionNames: item.sections.map(section => section.name),
        sectionOptions: item.sections.map(section => ({ id: section.id, name: section.name }))
      })),
      students: students.map(item => {
        const enrollments = item.enrollments.map(({ section }) => ({
          sectionId: section.id,
          section: section.name,
          className: section.academicClass.name
        }));
        return {
          id: item.id,
          name: item.name,
          program: item.program,
          year: item.yearLevel,
          status: item.status,
          rfid: item.rfid || '',
          sectionId: enrollments[0]?.sectionId || '',
          section: [...new Set(enrollments.map(enrollment => enrollment.section))].join(', '),
          className: [...new Set(enrollments.map(enrollment => enrollment.className))].join(', '),
          enrollments
        };
      }),
      attendance: attendance.map(item => ({
        id: item.studentId,
        attendanceId: item.id,
        studentId: item.studentId,
        sectionId: item.sectionId,
        name: item.student.name,
        className: item.section.academicClass.name,
        section: item.section.name,
        date: new Date(item.date).toISOString().slice(0, 10),
        status: attendanceStatus(item.status),
        time: item.time,
        remarks: item.remarks,
        rfid: item.student.rfid || ''
      })),
      grades: grades.map(item => ({
        studentId: item.studentId,
        className: item.section.academicClass.name,
        section: item.section.name,
        period: item.period,
        quizzes: item.quizzes,
        examinations: item.examinations,
        activities: item.activities,
        assessments: item.assessments
      })),
      registrations: registrations.map(item => ({
        id: item.id,
        accountId: item.userId,
        name: item.user.fullName,
        email: item.user.email,
        department: departmentValue(item.user),
        ...collegeAssignmentFields(item.user),
        submitted: formatDate(item.submittedAt),
        status: displayStatus(item.status)
      })),
      audit: audit.map(item => ({
        id: item.id,
        type: item.type,
        action: item.action,
        detail: item.detail,
        target: item.target,
        actor: item.actor?.fullName || 'System',
        time: item.createdAt.toISOString()
      })),
      notifications: notifications.map(item => ({
        id: item.id,
        title: item.title,
        detail: item.detail,
        read: item.read,
        role: roleName(req.user.role),
        time: item.createdAt.toISOString()
      })),
      colleges: colleges.map(college => ({
        id: college.id,
        code: college.code,
        name: college.name,
        isActive: college.isActive
      })),
      settings: {
        [settingsKey]: {
          firstName: teacherName[0] || '',
          lastName: teacherName.slice(1).join(' '),
          email: req.user.email,
          department: departmentValue(req.user),
          ...collegeAssignmentFields(req.user),
          photo: req.user.photo || '',
          notifications: req.user.notificationPreferences || { updates: true, attendance: true, announcements: true },
          appearance: req.user.appearance || 'Light'
        }
      }
    };

    res.json(data);
  }));

  router.patch('/profile', asyncHandler(async (req, res) => {
    const input = profileSchema.parse(req.body);
    // The form resends the saved photo, so only a changed photo is checked.
    if (input.photo !== undefined && input.photo !== req.user.photo) assertProfilePhoto(input.photo);
    const data = {
      fullName: input.fullName,
      email: input.email,
      ...(input.photo !== undefined ? { photo: input.photo } : {})
    };
    if (req.user.role === 'TEACHER'
      && (input.collegeId !== undefined || input.department !== undefined)) {
      const college = await resolveCollegeSelection(prisma, input, {
        existingCollegeId: req.user.collegeId,
        existingDepartment: req.user.department
      });
      data.collegeId = college.id;
      if (college.id !== req.user.collegeId || !req.user.department) data.department = college.name;
    } else if (req.user.role === 'ADMIN' && input.department !== undefined) {
      data.department = input.department;
      data.organizationUnit = input.department;
    }
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data,
      include: { college: true }
    });
    await prisma.auditLog.create({
      data: auditData(updated, 'UPDATE', 'Updated account profile', updated.email)
    });
    res.json({
      user: {
        id: updated.id,
        fullName: updated.fullName,
        name: updated.fullName,
        email: updated.email,
        department: departmentValue(updated),
        ...collegeAssignmentFields(updated),
        photo: updated.photo
      }
    });
  }));

  router.post('/colleges', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const input = newCollegeSchema.parse(req.body);
    const college = await prisma.$transaction(async tx => {
      await assertCollegeAvailable(tx, input);
      const created = await tx.college.create({ data: { ...input, isActive: false } });
      await tx.auditLog.create({
        data: auditData(req.user, 'COLLEGE_CREATED', `Added ${created.code} as inactive`, created.name)
      });
      return created;
    });

    res.status(201).json({ college });
  }));

  router.post('/colleges/:id/activate', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const input = z.object({
      officialNameConfirmed: z.literal(true),
      guiuanCampusAssignmentConfirmed: z.literal(true),
      confirmationReference: z.string().trim().min(1)
        .max(MAX_CONFIRMATION_REFERENCE_LENGTH, `Confirmation reference must be ${MAX_CONFIRMATION_REFERENCE_LENGTH} characters or fewer.`)
    }).parse(req.body);

    const college = await prisma.$transaction(async tx => {
      const existing = await tx.college.findUnique({ where: { id } });
      if (!existing) throw new HttpError(404, 'NOT_FOUND', 'The college was not found.');
      if (existing.isActive) throw new HttpError(409, 'ALREADY_ACTIVE', 'This college is already active.');
      const activated = await tx.college.update({ where: { id }, data: { isActive: true } });
      await tx.auditLog.create({
        data: auditData(
          req.user,
          'COLLEGE_ACTIVATED',
          `Activated ${existing.code} after confirmation: ${input.confirmationReference}`,
          existing.name
        )
      });
      return activated;
    });

    res.json({ college });
  }));

  router.post('/colleges/:id/deactivate', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const college = await prisma.$transaction(async tx => {
      const existing = await tx.college.findUnique({ where: { id } });
      if (!existing) throw new HttpError(404, 'NOT_FOUND', 'The college was not found.');
      const deactivated = await tx.college.update({ where: { id }, data: { isActive: false } });
      await tx.auditLog.create({
        data: auditData(req.user, 'COLLEGE_DEACTIVATED', `Deactivated ${existing.code}`, existing.name)
      });
      return deactivated;
    });

    res.json({ college });
  }));

  router.patch('/preferences', asyncHandler(async (req, res) => {
    const input = preferencesSchema.parse(req.body);
    await prisma.user.update({
      where: { id: req.user.id },
      data: { notificationPreferences: input.notificationPreferences, appearance: input.appearance }
    });
    res.status(204).end();
  }));

  router.patch('/notifications/read-all', asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.user.id, read: false },
      data: { read: true }
    });
    res.status(204).end();
  }));

  router.patch('/notifications/:id/read', asyncHandler(async (req, res) => {
    const result = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user.id },
      data: { read: true }
    });
    if (!result.count) throw new HttpError(404, 'NOT_FOUND', 'The notification was not found.');
    res.status(204).end();
  }));

  router.post('/teachers', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const input = z.object({
      fullName: z.string().trim().min(1).max(120),
      email: z.string().trim().email().max(MAX_EMAIL_LENGTH, `Email must be ${MAX_EMAIL_LENGTH} characters or fewer.`).transform(value => value.toLowerCase()),
      ...collegeSelectionFields,
      staffId: z.string().trim().regex(/^\d{1,32}$/),
      status: z.enum(['APPROVED', 'PENDING'])
    }).refine(value => Boolean(value.collegeId || value.department), {
      path: ['collegeId'],
      message: 'Select a college / department.'
    }).parse(req.body);
    const temporaryPassword = randomBytes(32).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const resetToken = randomBytes(32).toString('base64url');
    const tokenHash = hashResetToken(resetToken);
    const requestOrigin = req.get('origin');
    const sameOrigin = requestOrigin === `${req.protocol}://${req.get('host')}`;
    const baseOrigin = requestOrigin && (env.allowedOrigins.includes(requestOrigin) || sameOrigin)
      ? requestOrigin
      : env.FRONTEND_URL || env.allowedOrigins[0];
    const resetUrl = new URL('/reset-password', `${baseOrigin}/`);
    resetUrl.searchParams.set('token', resetToken);

    const created = await prisma.$transaction(async tx => {
      const college = await resolveCollegeSelection(tx, input);
      const user = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          fullName: input.fullName,
          department: college.name,
          collegeId: college.id,
          staffId: input.staffId,
          role: 'TEACHER',
          status: input.status,
          photo: '',
          notificationPreferences: { updates: true, attendance: true, announcements: true }
        },
        include: { college: true }
      });
      if (input.status === 'APPROVED') {
        await tx.passwordResetToken.create({
          data: { tokenHash, userId: user.id, expiresAt: new Date(Date.now() + 30 * 60 * 1000) }
        });
      } else {
        await tx.teacherRegistration.create({ data: { userId: user.id } });
      }
      return user;
    });

    if (created.status === 'APPROVED') {
      try {
        await sendPasswordResetEmail(created.email, resetUrl.toString());
      } catch (error) {
        await prisma.user.delete({ where: { id: created.id } });
        if (error instanceof EmailDeliveryError) {
          console.error('Brevo teacher setup email failed:', error.code, error.status || '');
        }
        throw new HttpError(502, 'EMAIL_DELIVERY_FAILED', 'The teacher account could not be created because the password setup email could not be sent.');
      }
    }

    await prisma.auditLog.create({
      data: auditData(req.user, 'CREATE', `Added teacher account for ${created.fullName}`, created.email)
    });
    res.status(201).json({ teacher: serializeTeacher(created) });
  }));

  router.patch('/teachers/:identifier', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const input = z.object({
      fullName: z.string().trim().min(1).max(120),
      email: z.string().trim().email().max(MAX_EMAIL_LENGTH, `Email must be ${MAX_EMAIL_LENGTH} characters or fewer.`).transform(value => value.toLowerCase()),
      ...collegeSelectionFields,
      staffId: z.string().trim().regex(/^\d{1,32}$/, 'Staff ID must use numbers only.').optional(),
      status: z.enum(['APPROVED', 'PENDING', 'REJECTED', 'INACTIVE'])
    }).parse(req.body);
    const teacher = await prisma.user.findFirst({
      where: { role: 'TEACHER', OR: [{ id: req.params.identifier }, { staffId: req.params.identifier }] },
      include: { registration: true }
    });
    if (!teacher) throw new HttpError(404, 'NOT_FOUND', 'The teacher account was not found.');
    rejectReturnToPending(teacher, input.status);
    const approving = input.status === 'APPROVED' && needsApproval(teacher);
    const updated = await prisma.$transaction(async tx => {
      const college = input.collegeId !== undefined || input.department !== undefined
        ? await resolveCollegeSelection(tx, input, {
          existingCollegeId: teacher.collegeId,
          existingDepartment: teacher.department
        })
        : null;
      if (approving) {
        await approveTeachers(tx, req.user, [{ ...teacher, fullName: input.fullName, email: input.email, staffId: input.staffId || teacher.staffId }]);
      }
      const account = await tx.user.update({
        where: { id: teacher.id },
        data: {
          fullName: input.fullName,
          email: input.email,
          ...(college ? {
            collegeId: college.id,
            ...(college.id !== teacher.collegeId || !teacher.department ? { department: college.name } : {})
          } : {}),
          ...(input.staffId ? { staffId: input.staffId } : {}),
          status: input.status
        },
        include: { college: true }
      });
      await syncPendingRegistration(tx, account.id, input.status);
      await tx.auditLog.create({
        data: auditData(req.user, 'UPDATE', `Updated teacher account for ${account.fullName}`, account.email)
      });
      return account;
    });
    res.json({
      teacher: serializeTeacher(updated),
      ...(approving ? { emailNotification: await emailDecision(req, updated, 'APPROVED') } : {})
    });
  }));

  router.patch('/teachers/:identifier/status', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const { status } = z.object({ status: z.enum(['APPROVED', 'PENDING', 'REJECTED', 'INACTIVE']) }).parse(req.body);
    const teacher = await prisma.user.findFirst({
      where: { role: 'TEACHER', OR: [{ id: req.params.identifier }, { staffId: req.params.identifier }] },
      include: { registration: true }
    });
    if (!teacher) throw new HttpError(404, 'NOT_FOUND', 'The teacher account was not found.');
    rejectReturnToPending(teacher, status);
    if (status === 'APPROVED' && needsApproval(teacher)) {
      const [approved] = await prisma.$transaction(tx => approveTeachers(tx, req.user, [teacher]));
      res.json({ emailNotification: await emailDecision(req, approved, 'APPROVED') });
      return;
    }
    await prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: teacher.id }, data: { status } });
      await syncPendingRegistration(tx, teacher.id, status);
      await tx.auditLog.create({
        data: auditData(req.user, 'UPDATE', `Changed ${teacher.fullName}'s account status to ${displayStatus(status)}`, teacher.email)
      });
    });
    res.status(204).end();
  }));

  router.patch('/teacher-bulk-status', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const input = z.object({
      identifiers: z.array(z.string().min(1).max(191)).min(1).max(500),
      status: z.enum(['APPROVED', 'INACTIVE'])
    }).parse(req.body);
    const where = {
        role: 'TEACHER',
        OR: [{ id: { in: input.identifiers } }, { staffId: { in: input.identifiers } }]
      };
    const { updated, approved } = await prisma.$transaction(async tx => {
      const users = await tx.user.findMany({
        where,
        select: {
          id: true, staffId: true, fullName: true, email: true, department: true, status: true,
          registration: { select: { status: true } }
        }
      });
      const toApprove = input.status === 'APPROVED' ? users.filter(needsApproval) : [];
      const others = users.filter(user => !toApprove.includes(user));
      const approvedTeachers = toApprove.length ? await approveTeachers(tx, req.user, toApprove) : [];
      if (others.length) {
        await tx.user.updateMany({ where: { id: { in: others.map(user => user.id) } }, data: { status: input.status } });
        await tx.auditLog.createMany({
          data: others.map(user => auditData(req.user, 'UPDATE', `Changed ${user.fullName}'s account status to ${displayStatus(input.status)}`, user.email))
        });
      }
      return { updated: users.length, approved: approvedTeachers };
    }, { timeout: 60_000 });

    let emailsFailed = 0;
    for (let start = 0; start < approved.length; start += 5) {
      const results = await Promise.all(approved.slice(start, start + 5).map(teacher => emailDecision(req, teacher, 'APPROVED')));
      emailsFailed += results.filter(result => result === 'failed').length;
    }
    res.json({ updated, approved: approved.length, emailsFailed });
  }));

  router.patch('/registrations/:id', requireRole('ADMIN'), asyncHandler(async (req, res) => {
    const { status } = z.object({ status: z.enum(['APPROVED', 'REJECTED']) }).parse(req.body);
    const result = await prisma.$transaction(async tx => {
      const registration = await tx.teacherRegistration.findUnique({
        where: { id: req.params.id },
        include: { user: true }
      });
      if (!registration) throw new HttpError(404, 'NOT_FOUND', 'The registration was not found.');
      if (registration.status !== 'PENDING') {
        throw new HttpError(409, 'ALREADY_DECIDED', 'This registration has already been reviewed.');
      }
      const staffId = status === 'APPROVED' && !registration.user.staffId
        ? await createStaffId(tx)
        : registration.user.staffId;
      const decision = await tx.teacherRegistration.updateMany({
        where: { id: registration.id, status: 'PENDING' },
        data: { status, decidedAt: new Date() }
      });
      if (decision.count !== 1) throw new HttpError(409, 'ALREADY_DECIDED', 'This registration has already been reviewed.');
      const user = await tx.user.update({
        where: { id: registration.userId },
        data: { status, ...(staffId ? { staffId } : {}) }
      });
      await tx.notification.create({ data: decisionNotification(registration.userId, status) });
      await tx.auditLog.create({ data: decisionAudit(req.user, registration.user, status) });
      return user;
    });

    res.json({ emailNotification: await emailDecision(req, result, status) });
  }));

  router.patch('/attendance/:id', requireRole('TEACHER'), asyncHandler(async (req, res) => {
    const input = z.object({
      status: attendanceStatusValue.optional(),
      remarks: z.string().max(MAX_REMARKS_LENGTH, `Remarks must be ${MAX_REMARKS_LENGTH} characters or fewer.`).optional()
    }).refine(value => value.status !== undefined || value.remarks !== undefined).parse(req.body);
    const attendance = await prisma.attendance.findFirst({
      where: { id: req.params.id, teacherId: req.user.id },
      include: { student: true }
    });
    if (!attendance) throw new HttpError(404, 'NOT_FOUND', 'The attendance record was not found.');
    await prisma.attendance.update({
      where: { id: attendance.id },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
        ...(input.status ? { time: input.status === 'ABSENT' ? '—' : attendance.time === '—' ? manilaTime() : attendance.time } : {})
      }
    });
    await prisma.auditLog.create({
      data: auditData(req.user, 'ATTENDANCE', `Updated attendance for ${attendance.student.name}`, attendance.studentId)
    });
    res.status(204).end();
  }));

  router.post('/attendance/scan', requireRole('TEACHER'), asyncHandler(async (req, res) => {
    const input = z.object({
      studentId: z.string().min(1).max(191),
      sectionId: z.string().min(1).max(191),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid date.')
        .refine(isCalendarDate, 'Choose a valid date.')
        .refine(value => value <= manilaDate(), 'Attendance cannot be recorded for a future date.'),
      time: z.string().max(32)
    }).parse(req.body);
    const date = new Date(`${input.date}T00:00:00.000Z`);
    const section = await prisma.classSection.findFirst({
      where: {
        id: input.sectionId,
        academicClass: { teachers: { some: { teacherId: req.user.id } } },
        enrollments: { some: { studentId: input.studentId } }
      },
      select: { id: true }
    });
    if (!section) throw new HttpError(404, 'NOT_FOUND', 'The student was not found in an assigned class.');

    const record = await prisma.attendance.upsert({
      where: { studentId_sectionId_date: { studentId: input.studentId, sectionId: section.id, date } },
      create: {
        studentId: input.studentId,
        sectionId: section.id,
        teacherId: req.user.id,
        date,
        status: 'PRESENT',
        time: input.time,
        remarks: ''
      },
      update: { status: 'PRESENT', time: input.time, teacherId: req.user.id }
    });
    await prisma.auditLog.create({
      data: auditData(req.user, 'ATTENDANCE', 'RFID scan recorded attendance', input.studentId)
    });
    res.status(200).json({ attendanceId: record.id });
  }));

  return router;
}
