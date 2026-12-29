export function enrollmentsOf(student) {
  if (!student) return [];
  if (student.enrollments) return student.enrollments;
  return student.className ? [{ sectionId: student.sectionId, section: student.section, className: student.className }] : [];
}

export function isEnrolled(student, className, section = 'All Sections') {
  return enrollmentsOf(student).some(item => item.className === className
    && (section === 'All Sections' || item.section === section));
}
