/**
 * PDFKit's built-in fonts only cover the WinAnsi character set. Anything else
 * (✓, →, emoji, narrow spaces) is drawn as unrelated characters, so map the
 * common symbols and drop the rest before writing text to a PDF.
 */

const REPLACEMENTS = [
    [/[\u2010\u2011\u2212]/g, '-'],             // hyphens, minus
    [/[\u2000-\u200A\u202F\u205F]/g, ' '],      // typographic spaces
    [/\u2192/g, '->'],
    [/\u2264/g, '<='],
    [/\u2265/g, '>='],
    [/[\u25AA\u25CF\u25E6\u2023\u2043]/g, '•'], // bullet variants
];

const UNSUPPORTED = /[^\t\n\r\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu;

function toPdfText(value) {
    let text = String(value ?? '').normalize('NFC');
    for (const [pattern, replacement] of REPLACEMENTS) {
        text = text.replace(pattern, replacement);
    }
    // Keep a visible marker for letters from other scripts; drop emoji silently.
    return text.replace(UNSUPPORTED, char => (/\p{L}/u.test(char) ? '?' : ''));
}

module.exports = { toPdfText };
