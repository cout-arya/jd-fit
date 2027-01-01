const DocumentIndex = require('../models/DocumentIndex');
const { createEmbeddings } = require('./llmClient');

/**
 * Semantic search over uploaded documents.
 *
 * Documents are indexed when they are first searched, not on upload: most of
 * the app works on the plain text, and uploads keep working while the AI
 * service is down. The index lives in MongoDB, so servers hold no state.
 */

const CHUNK_MAX_CHARS = 500;
const MAX_CHUNKS = 400; // about 200,000 characters

/**
 * Split long text into retrieval chunks.
 * Paragraphs are kept together when possible; oversized paragraphs
 * (common for PDFs that were extracted as a single block) are split by
 * words so no chunk exceeds `maxChars`.
 */
function chunkText(text, maxChars = CHUNK_MAX_CHARS) {
    const pieces = text
        .split(/\n\n+/)
        .map(paragraph => paragraph.trim())
        .filter(Boolean)
        .flatMap(paragraph => splitLongParagraph(paragraph, maxChars));

    const chunks = [];
    let current = '';
    for (const piece of pieces) {
        const candidate = current ? `${current}\n\n${piece}` : piece;
        if (current && candidate.length > maxChars) {
            chunks.push(current);
            current = piece;
        } else {
            current = candidate;
        }
    }
    if (current) chunks.push(current);
    return chunks;
}

/**
 * Split a paragraph into word-aligned pieces no longer than `maxChars`.
 */
function splitLongParagraph(paragraph, maxChars) {
    if (paragraph.length <= maxChars) return [paragraph];

    const pieces = [];
    let current = '';

    for (const word of paragraph.split(/\s+/)) {
        const candidate = current ? `${current} ${word}` : word;
        if (candidate.length > maxChars && current) {
            pieces.push(current);
            current = word;
        } else {
            current = candidate;
        }
    }
    if (current) pieces.push(current);
    return pieces;
}

function toBuffer(embedding) {
    return Buffer.from(new Float32Array(embedding).buffer);
}

function fromBuffer(buffer) {
    // Copied, because a Float32Array needs memory aligned to 4 bytes.
    return new Float32Array(new Uint8Array(buffer).buffer);
}

async function indexDocument({ docId, type, text }) {
    const chunks = chunkText(text).slice(0, MAX_CHUNKS);
    const embeddings = await createEmbeddings(chunks);
    const entry = {
        docId,
        type,
        chunks: chunks.map((chunk, i) => ({ text: chunk, embedding: toBuffer(embeddings[i]) })),
        lastUsedAt: new Date(),
    };
    await DocumentIndex.replaceOne({ docId }, entry, { upsert: true });
    return entry;
}

/** Load the index entries of the given files, creating the missing ones. */
async function loadIndex(files) {
    const docIds = files.map(file => file.docId);
    const existing = await DocumentIndex.find({ docId: { $in: docIds } });
    await DocumentIndex.updateMany({ docId: { $in: docIds } }, { lastUsedAt: new Date() });

    const missing = files.filter(file => file.text && !existing.some(entry => entry.docId === file.docId));
    return [...existing, ...await Promise.all(missing.map(indexDocument))];
}

/**
 * Return the `k` chunks most similar to the query.
 * @param {string} query
 * @param {Array<{docId: string, type: string, text: string}>} files - Documents to search
 * @returns {Promise<Array<{text: string, docType: string, score: number}>>}
 */
async function search(query, files, k = 3) {
    const [index, [queryEmbedding]] = await Promise.all([loadIndex(files), createEmbeddings([query])]);

    return index
        .flatMap(({ type, chunks }) => chunks.map(chunk => ({
            text: chunk.text,
            docType: type,
            score: cosineSimilarity(fromBuffer(chunk.embedding), queryEmbedding),
        })))
        .sort((a, b) => b.score - a.score)
        .slice(0, k);
}

/**
 * Remove documents from the index.
 * Used when a session is deleted or a file is replaced.
 * @param {string[]} docIds
 */
async function removeDocuments(docIds) {
    await DocumentIndex.deleteMany({ docId: { $in: docIds } });
}

function cosineSimilarity(vecA, vecB) {
    const dotProduct = vecA.reduce((sum, a, i) => sum + a * vecB[i], 0);
    const magA = Math.sqrt(vecA.reduce((sum, a) => sum + a * a, 0));
    const magB = Math.sqrt(vecB.reduce((sum, b) => sum + b * b, 0));
    if (magA === 0 || magB === 0) return 0;
    return dotProduct / (magA * magB);
}

module.exports = { search, removeDocuments, cosineSimilarity };
