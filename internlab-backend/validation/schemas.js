const { z } = require('zod');

const objectIdRegex = /^[a-f\d]{24}$/i;
const objectId = z.string().regex(objectIdRegex, 'Invalid ObjectId');

const registerSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email().toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const loginSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(1, 'Password is required'),
  mfaToken: z.string().min(6).max(10).optional(),
});

const verifyEmailSchema = z.object({ token: z.string().min(20) });
const resendVerificationSchema = z.object({ email: z.string().email().toLowerCase() });
const forgotPasswordSchema = z.object({ email: z.string().email().toLowerCase() });
const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password: z.string().min(8),
});

const mfaVerifySchema = z.object({
  email: z.string().email().optional(), // Now it's allowed but not forced
  code: z.string().min(6).max(10)
});

const provisionUserSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email().toLowerCase(),
  role: z.enum(['admin', 'mentor', 'intern']),
  password: z.string().min(8).optional(),
});

const programSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  mentor: objectId.optional(),
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
  duration: z.number().int().min(1),
  tags: z.array(z.string()).optional(),
});

const programUpdateSchema = programSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'At least one field is required',
});

const taskSchema = z.object({
  program: objectId,
  title: z.string().min(1),
  description: z.string().min(1),
  order: z.number().int().min(0),
  dueOffsetDays: z.number().int().min(0).default(7),
  type: z.enum(['reading', 'assignment', 'quiz', 'project']),
  points: z.number().min(0).default(10),
});

const progressUpdateSchema = z.object({
  taskId: objectId,
  programId: objectId,
  status: z.enum(['pending', 'in_progress', 'completed', 'skipped']),
  score: z.number().min(0).optional(),
  feedback: z.string().max(1000).optional(),
});

const objectIdParamSchema = z.object({ id: objectId });
const programIdParamSchema = z.object({ programId: objectId });
const programUserParamSchema = z.object({ id: objectId, userId: objectId });
const enrollSchema = z.object({ userId: objectId, status: z.enum(['invited', 'active']).default('active') });

const programListQuerySchema = z.object({
  status: z.enum(['draft', 'active', 'archived']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  mfaVerifySchema,
  provisionUserSchema,
  programSchema,
  programUpdateSchema,
  taskSchema,
  progressUpdateSchema,
  objectIdParamSchema,
  programIdParamSchema,
  programUserParamSchema,
  enrollSchema,
  programListQuerySchema,
};
