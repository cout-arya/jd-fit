const mongoose = require('mongoose');

const UNUSED_LIFETIME_SECONDS = 30 * 24 * 60 * 60; // 30 days

/**
 * Searchable chunks of one uploaded document, used by the chat.
 * Can be rebuilt from the text in the session at any time, so MongoDB removes
 * entries that were not used for a while.
 */
const documentIndexSchema = new mongoose.Schema({
    docId: { type: String, required: true, unique: true },
    type: { type: String, enum: ['resume', 'jd', 'unknown'] },
    chunks: [{
        _id: false,
        text: String,
        embedding: Buffer, // Float32 values, a third of the size of an array of numbers
    }],
    lastUsedAt: { type: Date, default: Date.now, expires: UNUSED_LIFETIME_SECONDS },
});

module.exports = mongoose.model('DocumentIndex', documentIndexSchema);
