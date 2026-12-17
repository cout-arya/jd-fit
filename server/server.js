require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const { MemoryStore } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const apiRoutes = require('./routes/api');
const authRoutes = require('./routes/auth');
const analyzeRoutes = require('./routes/analyzeRoutes');
const reportRoutes = require('./routes/reportRoutes');
const coverLetterRoutes = require('./routes/coverLetter');
const { getClient, getRedisStatus, isRedisAvailable } = require('./utils/redisClient');

const app = express();
const PORT = process.env.PORT || 5000;

// ─── Redis Initialization ────────────────────────────────────────────────────
// Eagerly connect so the client is ready before the first request.
// Graceful degradation: if Redis is unreachable the app still works via MongoDB.
const redisClient = getClient();

/**
 * Rate-limit store that prefers Redis but transparently falls back to an
 * in-memory store. The previous implementation decided once at import time,
 * while ioredis was still connecting, so it always chose memory. This
 * delegating store re-checks availability on every request.
 */
class HybridRateLimitStore {
    constructor(prefix) {
        this.memory = new MemoryStore();
        this.redis = new RedisStore({
            sendCommand: (...args) => redisClient.call(...args),
            prefix: `rl:${prefix}:`,
        });
        this.redisReady = false;
        this.options = null;
        // Keys are shared across instances when Redis is up.
        this.localKeys = false;
    }

    init(options) {
        this.options = options;
        return this.memory.init(options);
    }

    /**
     * Initialise the Redis store only once it is actually reachable.
     * RedisStore.init loads Lua scripts through Redis, so calling it while
     * ioredis is still connecting creates rejected promises.
     */
    async ensureRedisReady() {
        if (this.redisReady || !isRedisAvailable() || !this.options) return this.redisReady;
        try {
            await this.redis.init(this.options);
            this.redisReady = true;
        } catch {
            this.redisReady = false;
        }
        return this.redisReady;
    }

    async increment(key) {
        if (isRedisAvailable() && await this.ensureRedisReady()) {
            try {
                return await this.redis.increment(key);
            } catch {
                // Redis went away mid-request — fall through to memory.
                this.redisReady = false;
            }
        }
        return this.memory.increment(key);
    }

    async decrement(key) {
        if (isRedisAvailable() && await this.ensureRedisReady()) {
            try {
                return await this.redis.decrement(key);
            } catch {
                this.redisReady = false;
            }
        }
        return this.memory.decrement(key);
    }

    async resetKey(key) {
        if (isRedisAvailable() && await this.ensureRedisReady()) {
            try {
                await this.redis.resetKey(key);
            } catch {
                this.redisReady = false;
            }
        }
        return this.memory.resetKey(key);
    }

    async get(key) {
        if (isRedisAvailable() && await this.ensureRedisReady()) {
            try {
                return await this.redis.get(key);
            } catch {
                this.redisReady = false;
            }
        }
        return this.memory.get(key);
    }
}

function buildRateLimitStore(prefix) {
    return new HybridRateLimitStore(prefix);
}

// ─── Trust Proxy ─────────────────────────────────────────────────────────────
// Required for Render and express-rate-limit to correctly identify client IPs
app.set('trust proxy', 1);

// ─── COOP Header for Google Sign-In ──────────────────────────────────────────
// Google Identity Services (GIS) popup requires this header so the popup can
// postMessage the credential back to the opener window.
app.use((req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
});

// ─── CORS Configuration ─────────────────────────────────────────────────────
// Only origins listed in ALLOWED_ORIGINS may call the API from a browser.
const DEFAULT_ALLOWED_ORIGINS = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:3005',
    'http://localhost',
    // Deployed frontend. Kept in the built-in list so a stale
    // ALLOWED_ORIGINS value on the host cannot lock the app out.
    'https://resume-analyser-1-hg6s.onrender.com',
];

// Defaults are always allowed; ALLOWED_ORIGINS adds extra origins (custom
// domains, preview deployments) instead of replacing the safe defaults.
const allowedOrigins = [...new Set(
    `${DEFAULT_ALLOWED_ORIGINS.join(',')},${process.env.ALLOWED_ORIGINS || ''}`
        .split(',')
        .map(origin => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean)
)];

