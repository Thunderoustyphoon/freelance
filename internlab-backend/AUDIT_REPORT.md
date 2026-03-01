# Deep Security & Logic Audit Report
## Internlab / Auth-System Backend — Production Hardening

---

## PART 1: TOP 3 LOGICAL FLAWS FOUND

### Flaw #1 — Token Rotation Race Condition (CRITICAL)
**Original problem:** When a user made two concurrent API requests that both required a token refresh, the first request would rotate the token and invalidate the old one. The second request, arriving milliseconds later with the same old token, would be rejected as "already used," causing a phantom logout.

**Fix applied:** A 30-second **grace period** is now stamped onto every revoked token. During the grace period, a concurrent request with the old token is recognized as a legitimate race (not theft), and the newest valid token in the family is used to issue a new access token. After the grace period expires, any use of the revoked token triggers **full family revocation** (theft detection).

---

### Flaw #2 — Ghost Data / Orphaned Records (HIGH)
**Original problem:** Deleting a `Program` left all its `Task` and `UserProgress` documents in the database permanently. These "orphan" records wasted storage, corrupted aggregate queries (e.g., leaderboards counted phantom completions), and could never be cleaned up without a manual migration.

**Fix applied:** Mongoose `pre('deleteOne')` and `pre('findOneAndDelete')` middleware hooks on the `Program` model now automatically cascade-delete all related `Task` and `UserProgress` documents when a program is removed.

---

### Flaw #3 — N+1 Query Performance Leak (HIGH)
**Original problem:** The dashboard and progress endpoints fetched a list of tasks/users first, then looped over each one to execute an individual database query — creating N+1 database round-trips for N items. At scale (100 users, 50 tasks), this meant 5,000+ queries per dashboard load.

**Fix applied:**
- `getProgramDashboard` replaced with a **single MongoDB Aggregation Pipeline** using `$group` + `$lookup`.
- `getMyProgress` replaced with **two parallel queries** (`Promise.all`) + an in-memory `Map` merge — reducing N+1 to exactly 2 queries regardless of data size.

---

## PART 2: FULL AUDIT CHECKLIST

| Check | Status | Fix Applied |
|-------|--------|-------------|
| N+1 in dashboard | ✅ Fixed | Aggregation pipeline |
| N+1 in progress | ✅ Fixed | Promise.all + Map |
| Token rotation race condition | ✅ Fixed | 30s grace period |
| Token theft detection | ✅ Fixed | Family-based revocation |
| Ghost Tasks on Program delete | ✅ Fixed | Cascade middleware |
| Ghost UserProgress on delete | ✅ Fixed | Cascade middleware |
| Zod `type` enum missing from Task | ✅ Fixed | Added to schema |
| Zod `in_progress` status missing | ✅ Fixed | Added to enum |
| Zod `duration` required missing | ✅ Fixed | Made required |
| Login brute-force | ✅ Fixed | express-rate-limit (10/15min) |
| Refresh brute-force | ✅ Fixed | express-rate-limit (20/min) |
| Missing compound indexes | ✅ Fixed | 6 indexes added |
| Raw JWT stored in DB | ✅ Fixed | SHA-256 hashed tokens |
| Missing SIGTERM handler | ✅ Fixed | Graceful shutdown |
| Missing SIGINT handler | ✅ Fixed | Graceful shutdown |
| No security headers | ✅ Fixed | Helmet.js configured |
| Wildcard CORS | ✅ Fixed | Allowlist-based CORS |
| No payload size limit | ✅ Fixed | 10kb JSON limit |
| Duplicate progress records | ✅ Fixed | Unique compound index |
| No global error handler | ✅ Fixed | Centralized errorHandler |

---

## PART 3: DATABASE INDEXING PLAN

| Model | Index | Type | Justification |
|-------|-------|------|---------------|
| User | `{ email: 1 }` | Unique | Login lookup |
| User | `{ 'refreshTokens.family': 1 }` | Standard | Token rotation |
| Program | `{ status: 1, createdAt: -1 }` | Compound | List active programs |
| Program | `{ mentor: 1, status: 1 }` | Compound | Mentor dashboard |
| Task | `{ program: 1, order: 1 }` | Compound | Fetch ordered tasks |
| UserProgress | `{ user: 1, task: 1 }` | Unique | Upsert deduplication |
| UserProgress | `{ program: 1, user: 1 }` | Compound | Progress per user |
| UserProgress | `{ program: 1, status: 1, completedAt: -1 }` | Compound | Leaderboard sort |

---

## PART 4: ARCHITECTURE DECISIONS

### Refresh Token Security Model
- Tokens are **SHA-256 hashed** before storage — even if the DB is breached, tokens are unusable
- **Token families** track rotation lineage — reuse after grace period = full family wipe
- Tokens stored in **HttpOnly cookies** — immune to XSS

### Rate Limiting Strategy
- `/login` + `/register`: 10 attempts / 15 min (failed requests only)
- `/refresh`: 20 calls / 1 min
- All `/api` routes: 500 calls / 15 min

### Graceful Shutdown Flow
```
SIGTERM received
  → server.close() — stop accepting new HTTP connections
  → Wait for in-flight requests to complete
  → mongoose.connection.close() — clean DB disconnect
  → process.exit(0)
  [30s timeout → force exit(1)]
```
