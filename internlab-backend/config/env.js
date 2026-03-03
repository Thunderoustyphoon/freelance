const { z } = require('zod');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 chars'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES: z.string().default('7d'),
  ALLOWED_ORIGIN: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  REDIS_URL: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
});

const looksPlaceholderSecret = (value) => {
  if (!value) return true;
  const lower = value.toLowerCase();
  return (
    lower.includes('replace_with') ||
    lower.includes('changeme') ||
    /^a{32,}$/i.test(value) ||
    /^b{32,}$/i.test(value)
  );
};

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const message = parsed.error.errors
    .map((e) => `${e.path.join('.')}: ${e.message}`)
    .join(', ');
  throw new Error(`Invalid environment configuration: ${message}`);
}

const env = parsed.data;

const envErrors = [];
if (looksPlaceholderSecret(env.JWT_ACCESS_SECRET)) {
  envErrors.push('JWT_ACCESS_SECRET looks like a placeholder. Set a real 32+ character secret in .env.');
}
if (looksPlaceholderSecret(env.JWT_REFRESH_SECRET)) {
  envErrors.push('JWT_REFRESH_SECRET looks like a placeholder. Set a real 32+ character secret in .env.');
}

if (envErrors.length) {
  throw new Error(`Invalid environment configuration: ${envErrors.join(' ')}`);
}

module.exports = env;
