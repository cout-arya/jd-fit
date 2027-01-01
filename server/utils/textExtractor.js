// Use direct path to avoid pdf-parse test file read on require
const pdf = require('pdf-parse/lib/pdf-parse.js');
const mammoth = require('mammoth');
const { logger } = require('./logger');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_PDF_PAGES = 50;
const MIN_TEXT_LENGTH = 20;

/**
 * Extract text from an uploaded document.
 * Failures carry `status: 400` because they mean the file itself is unusable.
 * @param {Buffer} buffer - The file buffer.
 * @param {string} mimetype - The mimetype of the file.
 * @returns {Promise<string>} - The extracted text.
 */
async function extractText(buffer, mimetype) {
    let text;
    try {
        if (mimetype === 'application/pdf') {
            text = await extractPdfText(buffer);
        } else if (mimetype === DOCX_MIME) {
            text = (await mammoth.extractRawText({ buffer })).value;
        } else if (mimetype === 'text/plain') {
            text = buffer.toString('utf-8');
        } else {
            throw new Error(`Unsupported file type: ${mimetype}`);
        }
    } catch (error) {
        logger.warn({ err: error }, 'Text extraction failed');
        throw unreadableFile('Could not read this file. Please upload a valid PDF, DOCX or TXT document.');
    }

    const cleaned = cleanText(text);
    if (cleaned.length < MIN_TEXT_LENGTH) {
        throw unreadableFile('No readable text found in this file. Scanned documents are not supported.');
    }
    return cleaned;
}

function unreadableFile(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

async function extractPdfText(buffer) {
    let parsed = '';
    try {
        // Small Buffers are views into Node's shared memory pool, which this
        // pdf.js version misreads ("bad XRef entry"). A Uint8Array copy is safe.
        parsed = (await pdf(new Uint8Array(buffer), { max: MAX_PDF_PAGES })).text;
        if (parsed.trim().length >= MIN_TEXT_LENGTH) return parsed;
    } catch (error) {
        const raw = extractRawPdfText(buffer);
        if (!looksLikeText(raw)) throw error;
        logger.warn({ err: error }, 'pdf-parse failed, used raw text extraction');
        return raw;
    }

    const raw = extractRawPdfText(buffer);
    return looksLikeText(raw) ? raw : parsed;
}

/**
 * Last-resort extraction: scan uncompressed PDF content for text operators.
 * This works for some PDFs where pdf-parse chokes on the XRef table.
 */
function extractRawPdfText(buffer) {
    const chunks = [];

    // Text lives between BT (Begin Text) and ET (End Text), either as
    // `(string) Tj` or as an array `[(str) -20 (ing)] TJ`.
    for (const [, block] of buffer.toString('utf-8').matchAll(/BT\s([\s\S]*?)ET/g)) {
        for (const [, single, array] of block.matchAll(/\(([^)]*)\)\s*Tj|\[([^\]]*)\]\s*TJ/g)) {
            if (single !== undefined) {
                chunks.push(unescapePdfString(single));
            } else {
                for (const [, part] of array.matchAll(/\(([^)]*)\)/g)) {
                    chunks.push(unescapePdfString(part));
                }
            }
        }
    }

    return chunks.filter(chunk => chunk.trim()).join(' ');
}

function unescapePdfString(value) {
    return value
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1');
}

/** Guard against raw extraction returning bytes from compressed streams. */
function looksLikeText(text) {
    if (text.length < MIN_TEXT_LENGTH) return false;
    const readable = text.match(/[\p{L}\p{N}\s]/gu) || [];
    return readable.length / text.length > 0.7;
}

/**
 * Normalise whitespace and drop control characters.
 * Words, symbols and line breaks are kept as they are: skills such as "C++"
 * or "CI/CD", accented names and bullet markers all matter downstream.
 */
function cleanText(text) {
    return text
        .replace(/\r\n?/g, '\n')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFD]/g, '')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/\n\s*\n/g, '\n\n') // Preserve paragraph breaks
        .trim();
}

module.exports = { extractText };
