-- E-Index schema for PostgreSQL / Supabase.
-- Translated from the MySQL schema in server/prisma/schema.prisma and the four
-- migrations in server/prisma/migrations.
--
-- Run once, in an empty project, in the Supabase SQL Editor.
-- Creates tables only and inserts no rows. If any statement fails, nothing is kept.
-- Mixed-case column names are quoted because PostgreSQL lowercases unquoted names.

BEGIN;

-- ---------------------------------------------------------------------------
-- Enum types (MySQL declares these inline on each column)
-- ---------------------------------------------------------------------------

CREATE TYPE "Role" AS ENUM ('ADMIN', 'TEACHER');
CREATE TYPE "AccountStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'INACTIVE');
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED');

-- ---------------------------------------------------------------------------
-- Colleges and users
-- ---------------------------------------------------------------------------

CREATE TABLE "eindex_colleges" (
  "id" VARCHAR(191) NOT NULL,
  "code" VARCHAR(8) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT "eindex_colleges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "eindex_colleges_code_key" ON "eindex_colleges" ("code");
CREATE UNIQUE INDEX "eindex_colleges_name_key" ON "eindex_colleges" ("name");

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
  CONSTRAINT "eindex_users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_users_collegeId_fkey"
    FOREIGN KEY ("collegeId") REFERENCES "eindex_colleges" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_users_email_key" ON "eindex_users" ("email");
CREATE UNIQUE INDEX "eindex_users_staffId_key" ON "eindex_users" ("staffId");
CREATE INDEX "eindex_users_role_status_idx" ON "eindex_users" ("role", "status");
CREATE INDEX "eindex_users_collegeId_idx" ON "eindex_users" ("collegeId");

CREATE TABLE "eindex_teacher_registrations" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "eindex_teacher_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_teacher_registrations_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "eindex_users" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_teacher_registrations_userId_key" ON "eindex_teacher_registrations" ("userId");
CREATE INDEX "eindex_teacher_registrations_status_submittedAt_idx" ON "eindex_teacher_registrations" ("status", "submittedAt");

-- ---------------------------------------------------------------------------
-- Students, classes and sections
-- ---------------------------------------------------------------------------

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

CREATE UNIQUE INDEX "eindex_students_rfid_key" ON "eindex_students" ("rfid");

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

CREATE UNIQUE INDEX "eindex_classes_name_key" ON "eindex_classes" ("name");

CREATE TABLE "eindex_class_sections" (
  "id" VARCHAR(191) NOT NULL,
  "classId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  CONSTRAINT "eindex_class_sections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_class_sections_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "eindex_classes" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_class_sections_classId_name_key" ON "eindex_class_sections" ("classId", "name");
CREATE INDEX "eindex_class_sections_classId_idx" ON "eindex_class_sections" ("classId");

CREATE TABLE "eindex_teacher_classes" (
  "teacherId" VARCHAR(191) NOT NULL,
  "classId" VARCHAR(191) NOT NULL,
  CONSTRAINT "eindex_teacher_classes_pkey" PRIMARY KEY ("teacherId", "classId"),
  CONSTRAINT "eindex_teacher_classes_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "eindex_users" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "eindex_teacher_classes_classId_fkey"
    FOREIGN KEY ("classId") REFERENCES "eindex_classes" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "eindex_teacher_classes_classId_idx" ON "eindex_teacher_classes" ("classId");

CREATE TABLE "eindex_student_enrollments" (
  "studentId" VARCHAR(191) NOT NULL,
  "sectionId" VARCHAR(191) NOT NULL,
  CONSTRAINT "eindex_student_enrollments_pkey" PRIMARY KEY ("studentId", "sectionId"),
  CONSTRAINT "eindex_student_enrollments_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "eindex_students" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "eindex_student_enrollments_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "eindex_student_enrollments_sectionId_idx" ON "eindex_student_enrollments" ("sectionId");

-- ---------------------------------------------------------------------------
-- Attendance and grades
-- ---------------------------------------------------------------------------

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
  CONSTRAINT "eindex_attendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_attendance_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "eindex_students" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "eindex_attendance_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "eindex_attendance_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "eindex_users" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_attendance_studentId_sectionId_date_key" ON "eindex_attendance" ("studentId", "sectionId", "date");
CREATE INDEX "eindex_attendance_sectionId_idx" ON "eindex_attendance" ("sectionId");
CREATE INDEX "eindex_attendance_teacherId_date_idx" ON "eindex_attendance" ("teacherId", "date");

CREATE TABLE "eindex_grades" (
  "id" VARCHAR(191) NOT NULL,
  "studentId" VARCHAR(191) NOT NULL,
  "sectionId" VARCHAR(191) NOT NULL,
  "period" VARCHAR(191) NOT NULL,
  "quizzes" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "examinations" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "activities" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "assessments" DOUBLE PRECISION NOT NULL DEFAULT 0,
  CONSTRAINT "eindex_grades_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_grades_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "eindex_students" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "eindex_grades_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "eindex_class_sections" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_grades_studentId_sectionId_period_key" ON "eindex_grades" ("studentId", "sectionId", "period");
CREATE INDEX "eindex_grades_sectionId_idx" ON "eindex_grades" ("sectionId");

-- ---------------------------------------------------------------------------
-- Notifications and audit log
-- ---------------------------------------------------------------------------

CREATE TABLE "eindex_notifications" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "title" VARCHAR(191) NOT NULL,
  "detail" VARCHAR(191) NOT NULL,
  "read" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "eindex_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_notifications_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "eindex_users" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "eindex_notifications_userId_read_createdAt_idx" ON "eindex_notifications" ("userId", "read", "createdAt");

CREATE TABLE "eindex_audit_logs" (
  "id" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "action" VARCHAR(191) NOT NULL,
  "detail" VARCHAR(191) NOT NULL,
  "target" VARCHAR(191) NOT NULL,
  "actorId" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "eindex_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_audit_logs_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "eindex_users" ("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "eindex_audit_logs_createdAt_idx" ON "eindex_audit_logs" ("createdAt");
CREATE INDEX "eindex_audit_logs_actorId_idx" ON "eindex_audit_logs" ("actorId");
CREATE INDEX "eindex_audit_logs_type_createdAt_idx" ON "eindex_audit_logs" ("type", "createdAt");

-- ---------------------------------------------------------------------------
-- Sign-in sessions and password reset tokens
-- ---------------------------------------------------------------------------

CREATE TABLE "eindex_sessions" (
  "id" VARCHAR(191) NOT NULL,
  "tokenHash" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "eindex_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_sessions_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "eindex_users" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_sessions_tokenHash_key" ON "eindex_sessions" ("tokenHash");
CREATE INDEX "eindex_sessions_userId_expiresAt_idx" ON "eindex_sessions" ("userId", "expiresAt");
CREATE INDEX "eindex_sessions_expiresAt_idx" ON "eindex_sessions" ("expiresAt");

CREATE TABLE "eindex_password_reset_tokens" (
  "id" VARCHAR(191) NOT NULL,
  "tokenHash" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "eindex_password_reset_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "eindex_password_reset_tokens_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "eindex_users" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "eindex_password_reset_tokens_tokenHash_key" ON "eindex_password_reset_tokens" ("tokenHash");
CREATE INDEX "eindex_password_reset_tokens_userId_expiresAt_idx" ON "eindex_password_reset_tokens" ("userId", "expiresAt");
CREATE INDEX "eindex_password_reset_tokens_expiresAt_idx" ON "eindex_password_reset_tokens" ("expiresAt");

-- ---------------------------------------------------------------------------
-- OPTIONAL, not in the MySQL schema: Row Level Security.
-- Without it, anyone holding the project's public API key may be able to read
-- these tables, including password hashes. To block that, remove the leading
-- "-- " from the 14 lines below before running this file.
-- ---------------------------------------------------------------------------
-- ALTER TABLE "eindex_colleges" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_users" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_teacher_registrations" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_students" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_classes" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_class_sections" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_teacher_classes" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_student_enrollments" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_attendance" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_grades" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_notifications" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_audit_logs" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_sessions" ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE "eindex_password_reset_tokens" ENABLE ROW LEVEL SECURITY;

COMMIT;
