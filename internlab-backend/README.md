# Internlab Backend (Production-Hardened)

MERN backend for internship program management with production-grade auth, RBAC, enrollment-based access control, observability, API docs, and operational hardening.

## What This Project Provides

- JWT auth with access/refresh token model
- Secure refresh token rotation with grace window and reuse detection
- Email verification flow
- Forgot/reset password flow
- Optional TOTP MFA (setup, enable, disable)
- Admin user provisioning endpoint
- Role-based access control (`admin`, `mentor`, `intern`)
- Enrollment-based authorization for interns
- Program, task, and progress management
- Program dashboard aggregation endpoint
- Global and auth-specific rate limiting
- Security headers (`helmet`), strict CORS, payload limits
- Structured logging and request IDs
- Prometheus metrics endpoint
- Liveness/readiness health checks
- Optional Sentry integration
- Swagger UI + OpenAPI spec
- Postman collection for quick testing
- CI pipeline + base tests

## Tech Stack

- Node.js + Express
- MongoDB + Mongoose
- Zod validation
- JWT (`jsonwebtoken`)
- Rate limiting (`express-rate-limit`, optional Redis store)
- Logging (`pino`)
- Metrics (`prom-client`)
- API docs (`swagger-ui-express`)

## Project Structure

- `app.js`: Express app composition (middleware, routes, health, metrics, docs)
- `server.js`: process startup + DB connect + graceful shutdown
- `config/`: DB and environment validation
- `controllers/`: route handlers
- `middleware/`: auth, validation, limiter, metrics, request context, error handling
- `models/`: Mongoose schemas
- `routes/`: API route wiring
- `utils/`: JWT, logging, notifications, access helpers, metrics
- `validation/`: Zod schemas
- `docs/`: OpenAPI document
- `postman/`: Postman collection
- `tests/`: integration/smoke tests

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Use `.env.example` as template.

```bash
cp .env.example .env
```

A ready local `.env` is also added for development convenience. Replace secrets before deploying.

Required keys in `.env`:

```env
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/internlab
JWT_ACCESS_SECRET=replace_with_at_least_32_chars
JWT_REFRESH_SECRET=replace_with_at_least_32_chars
JWT_ACCESS_EXPIRES=15m
JWT_REFRESH_EXPIRES=7d
ALLOWED_ORIGIN=http://localhost:3000
TRUST_PROXY=1
```

Optional:

```env
REDIS_URL=redis://127.0.0.1:6379
SENTRY_DSN=
SENTRY_TRACES_SAMPLE_RATE=0
LOG_LEVEL=info
```

### 3. Run

```bash
npm run dev
```

or

```bash
npm start
```

## Scripts

- `npm start`: start server
- `npm run dev`: start with nodemon
- `npm run check:syntax`: syntax check all JS files
- `npm test`: run Jest tests
- `npm run lint`: run ESLint

## API Docs and Postman

- Swagger UI: `http://localhost:5000/api/v1/docs`
- OpenAPI JSON: `http://localhost:5000/api/v1/openapi.json`
- Postman collection: `postman/Internlab Backend API.postman_collection.json`

Import the Postman collection and set variables: `baseUrl`, `accessToken`, `programId`, `userId`.

## Authentication and Security Model

- Access token in response body
- Refresh token in `HttpOnly` cookie
- Refresh tokens stored hashed in DB
- Rotation on refresh + grace period for race tolerance
- Family-level revocation on suspicious reuse
- Public registration creates `intern` only
- Email must be verified before login
- Optional MFA via TOTP

## Authorization Model

- `admin`: full system control
- `mentor`: can manage only their own programs and enrollments
- `intern`: can access only programs they are enrolled in (`active`/`completed` enrollment)

## API Base

`/api/v1`

## Health & Metrics

- `GET /api/v1/health/live`
- `GET /api/v1/health/ready`
- `GET /api/v1/metrics`
- `GET /api/v1/openapi.json`
- `GET /api/v1/docs`

## Routes

### Auth

- `POST /api/v1/auth/register`
  - body: `{ name, email, password }`
- `POST /api/v1/auth/verify-email`
  - body: `{ token }`
- `POST /api/v1/auth/resend-verification`
  - body: `{ email }`
- `POST /api/v1/auth/login`
  - body: `{ email, password, mfaToken? }`
- `POST /api/v1/auth/refresh`
  - cookie: `refreshToken`
- `POST /api/v1/auth/forgot-password`
  - body: `{ email }`
- `POST /api/v1/auth/reset-password`
  - body: `{ token, password }`
- `POST /api/v1/auth/mfa/setup` (auth required)
- `POST /api/v1/auth/mfa/enable` (auth required)
  - body: `{ token }`
- `POST /api/v1/auth/mfa/disable` (auth required)
  - body: `{ token }`
- `POST /api/v1/auth/provision-user` (admin only)
  - body: `{ name, email, role, password? }`
- `POST /api/v1/auth/logout` (auth required)
- `POST /api/v1/auth/logout-all` (auth required)

### Programs

- `GET /api/v1/programs`
  - query: `status?`, `page`, `limit`
- `GET /api/v1/programs/:id`
- `GET /api/v1/programs/:id/dashboard` (admin/mentor)
- `POST /api/v1/programs` (admin/mentor)
- `PUT /api/v1/programs/:id` (admin/mentor owner)
- `DELETE /api/v1/programs/:id` (admin/mentor owner)

#### Enrollment Management

- `GET /api/v1/programs/:id/enrollments` (admin/mentor owner)
- `POST /api/v1/programs/:id/enroll` (admin/mentor owner)
  - body: `{ userId, status }`
- `DELETE /api/v1/programs/:id/enroll/:userId` (admin/mentor owner)

### Progress

- `GET /api/v1/progress/program/:programId` (auth + access to program)
- `POST /api/v1/progress` (auth + access to program)
  - body: `{ taskId, programId, status, score?, feedback? }`

## Production Readiness Features Added

1. Environment validation at startup (`config/env.js`)
2. Request-scoped logging with request IDs
3. Metrics middleware and Prometheus endpoint
4. Liveness/readiness split health checks
5. Optional Redis-backed rate limiter
6. Optional Sentry error reporting
7. Enrollment-based intern access control
8. Program ownership enforcement for mentors
9. Expanded auth lifecycle (verify/reset/MFA/provision)
10. CI workflow with syntax + tests
11. OpenAPI + Swagger + Postman collection

## Deployment Notes

- Use strong JWT secrets (32+ chars)
- Set `NODE_ENV=production`
- Configure `ALLOWED_ORIGIN` strictly
- Enable `REDIS_URL` for distributed rate limits
- Configure real email provider by replacing `utils/notify.js`
- Run behind HTTPS reverse proxy and set `TRUST_PROXY`
- Use managed MongoDB with backups

## Testing

```bash
npm test
```

Current tests include health endpoint checks. Extend with integration tests for auth, RBAC, and enrollment flows.
