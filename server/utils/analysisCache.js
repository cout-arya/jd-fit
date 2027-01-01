const { safeGet, safeSet, safeDel } = require('./redisClient');

const ANALYSIS_TTL = 60 * 60 * 24; // 24 hours

const TYPES = {
    ats: 'ats',
    skillGap: 'skillGap',
    interview: 'interview',
};

/**
 * Build a Redis key for an analysis result.
 * Pattern: analysis:{sessionId}:{type}
 */
function buildKey(sessionId, type) {
    return `analysis:${sessionId}:${type}`;
}

/**
 * Get a cached analysis result from Redis.
 * Returns the parsed object, or null on miss.
 */
async function getAnalysisCache(sessionId, type) {
    const raw = await safeGet(buildKey(sessionId, type));
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/**
 * Store an analysis result in Redis with a 24-hour TTL.
 */
async function setAnalysisCache(sessionId, type, data) {
    await safeSet(buildKey(sessionId, type), JSON.stringify(data), ANALYSIS_TTL);
}

/**
 * Invalidate all three analysis caches for a session.
 * Called when new files are uploaded to an existing session.
 */
async function invalidateAnalysisCache(sessionId) {
    await safeDel(...Object.values(TYPES).map(type => buildKey(sessionId, type)));
}

module.exports = {
    TYPES,
    getAnalysisCache,
    setAnalysisCache,
    invalidateAnalysisCache,
};