const corsOptions = {
    origin(origin, callback) {
        // Requests without an Origin header (curl, health checks, server-to-server)
        // are allowed; browsers always send Origin for cross-site requests.
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        const error = new Error(`Origin ${origin} is not allowed by CORS`);
        error.status = 403;
        return callback(error);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
};
app.use(cors(corsOptions));

// ─── Body Parser ─────────────────────────────────────────────────────────────
// Report generation posts analysis JSON, so give it slightly more than the
// default 100 kB while still bounding request size.
app.use(express.json({ limit: '1mb' }));

// ─── Rate Limiting ───────────────────────────────────────────────────────────
// Redis-backed stores survive server restarts. Falls back to in-memory on
// Redis unavailability (graceful degradation).
const apiLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,  // 1 hour
    max: 500,                   // 500 requests per hour (general API)
    standardHeaders: true,
    legacyHeaders: false,
    store: buildRateLimitStore('api'),
    message: { error: 'Too many requests. Please try again in an hour.' }
});

// Stricter limit for LLM-heavy endpoints (score, skills, interview-prep, chat)
const analyzeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,  // 1 hour
    max: 50,                    // 50 LLM calls per hour
    standardHeaders: true,
    legacyHeaders: false,
    store: buildRateLimitStore('analyze'),
    message: { error: 'Too many analysis requests. Please try again later.' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,  // 15 minutes
    max: 20,                    // 20 attempts per 15 min
    store: buildRateLimitStore('auth'),
    message: { error: 'Too many login attempts. Please wait 15 minutes.' }
});

app.use('/api/auth/', authLimiter);
app.use('/api/analyze/score', analyzeLimiter);
app.use('/api/analyze/skills', analyzeLimiter);
app.use('/api/analyze/interview-prep', analyzeLimiter);
app.use('/api/analyze/suggestions', analyzeLimiter);
app.use('/api/chat', analyzeLimiter);
app.use('/api/cover-letter/generate', analyzeLimiter);
app.use('/api/', apiLimiter);

// ─── Routes ──────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);
app.use('/api/analyze', analyzeRoutes);
app.use('/api/report', reportRoutes);
app.use('/api/cover-letter', coverLetterRoutes);

// Health-check (includes database state so a dead DB is visible)
app.get('/health', (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    const redisUp = isRedisAvailable();
    const redisStatus = getRedisStatus();
    res.status(dbUp ? 200 : 503).json({
        status: dbUp ? 'ok' : 'degraded',
        database: dbUp ? 'up' : 'down',
        redis: redisUp ? 'up' : 'down',
        redisConfigured: redisStatus.configured,
        ...(!redisUp && redisStatus.error ? { redisError: redisStatus.error } : {}),
    });
});

// 404 handler for unmatched routes
app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
});

// ─── Centralised Error Handler ───────────────────────────────────────────────
// Ensures uploads, malformed JSON and CORS failures return JSON instead of
// Express's default HTML error page.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err.name === 'MulterError') {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const message = err.code === 'LIMIT_FILE_SIZE'
            ? 'File too large. Maximum size is 5 MB.'
            : `Upload error: ${err.message}`;
        return res.status(status).json({ error: message });
    }

    if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request body too large.' });
    }

    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    const status = err.status || 500;
    if (status >= 500) console.error('Unhandled error:', err);
    return res.status(status).json({
        error: status >= 500 ? 'Internal server error' : err.message,
    });
});

// ─── Database Connection + Server Start ─────────────────────────────────────
async function start() {
    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/resume_analyzer';
    if (!process.env.MONGO_URI) {
        console.error('WARNING: MONGO_URI is not set. Falling back to local MongoDB.');
    }

    try {
        await mongoose.connect(mongoUri);
        console.log('MongoDB connected');
    } catch (err) {
        console.error('MongoDB connection error:', err.message);
        // In production, refuse to start a half-broken API.
        if (process.env.NODE_ENV === 'production') {
            process.exit(1);
        }
        console.warn('Continuing without MongoDB. Data features will fail.');
    }

    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

start();

module.exports = app;
