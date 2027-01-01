const { randomUUID } = require('crypto');
const { logger, requestContext } = require('../utils/logger');

const SUMMARY_INTERVAL_MS = 10 * 60 * 1000;
const MAX_SAMPLES = 1000; // per route and interval

/** Response times since the last summary: { 'POST /api/chat': [ms, ...] } */
let samples = new Map();

function recordLatency(route, durationMs) {
    if (!samples.has(route)) samples.set(route, []);
    const durations = samples.get(route);
    if (durations.length < MAX_SAMPLES) durations.push(durationMs);
}

function percentile(sorted, p) {
    return sorted[Math.ceil(sorted.length * p) - 1];
}

/**
 * Summarise the response times collected so far and start over.
 * @returns {Array<{route: string, count: number, p50: number, p95: number, max: number}>} Slowest first
 */
function takeLatencySummary() {
    const collected = samples;
    samples = new Map();
    return [...collected]
        .map(([route, durations]) => {
            const sorted = durations.sort((a, b) => a - b);
            return {
                route,
                count: sorted.length,
                p50: percentile(sorted, 0.5),
                p95: percentile(sorted, 0.95),
                max: sorted.at(-1),
            };
        })
        .sort((a, b) => b.p95 - a.p95);
}

/** Write the p95 latency of every route that was used to the log. */
function startLatencyReports() {
    setInterval(() => {
        for (const summary of takeLatencySummary()) logger.info(summary, 'latency');
    }, SUMMARY_INTERVAL_MS).unref();
}

/**
 * Log every request with its status and duration, under a request ID that is
 * also returned to the client in `X-Request-Id`.
 */
function requestLogger(req, res, next) {
    const requestId = randomUUID();
    const startedAt = performance.now();
    res.setHeader('X-Request-Id', requestId);

    res.once('close', () => {
        // Skip the noise: hosts poll /health, and browsers ask before most calls.
        if (res.statusCode < 400 && (req.path === '/health' || req.method === 'OPTIONS')) return;

        const durationMs = Math.round(performance.now() - startedAt);
        // The route pattern, not the URL: it groups requests and holds no IDs.
        const route = `${req.method} ${req.route ? req.baseUrl + req.route.path : '(no route)'}`;
        if (req.route) recordLatency(route, durationMs);

        const level = res.statusCode >= 500 ? 'error' : 'info';
        logger[level]({
            requestId,
            route,
            status: res.statusCode,
            durationMs,
            userId: req.user?.id,
            ...(res.writableFinished ? {} : { aborted: true }),
        }, 'request');
    });

    requestContext.run({ requestId }, next);
}

module.exports = { requestLogger, recordLatency, takeLatencySummary, startLatencyReports };
