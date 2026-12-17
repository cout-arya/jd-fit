const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

// OpenRouter retires old model IDs from time to time. Keep the default in one
// place and allow overriding it with OPENROUTER_MODEL without code changes.
const DEFAULT_MODEL = 'google/gemini-3.1-flash-lite';

function getModel() {
    return (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_MODEL;
}

module.exports = {
    OPENROUTER_URL,
    DEFAULT_MODEL,
    getModel,
};
