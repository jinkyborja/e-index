-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'TEACHER');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED');

-- CreateTable
CREATE TABLE "eindex_colleges" (
    "id" VARCHAR(191) NOT NULL,
    "code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "eindex_colleges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_users" (
    "id" VARCHAR(191) NOT NULL,
    "email" VARCHAR(191) NOT NULL,
    "passwordHash" VARCHAR(191) NOT NULL,
    "fullName" VARCHAR(191) NOT NULL,
    "role" "Role" NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'PENDING',
    "department" VARCHAR(191) NOT NULL DEFAULT '',
    "collegeId" VARCHAR(191),
    "organizationUnit" VARCHAR(191),
    "staffId" VARCHAR(191),
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLoginAt" TIMESTAMP(3),
    "photo" TEXT NOT NULL DEFAULT '',
    "notificationPreferences" JSONB NOT NULL,
    "appearance" VARCHAR(191) NOT NULL DEFAULT 'Light',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eindex_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_teacher_registrations" (
    "id" VARCHAR(191) NOT NULL,
    "userId" VARCHAR(191) NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "eindex_teacher_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_students" (
    "id" VARCHAR(191) NOT NULL,
    "name" VARCHAR(191) NOT NULL,
    "program" VARCHAR(191) NOT NULL,
    "yearLevel" VARCHAR(191) NOT NULL,
    "status" VARCHAR(191) NOT NULL DEFAULT 'Active',
    "rfid" VARCHAR(191),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eindex_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_classes" (
    "id" VARCHAR(191) NOT NULL,
    "name" VARCHAR(191) NOT NULL,
    "course" VARCHAR(191) NOT NULL,
    "yearLevel" VARCHAR(191) NOT NULL,
    "schedule" VARCHAR(191) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eindex_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_class_sections" (
    "id" VARCHAR(191) NOT NULL,
    "classId" VARCHAR(191) NOT NULL,
    "name" VARCHAR(191) NOT NULL,

    CONSTRAINT "eindex_class_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_teacher_classes" (
    "teacherId" VARCHAR(191) NOT NULL,
    "classId" VARCHAR(191) NOT NULL,

    CONSTRAINT "eindex_teacher_classes_pkey" PRIMARY KEY ("teacherId","classId")
);

-- CreateTable
CREATE TABLE "eindex_student_enrollments" (
    "studentId" VARCHAR(191) NOT NULL,
    "sectionId" VARCHAR(191) NOT NULL,

    CONSTRAINT "eindex_student_enrollments_pkey" PRIMARY KEY ("studentId","sectionId")
);

-- CreateTable
CREATE TABLE "eindex_attendance" (
    "id" VARCHAR(191) NOT NULL,
    "studentId" VARCHAR(191) NOT NULL,
    "sectionId" VARCHAR(191) NOT NULL,
    "teacherId" VARCHAR(191) NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "time" VARCHAR(191) NOT NULL DEFAULT '—',
    "remarks" VARCHAR(191) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eindex_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_grades" (
    "id" VARCHAR(191) NOT NULL,
    "studentId" VARCHAR(191) NOT NULL,
    "sectionId" VARCHAR(191) NOT NULL,
    "period" VARCHAR(191) NOT NULL,
    "quizzes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "examinations" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "activities" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "assessments" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "eindex_grades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_notifications" (
    "id" VARCHAR(191) NOT NULL,
    "userId" VARCHAR(191) NOT NULL,
    "title" VARCHAR(191) NOT NULL,
    "detail" VARCHAR(191) NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eindex_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_audit_logs" (
    "id" VARCHAR(191) NOT NULL,
    "type" VARCHAR(191) NOT NULL,
    "action" VARCHAR(191) NOT NULL,
    "detail" VARCHAR(191) NOT NULL,
    "target" VARCHAR(191) NOT NULL,
    "actorId" VARCHAR(191),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eindex_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_sessions" (
    "id" VARCHAR(191) NOT NULL,
    "tokenHash" VARCHAR(191) NOT NULL,
    "userId" VARCHAR(191) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eindex_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eindex_password_reset_tokens" (
    "id" VARCHAR(191) NOT NULL,
    "tokenHash" VARCHAR(191) NOT NULL,
    "userId" VARCHAR(191) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eindex_password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "eindex_colleges_code_key" ON "eindex_colleges"("code");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_colleges_name_key" ON "eindex_colleges"("name");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_users_email_key" ON "eindex_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_users_staffId_key" ON "eindex_users"("staffId");

-- CreateIndex
CREATE INDEX "eindex_users_role_status_idx" ON "eindex_users"("role", "status");

-- CreateIndex
CREATE INDEX "eindex_users_collegeId_idx" ON "eindex_users"("collegeId");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_teacher_registrations_userId_key" ON "eindex_teacher_registrations"("userId");

-- CreateIndex
CREATE INDEX "eindex_teacher_registrations_status_submittedAt_idx" ON "eindex_teacher_registrations"("status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_students_rfid_key" ON "eindex_students"("rfid");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_classes_name_key" ON "eindex_classes"("name");

-- CreateIndex
CREATE INDEX "eindex_class_sections_classId_idx" ON "eindex_class_sections"("classId");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_class_sections_classId_name_key" ON "eindex_class_sections"("classId", "name");

-- CreateIndex
CREATE INDEX "eindex_teacher_classes_classId_idx" ON "eindex_teacher_classes"("classId");

-- CreateIndex
CREATE INDEX "eindex_student_enrollments_sectionId_idx" ON "eindex_student_enrollments"("sectionId");

-- CreateIndex
CREATE INDEX "eindex_attendance_sectionId_idx" ON "eindex_attendance"("sectionId");

-- CreateIndex
CREATE INDEX "eindex_attendance_teacherId_date_idx" ON "eindex_attendance"("teacherId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_attendance_studentId_sectionId_date_key" ON "eindex_attendance"("studentId", "sectionId", "date");

-- CreateIndex
CREATE INDEX "eindex_grades_sectionId_idx" ON "eindex_grades"("sectionId");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_grades_studentId_sectionId_period_key" ON "eindex_grades"("studentId", "sectionId", "period");

-- CreateIndex
CREATE INDEX "eindex_notifications_userId_read_createdAt_idx" ON "eindex_notifications"("userId", "read", "createdAt");

-- CreateIndex
CREATE INDEX "eindex_audit_logs_createdAt_idx" ON "eindex_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "eindex_audit_logs_actorId_idx" ON "eindex_audit_logs"("actorId");

-- CreateIndex
CREATE INDEX "eindex_audit_logs_type_createdAt_idx" ON "eindex_audit_logs"("type", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_sessions_tokenHash_key" ON "eindex_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "eindex_sessions_userId_expiresAt_idx" ON "eindex_sessions"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "eindex_sessions_expiresAt_idx" ON "eindex_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "eindex_password_reset_tokens_tokenHash_key" ON "eindex_password_reset_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "eindex_password_reset_tokens_userId_expiresAt_idx" ON "eindex_password_reset_tokens"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "eindex_password_reset_tokens_expiresAt_idx" ON "eindex_password_reset_tokens"("expiresAt");

-- AddForeignKey
ALTER TABLE "eindex_users" ADD CONSTRAINT "eindex_users_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "eindex_colleges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_teacher_registrations" ADD CONSTRAINT "eindex_teacher_registrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "eindex_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_class_sections" ADD CONSTRAINT "eindex_class_sections_classId_fkey" FOREIGN KEY ("classId") REFERENCES "eindex_classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_teacher_classes" ADD CONSTRAINT "eindex_teacher_classes_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "eindex_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_teacher_classes" ADD CONSTRAINT "eindex_teacher_classes_classId_fkey" FOREIGN KEY ("classId") REFERENCES "eindex_classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_student_enrollments" ADD CONSTRAINT "eindex_student_enrollments_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "eindex_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_student_enrollments" ADD CONSTRAINT "eindex_student_enrollments_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_attendance" ADD CONSTRAINT "eindex_attendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "eindex_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_attendance" ADD CONSTRAINT "eindex_attendance_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_attendance" ADD CONSTRAINT "eindex_attendance_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "eindex_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_grades" ADD CONSTRAINT "eindex_grades_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "eindex_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_grades" ADD CONSTRAINT "eindex_grades_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_notifications" ADD CONSTRAINT "eindex_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "eindex_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_audit_logs" ADD CONSTRAINT "eindex_audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "eindex_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_sessions" ADD CONSTRAINT "eindex_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "eindex_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eindex_password_reset_tokens" ADD CONSTRAINT "eindex_password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "eindex_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

