const PDFDocument = require('pdfkit');
const { extractText } = require('../utils/textExtractor');

function createPdf(lines) {
    return new Promise((resolve) => {
        const doc = new PDFDocument();
        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        lines.forEach(line => doc.text(line));
        doc.end();
    });
}

beforeEach(() => {
});

describe('extractText()', () => {
    it('should keep skills, symbols, numbers and accents from a PDF', async () => {
        const lines = [
            'José Núñez - Phone: 9876543210',
            'Skills: C, C++, C#, R, HTML/CSS, CI/CD, TCP/IP',
            '• Led a team of 5 engineers on page design',
        ];
        const text = await extractText(await createPdf(lines), 'application/pdf');
        expect(text.split('\n')).toEqual(lines);
    });

    it('should read small PDFs whose buffer shares a memory pool', async () => {
        const pdf = await createPdf(['A very short but perfectly valid resume']);
        const pool = Buffer.alloc(pdf.length + 64);
        pdf.copy(pool, 64);

        const text = await extractText(pool.subarray(64), 'application/pdf');
        expect(text).toBe('A very short but perfectly valid resume');
    });

    it('should keep line breaks in plain text', async () => {
        const text = await extractText(Buffer.from('First line of text\r\nSecond   line\r\n\r\n\r\nLast'), 'text/plain');
        expect(text).toBe('First line of text\nSecond line\n\nLast');
    });

    it.each([
        ['an unsupported type', Buffer.from('some image bytes here'), 'image/png'],
        ['a corrupt PDF', Buffer.from('this is definitely not a pdf file'), 'application/pdf'],
        ['a file with no text', Buffer.from('   \n  '), 'text/plain'],
    ])('should reject %s with status 400', async (_label, buffer, mimetype) => {
        await expect(extractText(buffer, mimetype)).rejects.toMatchObject({ status: 400 });
    });
});
