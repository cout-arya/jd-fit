require('dotenv').config({ quiet: true });
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const apiRoutes = require('./routes/api');
const authRoutes = require('./routes/auth');
const analyzeRoutes = require('./routes/analyzeRoutes');
const reportRoutes = require('./routes/reportRoutes');
const coverLetterRoutes = require('./routes/coverLetter');
const { requestLogger, startLatencyReports } = require('./middleware/requestLogger');
const HybridRateLimitStore = require('./utils/hybridRateLimitStore');
const { logger } = require('./utils/logger');
const { getClient, getRedisStatus, isRedisAvailable } = require('./utils/redisClient');

const app = express();
const PORT = process.env.PORT || 5000;
// Render and Kubernetes stop a server 30 seconds after asking it to shut down.
const SHUTDOWN_TIMEOUT_MS = 25 * 1000;

// ─── Redis Initialization ────────────────────────────────────────────────────
// Eagerly connect so the client is ready before the first request.
// Graceful degradation: if Redis is unreachable the app still works via MongoDB.
getClient();

// ─── Trust Proxy ─────────────────────────────────────────────────────────────
// Required for Render and express-rate-limit to correctly identify client IPs
app.set('trust proxy', 1);

// First, so that rejected requests are logged too
app.use(requestLogger);

// ─── COOP Header for Google Sign-In ──────────────────────────────────────────
// Google Identity Services (GIS) popup requires this header so the popup can
// postMessage the credential back to the opener window.
app.use((req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
});

// ─── CORS Configuration ─────────────────────────────────────────────────────
// Only these origins may call the API from a browser.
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
const allowedOrigins = new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...(process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map(origin => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
]);

const corsOptions = {
    origin(origin, callback) {
        // Requests without an Origin header (curl, health checks, server-to-server)
        // are allowed; browsers always send Origin for cross-site requests.
        if (!origin || allowedOrigins.has(origin)) {
            return callback(null, true);
        }
        const error = new Error(`Origin ${origin} is not allowed by CORS`);
        error.status = 403;
        return callback(error);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Has-More'],
    maxAge: 7200 // seconds a browser may skip its preflight request
};
app.use(cors(corsOptions));

// ─── Body Parser ─────────────────────────────────────────────────────────────
// Report generation posts analysis JSON, so give it slightly more than the
// default 100 kB while still bounding request size.
app.use(express.json({ limit: '1mb' }));
// Express 5 leaves req.body undefined when there is no body to parse. Default
// to {} so handlers answer "X is required" instead of crashing.
app.use((req, res, next) => {
    req.body ??= {};
    next();
});

// ─── Rate Limiting ───────────────────────────────────────────────────────────
// Redis-backed stores survive server restarts. Falls back to in-memory on
// Redis unavailability (graceful degradation).
const apiLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,  // 1 hour
    max: 500,                   // 500 requests per hour (general API)
    standardHeaders: true,
    legacyHeaders: false,
    store: new HybridRateLimitStore('api'),
    message: { error: 'Too many requests. Please try again in an hour.' }
});

// Stricter limit for LLM-heavy endpoints (score, skills, interview-prep, chat)
const analyzeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,  // 1 hour
    max: 50,                    // 50 LLM calls per hour
    standardHeaders: true,
    legacyHeaders: false,
    store: new HybridRateLimitStore('analyze'),
    message: { error: 'Too many analysis requests. Please try again later.' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,  // 15 minutes
    max: 20,                    // 20 attempts per 15 min
    store: new HybridRateLimitStore('auth'),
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
app.use('/api/analyze', analyzeRoutes);
app.use('/api/report', reportRoutes);
app.use('/api/cover-letter', coverLetterRoutes);
// Last, because its auth check applies to everything under /api
app.use('/api', apiRoutes);

// Health-check (includes database state so a dead DB is visible)
app.get('/health', (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    const redisStatus = getRedisStatus();
    res.status(dbUp ? 200 : 503).json({
        status: dbUp ? 'ok' : 'degraded',
        database: dbUp ? 'up' : 'down',
        redis: isRedisAvailable() ? 'up' : 'down',
        redisConfigured: redisStatus.configured,
        ...(redisStatus.error ? { redisError: redisStatus.error } : {}),
    });
});

// 404 handler for unmatched routes
app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
});

// ─── Centralised Error Handler ───────────────────────────────────────────────
// Ensures uploads, malformed JSON and CORS failures return JSON instead of
// Express's default HTML error page.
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
    if (status >= 500) logger.error({ err }, 'Unhandled error');
    return res.status(status).json({
        error: status >= 500 ? 'Internal server error' : err.message,
    });
});

// ─── Database Connection + Server Start ─────────────────────────────────────
async function start() {
    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/resume_analyzer';
    if (!process.env.MONGO_URI) {
        logger.warn('MONGO_URI is not set. Falling back to local MongoDB.');
    }

    try {
        await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 15000, socketTimeoutMS: 45000 });
        logger.info('MongoDB connected');
    } catch (err) {
        logger.error({ err }, 'MongoDB connection error');
        // In production, refuse to start a half-broken API.
        if (process.env.NODE_ENV === 'production') {
            process.exit(1);
        }
        logger.warn('Continuing without MongoDB. Data features will fail.');
    }

    const server = app.listen(PORT, (error) => {
        if (error) throw error; // for example, the port is taken
        logger.info({ port: PORT }, 'Server running');
    });
    startLatencyReports();

    // Hosts send SIGTERM when a new version takes over. Finish the running
    // requests first, so a deploy does not cut off someone's analysis.
    process.once('SIGTERM', () => {
        logger.info('Shutting down');
        setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
        server.close(async () => {
            await mongoose.disconnect();
            process.exit(0);
        });
    });
}

// Only start when run directly, so tests can import the app.
if (require.main === module) start();

module.exports = app;
