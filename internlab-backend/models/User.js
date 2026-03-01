const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// ── Compound Indexes ──────────────────────────────────────────────────────────
// email is unique; refresh token lookup needs (userId + token hash)
// Most frequent query: findById on login, so _id is already indexed.

const refreshTokenSchema = new mongoose.Schema({
  token: { type: String, required: true },
  family: { type: String, required: true },  // FIX: token rotation family tracking
  issuedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  // Grace period: allow old token for 30s after rotation to handle concurrent requests
  gracePeriodUntil: { type: Date, default: null },
  revoked: { type: Boolean, default: false },
}, { _id: false });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 8, select: false },
  role: { type: String, enum: ['admin', 'mentor', 'intern'], default: 'intern' },
  isActive: { type: Boolean, default: true },
  refreshTokens: { type: [refreshTokenSchema], default: [] },
  passwordChangedAt: { type: Date },
}, { timestamps: true });

// ── Compound Index: token family lookups ──────────────────────────────────────
userSchema.index({ email: 1 });
userSchema.index({ 'refreshTokens.family': 1 });

// ── Pre-save: hash password ───────────────────────────────────────────────────
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  this.passwordChangedAt = new Date();
  next();
});

userSchema.methods.comparePassword = async function (candidate, hashedPassword) {
  return bcrypt.compare(candidate, hashedPassword);
};

// ── Prune expired refresh tokens on save ─────────────────────────────────────
userSchema.pre('save', function (next) {
  const now = new Date();
  this.refreshTokens = this.refreshTokens.filter(t => t.expiresAt > now && !t.revoked);
  next();
});

module.exports = mongoose.model('User', userSchema);
