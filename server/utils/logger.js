const { AsyncLocalStorage } = require('async_hooks');
const pino = require('pino');

/** Holds `{ requestId }` while a request is handled. */
const requestContext = new AsyncLocalStorage();

/**
 * Keep only safe fields of an error. Axios errors also carry the request
 * headers, and with them the OpenRouter API key.
 */
function serializeError(error) {
    if (!(error instanceof Error)) return error;
    return {
        type: error.name,
        message: error.response?.data?.error?.message || error.message,
        code: error.code,
        status: error.response?.status,
        stack: error.stack,
    };
}

/**
 * Application logger. Writes one JSON object per line, so logs can be searched
 * by field. Every line written during a request includes its `requestId`.
 */
const createLogger = destination => pino({
    level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
    base: null,
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: label => ({ level: label }) },
    serializers: { err: serializeError },
    // A copy, because pino adds the fields of the log line to this object.
    mixin: () => ({ ...requestContext.getStore() }),
}, destination);

module.exports = { logger: createLogger(), createLogger, requestContext, serializeError };
