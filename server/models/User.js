const mongoose = require('mongoose');
const argon2 = require('@node-rs/argon2');
const bcrypt = require('bcryptjs');

// OWASP's recommended minimum for Argon2id, which is the library's default variant
const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    password: {
        type: String,
        required: false  // Not required for Google OAuth users
    },
    googleId: {
        type: String,
        default: null
    },
    avatar: {
        type: String,
        default: null
    },
    // SHA-256 hashes of active refresh tokens, one per signed-in device
    refreshTokenHashes: {
        type: [String],
        default: []
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Hash password before saving
userSchema.pre('save', async function () {
    if (!this.password || !this.isModified('password')) return;

    this.password = await argon2.hash(this.password, ARGON2_OPTIONS);
});

/**
 * Check a password. Accounts created before the switch to Argon2id still have a
 * bcrypt hash, which is replaced the first time the password is entered correctly.
 */
userSchema.methods.comparePassword = async function (candidatePassword) {
    // OAuth-only accounts have no local password hash.
    if (!this.password) return false;
    if (this.password.startsWith('$argon2')) return argon2.verify(this.password, candidatePassword);

    const matches = await bcrypt.compare(candidatePassword, this.password);
    // bcrypt ignores everything after 72 bytes, so a longer password is not fully
    // verified and must not be stored as the new one.
    if (matches && !bcrypt.truncates(candidatePassword)) {
        this.password = candidatePassword; // hashed by the hook above
        await this.save();
    }
    return matches;
};

module.exports = mongoose.model('User', userSchema);
