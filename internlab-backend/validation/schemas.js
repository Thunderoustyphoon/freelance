const { z } = require('zod');

// ── FIX: Zod schemas now perfectly mirror Mongoose schemas ────────────────────

// Shared
const objectIdRegex = /^[a-f\d]{24}$/i;
const objectId = z.string().regex(objectIdRegex, 'Invalid ObjectId');

// Auth
const registerSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email().toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['admin', 'mentor', 'intern']).default('intern'),
});

const loginSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

// Program — FIX: duration was missing 'required', status enum now matches
const programSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  mentor: objectId,
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
  duration: z.number().int().min(1),
  tags: z.array(z.string()).optional(),
});

// Task — FIX: 'type' enum added (was missing in original Zod schema)
const taskSchema = z.object({
  program: objectId,
  title: z.string().min(1),
  description: z.string().min(1),
  order: z.number().int().min(0),
  dueOffsetDays: z.number().int().min(0).default(7),
  type: z.enum(['reading', 'assignment', 'quiz', 'project']),
  points: z.number().min(0).default(10),
});

// UserProgress — FIX: status enum now matches Mongoose ('in_progress' was missing)
const progressUpdateSchema = z.object({
  taskId: objectId,
  programId: objectId,
  status: z.enum(['pending', 'in_progress', 'completed', 'skipped']),
  score: z.number().min(0).optional(),
  feedback: z.string().max(1000).optional(),
});

module.exports = { registerSchema, loginSchema, programSchema, taskSchema, progressUpdateSchema };
