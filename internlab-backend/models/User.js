const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const refreshTokenSchema = new mongoose.Schema({
  token: { type: String, required: true },
  family: { type: String, required: true },
  issuedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  gracePeriodUntil: { type: Date, default: null },
  revoked: { type: Boolean, default: false },
}, { _id: false });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 8, select: false },
  role: { type: String, enum: ['admin', 'mentor', 'intern'], default: 'intern' },
  isActive: { type: Boolean, default: true },
  emailVerified: { type: Boolean, default: false },
  emailVerificationTokenHash: { type: String, select: false },
  emailVerificationExpiresAt: { type: Date, select: false },
  passwordResetTokenHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false },
  mfaEnabled: { type: Boolean, default: false },
  mfaSecret: { type: String, select: false },
  mfaRecoveryCodes: { type: [String], select: false, default: [] },
  refreshTokens: { type: [refreshTokenSchema], default: [] },
  passwordChangedAt: { type: Date },
  lastLoginAt: { type: Date },
}, { timestamps: true });

userSchema.index({ 'refreshTokens.family': 1 });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  this.passwordChangedAt = new Date();
  next();
});

userSchema.methods.comparePassword = async function (candidate, hashedPassword) {
  return bcrypt.compare(candidate, hashedPassword);
};

userSchema.pre('save', function (next) {
  // Only run the cleanup logic if refreshTokens was actually loaded
  if (this.refreshTokens && Array.isArray(this.refreshTokens)) {
    const now = new Date();
    this.refreshTokens = this.refreshTokens.filter((t) => {
      if (t.expiresAt <= now) return false;
      if (!t.revoked) return true;
      return !!(t.gracePeriodUntil && t.gracePeriodUntil > now);
    });
  }
  next();
});

module.exports = mongoose.model('User', userSchema);

