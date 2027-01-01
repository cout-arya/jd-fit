const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { ACCESS_SECRET, REFRESH_SECRET } = require('../utils/jwtSecrets');
const { logger } = require('../utils/logger');

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
if (!GOOGLE_CLIENT_ID) {
    logger.warn('GOOGLE_CLIENT_ID is not set — Google OAuth will fail.');
}
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// Signing in on more devices than this drops the oldest one.
const MAX_ACTIVE_LOGINS = 10;

/**
 * Hash a refresh token for storage.
 * Not bcrypt: it only reads the first 72 bytes, which are the same in every
 * JWT of a user, so any of their tokens would match. A fast hash is fine here
 * because signed tokens cannot be guessed.
 */
function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function createAccessToken(user) {
    return jwt.sign({ id: user._id, username: user.username }, ACCESS_SECRET, { expiresIn: '1h' });
}

/**
 * Start a login: issue an access + refresh token pair and send it with the user.
 */
async function sendLogin(res, user) {
    const refreshToken = jwt.sign({ id: user._id }, REFRESH_SECRET, {
        expiresIn: '7d',
        jwtid: crypto.randomUUID(), // keeps two logins in the same second distinct
    });

    await User.updateOne({ _id: user._id }, {
        $push: {
            refreshTokenHashes: { $each: [hashToken(refreshToken)], $slice: -MAX_ACTIVE_LOGINS },
        },
    });

    res.json({
        accessToken: createAccessToken(user),
        refreshToken,
        user: { id: user._id, username: user.username, email: user.email, avatar: user.avatar },
    });
}

// Register a new user
router.post('/register', async (req, res) => {
    try {
        const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';

        // ── Input validation ────────────────────────────────────────────────
        if (!username || !email || !password) {
            return res.status(400).json({ error: 'Username, email and password are required' });
        }
        if (username.length < 3 || username.length > 30) {
            return res.status(400).json({ error: 'Username must be between 3 and 30 characters' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
            return res.status(400).json({ error: 'Please provide a valid email address' });
        }
        if (password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters' });
        }

        const existing = await User.findOne({ $or: [{ email }, { username }] });
        if (existing) {
            return res.status(400).json({ error: 'User already exists with this email or username' });
        }

        const user = await User.create({ username, email, password });
        await sendLogin(res, user);
    } catch (err) {
        // Two simultaneous sign-ups can both pass the check above.
        if (err.code === 11000) {
            return res.status(400).json({ error: 'User already exists with this email or username' });
        }
        logger.error({ err }, 'Registration error');
        res.status(500).json({ error: 'Server error' });
    }
});

// Login user
router.post('/login', async (req, res) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const user = await User.findOne({ email });
        if (!user || !(await user.comparePassword(password))) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }

        await sendLogin(res, user);
    } catch (err) {
        logger.error({ err }, 'Login error');
        res.status(500).json({ error: 'Server error' });
    }
});

// Refresh access token
router.post('/refresh', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (typeof refreshToken !== 'string' || !refreshToken) {
            return res.status(400).json({ error: 'Refresh token is required' });
        }

        let decoded;
        try {
            decoded = jwt.verify(refreshToken, REFRESH_SECRET);
        } catch {
            return res.status(401).json({ error: 'Invalid or expired refresh token' });
        }

        const user = await User.findOne({
            _id: decoded.id,
            refreshTokenHashes: hashToken(refreshToken),
        });
        if (!user) {
            return res.status(401).json({ error: 'Refresh token has been revoked' });
        }

        // Issue new access token (keep same refresh token until it expires)
        res.json({ accessToken: createAccessToken(user) });
    } catch (err) {
        logger.error({ err }, 'Refresh token error');
        res.status(500).json({ error: 'Server error' });
    }
});

// Logout — revoke this device's refresh token
router.post('/logout', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (typeof refreshToken === 'string' && refreshToken) {
            const hash = hashToken(refreshToken);
            await User.updateOne({ refreshTokenHashes: hash }, { $pull: { refreshTokenHashes: hash } });
        }
        res.json({ message: 'Logged out' });
    } catch (err) {
        logger.error({ err }, 'Logout error');
        res.status(500).json({ error: 'Server error' });
    }
});

/**
 * Derive a free username from an email address.
 */
async function generateUsername(email) {
    const base = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_');
    let username = base;
    // Random, not counted up: that would take one query per user with the same name.
    while (await User.exists({ username })) {
        username = `${base}_${crypto.randomBytes(3).toString('hex')}`;
    }
    return username;
}

// Google OAuth — verify ID token and issue JWT pair
router.post('/google', async (req, res) => {
    try {
        const { credential } = req.body;
        if (typeof credential !== 'string' || !credential) {
            return res.status(400).json({ error: 'Google credential is required' });
        }

        if (!GOOGLE_CLIENT_ID) {
            logger.error('Google auth attempted but GOOGLE_CLIENT_ID is not configured');
            return res.status(500).json({ error: 'Google authentication is not configured on the server' });
        }

        let payload;
        try {
            const ticket = await googleClient.verifyIdToken({
                idToken: credential,
                audience: GOOGLE_CLIENT_ID
            });
            payload = ticket.getPayload();
        } catch (err) {
            logger.error({ err }, 'Google token verification failed');
            return res.status(401).json({ error: 'Invalid or expired Google token' });
        }

        // Accounts are linked by email, so an unverified address could be used
        // to take over someone else's account.
        const { sub: googleId, email, email_verified: emailVerified, picture } = payload;
        if (!email || !emailVerified) {
            return res.status(400).json({ error: 'Your Google account has no verified email address' });
        }

        let user = await User.findOne({ $or: [{ googleId }, { email }] });
        if (!user) {
            user = await User.create({
                username: await generateUsername(email),
                email,
                googleId,
                avatar: picture || null
                // No password — OAuth user
            });
        } else if (!user.googleId) {
            // Link Google account if user exists by email but not yet linked
            user.googleId = googleId;
            user.avatar = picture || user.avatar;
            await user.save();
        }

        await sendLogin(res, user);
    } catch (err) {
        logger.error({ err }, 'Google auth error');
        res.status(500).json({ error: 'Google authentication failed' });
    }
});

module.exports = router;
