const axios = require('axios');
const CircuitBreaker = require('./circuitBreaker');
const { logger } = require('./logger');

/**
 * Single entry point for every OpenRouter call.
 * Model, headers, timeouts and response parsing live here so services only
 * deal with prompts and results.
 */

const API_BASE = 'https://openrouter.ai/api/v1';
// OpenRouter retires old model IDs from time to time. OPENROUTER_MODEL
// overrides this default without a code change.
const DEFAULT_MODEL = 'google/gemini-3.1-flash-lite';
const EMBEDDING_MODEL = 'openai/text-embedding-3-small';
const DEFAULT_MAX_TOKENS = 1500;
const REQUEST_TIMEOUT_MS = 60 * 1000;
const STREAM_TIMEOUT_MS = 2 * 60 * 1000;

const breaker = new CircuitBreaker({
    failureLimit: 8, // one visit to the analysis pages makes up to 8 calls
    cooldownMs: 30 * 1000,
    isOutage: error => !error.response || error.response.status >= 500,
    onOpen: () => logger.warn('AI service keeps failing; pausing calls for 30 seconds'),
});

function getModel() {
    return (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_MODEL;
}

function post(path, body, options = {}) {
    return breaker.run(() => axios.post(`${API_BASE}${path}`, body, {
        timeout: REQUEST_TIMEOUT_MS,
        ...options,
        headers: {
            'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'HTTP-Referer': process.env.APP_URL || 'http://localhost:4000',
            'X-Title': 'JDFit',
        },
    }));
}

function buildChatBody({ messages, temperature, maxTokens = DEFAULT_MAX_TOKENS }) {
    return { model: getModel(), max_tokens: maxTokens, messages, temperature };
}

/**
 * Run a chat completion and return the assistant's text.
 * @param {{messages: Array, temperature?: number, maxTokens?: number}} request
 * @returns {Promise<string>}
 */
async function chatCompletion(request) {
    const { data } = await post('/chat/completions', buildChatBody(request));
    const content = data.choices?.[0]?.message?.content;
    // OpenRouter can answer 200 with an `error` object instead of choices.
    if (!content) throw new Error(data.error?.message || 'Empty response from the AI provider');
    return content.trim();
}

/**
 * Run a chat completion whose prompt asks for JSON, and parse the result.
 * Models sometimes wrap JSON in markdown fences even when told not to.
 */
async function chatCompletionJson(request) {
    const content = await chatCompletion(request);
    return JSON.parse(content.replace(/```(?:json)?\n?/g, '').trim());
}

/**
 * Start a streaming chat completion.
 * @returns {Promise<import('stream').Readable>} Raw SSE stream from the provider
 */
async function streamChatCompletion(request) {
    const { data } = await post(
        '/chat/completions',
        { ...buildChatBody(request), stream: true },
        { responseType: 'stream' }
    );
    // The request timeout only covers the wait for the first byte.
    const timer = setTimeout(
        () => data.destroy(new Error('The AI response took too long')),
        STREAM_TIMEOUT_MS
    );
    data.once('close', () => clearTimeout(timer));
    return data;
}

/**
 * @param {string[]} texts
 * @returns {Promise<number[][]>} One embedding per input, in order
 */
async function createEmbeddings(texts) {
    if (!texts.length) return [];
    const { data } = await post('/embeddings', { model: EMBEDDING_MODEL, input: texts });
    return data.data.map(item => item.embedding);
}

module.exports = {
    chatCompletion,
    chatCompletionJson,
    streamChatCompletion,
    createEmbeddings,
    breaker,
};
