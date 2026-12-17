const Redis = require('ioredis');

let client = null;
let isConnected = false;
let lastError = null;
let lastLoggedError = '';

/**
 * Normalise environment values: trim whitespace, strip surrounding quotes and
 * tolerate values pasted as `REDIS_URL=...` or `redis://` for Upstash (which
 * requires TLS).
 */
function cleanEnv(value) {
    return String(value || '')
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .trim();
}

function isUpstashHost(url) {
    try {
        const parsed = new URL(url);
        return /(^|\.)upstash\.io$/i.test(parsed.hostname);
    } catch {
        return /\.upstash\.io(:\d+)?(\/|$)/i.test(url);
    }
}

/**
 * Resolve the connection URL from direct Redis env vars or Upstash's REST
 * credentials. Returns `configured: false` when no Redis env var is present
 * (local development defaults to a local Redis instance).
 */
function resolveRedisUrl() {
    let direct = cleanEnv(process.env.REDIS_URL) || cleanEnv(process.env.UPSTASH_REDIS_URL);
    direct = cleanEnv(direct.replace(/^REDIS_URL\s*=\s*/i, ''));

    const restUrl = cleanEnv(process.env.UPSTASH_REDIS_REST_URL);
    const token = cleanEnv(process.env.UPSTASH_REDIS_REST_TOKEN) || cleanEnv(process.env.UPSTASH_REDIS_TOKEN);

    if (direct) {
        // A REST URL alone cannot be used by ioredis. If the matching token is
        // available, convert it to Upstash's TLS Redis protocol URL.
        if (/^https?:\/\//i.test(direct)) {
            if (token) {
                try {
                    const host = new URL(direct).hostname;
                    return {
                        url: `rediss://default:${encodeURIComponent(token)}@${host}:6379`,
                        configured: true,
                    };
                } catch {
                    // Fall through and let the client report INVALID_URL.
                }
            }
        } else if (/^redis:\/\//i.test(direct) && isUpstashHost(direct)) {
            // Upstash rejects plaintext connections; upgrade to TLS.
            return { url: direct.replace(/^redis:\/\//i, 'rediss://'), configured: true };
        }

        return { url: direct, configured: true };
    }

    if (restUrl && token) {
        try {
            const host = new URL(restUrl).hostname;
            return {
                url: `rediss://default:${encodeURIComponent(token)}@${host}:6379`,
                configured: true,
            };
        } catch {
            return { url: restUrl, configured: true };
        }
    }

    return { url: 'redis://localhost:6379', configured: false };
}

function describeUrl(url) {
    try {
        const parsed = new URL(url);
        return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}`;
    } catch {
        return 'an invalid URL';
    }
}

function classifyError(err) {
    if (!err) return 'UNKNOWN_ERROR';
    if (err.code) return String(err.code).slice(0, 40);
    const message = String(err.message || err);
    if (/invalid url/i.test(message)) return 'INVALID_URL';
    if (/WRONGPASS|NOAUTH|invalid username-password/i.test(message)) return 'AUTH_FAILED';
    if (/certificate|self.signed|TLS/i.test(message)) return 'TLS_ERROR';
    if (/timed?\s*out/i.test(message)) return 'ETIMEDOUT';
    return 'CONNECTION_ERROR';
}

function sanitizeError(err) {
    const message = String((err && (err.message || err)) || 'Unknown error');
    // Never write credentials or long opaque tokens into logs.
    return message
        .replace(/\/\/[^@\s]+@/g, '//***@')
        .replace(/Bearer\s+\S+/gi, 'Bearer ***')
        .replace(/[A-Za-z0-9_-]{40,}/g, '***');
}

/**
 * Singleton Redis client with graceful degradation.
 * If Redis is unavailable, all cache operations become no-ops and the
 * application falls back to MongoDB seamlessly — no crash.
 */
function getClient() {
    if (client) return client;

    const { url: redisUrl, configured } = resolveRedisUrl();

    try {
        client = new Redis(redisUrl, {
            // Reconnect strategy: exponential backoff capped at 10s
            retryStrategy(times) {
                if (times > 10) {
                    console.warn('[Redis] Max reconnect attempts reached. Operating without cache.');
                    return null; // stop retrying
                }
                return Math.min(times * 200, 10000);
            },
            // Don't throw on connection failure — let app continue
            lazyConnect: false,
            enableReadyCheck: true,
            maxRetriesPerRequest: 1,
            connectTimeout: 5000,
        });
    } catch (err) {
        lastError = classifyError(err);
        console.warn(`[Redis] Could not initialise client (${lastError}). Operating without cache.`);
        client = null;
        return null;
    }

    console.log(`[Redis] Connecting to ${describeUrl(redisUrl)}${configured ? '' : ' (default; REDIS_URL not configured)'}`);

    client.on('connect', () => {
        isConnected = true;
        lastError = null;
        lastLoggedError = '';
        console.log('[Redis] Connected ✓');
    });

    client.on('ready', () => {
        isConnected = true;
        lastError = null;
        lastLoggedError = '';
    });

    client.on('error', (err) => {
        isConnected = false;
        lastError = classifyError(err);
        // Only log unique errors, not every reconnect attempt.
        const detail = `${lastError}: ${sanitizeError(err)}`;
        if (detail !== lastLoggedError) {
            lastLoggedError = detail;
            console.warn(`[Redis] Unavailable — app running without cache (${detail})`);
        }
    });

    client.on('close', () => {
        isConnected = false;
    });

    return client;
}

/**
 * Check if Redis is currently connected and usable.
 */
function isRedisAvailable() {
    return isConnected && client && client.status === 'ready';
}

/**
 * Safe diagnostic summary for `/health`. Never contains credentials.
 */
function getRedisStatus() {
    let configured = false;
    try {
        configured = resolveRedisUrl().configured;
    } catch {
        configured = Boolean(process.env.REDIS_URL);
    }
    return {
        configured,
        error: configured && !isRedisAvailable() ? lastError : null,
    };
}

/**
 * Safe GET — returns null if Redis is down.
 */
async function safeGet(key) {
    if (!isRedisAvailable()) return null;
    try {
        return await client.get(key);
    } catch {
        return null;
    }
}

/**
 * Safe SET with optional TTL (seconds).
 */
async function safeSet(key, value, ttlSeconds = null) {
    if (!isRedisAvailable()) return false;
    try {
        if (ttlSeconds) {
            await client.set(key, value, 'EX', ttlSeconds);
        } else {
            await client.set(key, value);
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * Safe DEL — deletes one or more keys.
 */
async function safeDel(...keys) {
    if (!isRedisAvailable()) return false;
    try {
        await client.del(...keys);
        return true;
    } catch {
        return false;
    }
}

/**
 * Safe EXISTS — checks if a key exists.
 */
async function safeExists(key) {
    if (!isRedisAvailable()) return false;
    try {
        const result = await client.exists(key);
        return result === 1;
    } catch {
        return false;
    }
}

module.exports = {
    getClient,
    getRedisStatus,
    isRedisAvailable,
    safeGet,
    safeSet,
    safeDel,
    safeExists,
};
