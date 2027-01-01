const Session = require('../models/Session');
const { getSessionCache, setSessionCache } = require('../utils/sessionCache');

/**
 * Shared session access. Every route that takes a session ID from a request
 * must go through these helpers so ownership is always verified.
 */

/**
 * Load a session if it belongs to the user.
 * @returns {Promise<Object|null>} Mongoose document, or null if missing or not owned
 */
async function getOwnedSession(sessionId, userId) {
    // JSON bodies can contain objects; never pass one into a query.
    if (typeof sessionId !== 'string') return null;
    const session = await Session.findOne({ sessionId });
    if (!session || session.userId.toString() !== userId.toString()) return null;
    return session;
}

/**
 * Retrieve the resume and JD text for a session the user owns.
 * Cache hierarchy: Redis session cache → MongoDB
 * @returns {Promise<{resumeText: string|null, jdText: string|null, docIds: string[]}|null>}
 */
async function getSessionTexts(sessionId, userId) {
    if (typeof sessionId !== 'string') return null;

    const cached = await getSessionCache(sessionId);
    if (cached) {
        return cached.userId === userId.toString() ? pickTexts(cached.files) : null;
    }

    const session = await getOwnedSession(sessionId, userId);
    if (!session) return null;

    // Backfill Redis for subsequent calls
    await setSessionCache(sessionId, session);
    return pickTexts(session.files);
}

function pickTexts(files) {
    // Newest first: sessions created before uploads replaced each other can hold
    // several files of one type.
    const textOf = type => files.findLast(file => file.type === type && file.text)?.text || null;
    return {
        resumeText: textOf('resume'),
        jdText: textOf('jd'),
        docIds: files.map(file => file.docId),
    };
}

/**
 * Save generated results, but only if the session still has the documents they
 * were generated from. A file replaced while the LLM was running would
 * otherwise get the old file's results.
 * @returns {Promise<boolean>} Whether the results were saved
 */
async function saveResults(sessionId, docIds, fields) {
    const { matchedCount } = await Session.updateOne(
        { sessionId, 'files.docId': { $all: docIds } },
        { $set: { ...fields, lastActiveAt: new Date() } }
    );
    return matchedCount > 0;
}

module.exports = { getOwnedSession, getSessionTexts, saveResults };
