import { z } from 'zod';
import { MAX_COLLEGE_CODE_LENGTH, MAX_COLLEGE_NAME_LENGTH } from '../../shared/limits.js';
import { HttpError } from './errors.js';

export const collegeSelectionFields = {
  collegeId: z.string().uuid('Select an active college.').optional(),
  department: z.string().min(1, 'Select an active college.').max(120).optional()
};

const collegeText = (label, limit, normalize) => z.string(`${label} is required.`)
  .transform(value => normalize(value.trim().replace(/\s+/g, ' ')))
  .pipe(z.string().min(1, `${label} is required.`).max(limit, `${label} must be ${limit} characters or fewer.`));

export const newCollegeSchema = z.object({
  code: collegeText('College code', MAX_COLLEGE_CODE_LENGTH, value => value.toUpperCase()),
  name: collegeText('College name', MAX_COLLEGE_NAME_LENGTH, value => value)
});

// Compared here because a case-insensitive database match treats _ and % as wildcards.
export async function assertCollegeAvailable(tx, { code, name }) {
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const colleges = await tx.college.findMany();
  const byCode = colleges.find(college => same(college.code, code));
  if (byCode) throw new HttpError(409, 'COLLEGE_CODE_IN_USE', `The college code ${byCode.code} is already used by ${byCode.name}.`);
  const byName = colleges.find(college => same(college.name, name));
  if (byName) throw new HttpError(409, 'COLLEGE_NAME_IN_USE', `A college named ${byName.name} already exists.`);
}

function invalidCollege() {
  return new HttpError(400, 'INVALID_COLLEGE', 'Select an active college from the list.');
}

export async function resolveCollegeSelection(prisma, input, {
  existingCollegeId = null,
  existingDepartment = null
} = {}) {
  if (!input.collegeId && !input.department) throw invalidCollege();

  if (!input.collegeId && existingCollegeId && input.department === existingDepartment) {
    const existing = await prisma.college.findUnique({ where: { id: existingCollegeId } });
    if (existing) return existing;
  }

  const byId = input.collegeId
    ? await prisma.college.findUnique({ where: { id: input.collegeId } })
    : null;
  if (input.collegeId && !byId) throw invalidCollege();

  let byDepartment = null;
  if (input.department) {
    byDepartment = await prisma.college.findUnique({ where: { name: input.department } });
    if (byDepartment?.name !== input.department) byDepartment = null;
    if (!byDepartment) {
      const unchangedLegacyValue = byId
        && byId.id === existingCollegeId
        && input.department === existingDepartment;
      if (!unchangedLegacyValue) throw invalidCollege();
    }
  }

  if (byId && byDepartment && byId.id !== byDepartment.id) throw invalidCollege();
  const college = byId || byDepartment;
  if (!college) throw invalidCollege();
  if (!college.isActive && college.id !== existingCollegeId) throw invalidCollege();

  return college;
}

export function departmentValue(user) {
  if (user.department) return user.department;
  if (user.role === 'ADMIN') return user.organizationUnit || '';
  return user.college?.name || '';
}

export function collegeAssignmentFields(user) {
  return {
    collegeId: user.collegeId || null,
    collegeName: user.college?.name || null,
    collegeCode: user.college?.code || null,
    collegeIsActive: user.college ? user.college.isActive : null
  };
}
