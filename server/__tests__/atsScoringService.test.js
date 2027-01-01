const { calculateKeywordScore, calculateFormattingScore } = require('../services/atsScoringService');
const { filterGarbageTerms, containsTerm } = require('../utils/skillTerms');

describe('calculateKeywordScore()', () => {
    const matches = (keyword, resume) => calculateKeywordScore([keyword], resume).matchedKeywords.length === 1;

    it.each([
        ['Java', 'Built apps with JavaScript'],
        ['C', 'Wrote C++ and C# services'],
        ['Go', 'Used MongoDB and Google Cloud'],
        ['project management', 'Personal projects'],
    ])('should not match "%s" in "%s"', (keyword, resume) => {
        expect(matches(keyword, resume)).toBe(false);
    });

    it.each([
        ['Java', 'Java, Python'],
        ['C++', 'Languages: C++, Rust'],
        ['React.js', 'Built UIs in React'],
        ['Node', 'Node.js services'],
        ['REST API', 'Designed REST APIs'],
        ['CI/CD', 'Owned the CI-CD pipeline'],
        ['front-end', 'Front end developer'],
        ['containerization', 'Ran containers in production'],
        ['project management', 'Managed several projects'],
    ])('should match "%s" in "%s"', (keyword, resume) => {
        expect(matches(keyword, resume)).toBe(true);
    });

    it('should scale to 25 points and handle an empty list', () => {
        expect(calculateKeywordScore(['Java', 'Python'], 'Java and Python').score).toBe(25);
        expect(calculateKeywordScore([], 'anything').score).toBe(0);
    });
});

describe('calculateFormattingScore()', () => {
    it('should award the full 15 points to a well structured resume', () => {
        const resume = ['a@b.com', 'Skills', 'Java', 'Experience', '• Built an API', '• Led a team', 'Education'].join('\n');
        expect(calculateFormattingScore(resume).score).toBe(15);
    });

    it('should award nothing when no structure is found', () => {
        expect(calculateFormattingScore('just some words').score).toBe(0);
    });
});

describe('skill term helpers', () => {
    it('should drop artefacts but keep real skills', () => {
        expect(filterGarbageTerms(['FlateDecode', 'a3f2b1', '', null, 'x', 'C', 'R', 'Video Encoding']))
            .toEqual(['C', 'R', 'Video Encoding']);
    });

    it('should treat regex characters literally', () => {
        expect(containsTerm('We use nodeXjs', 'node.js')).toBe(false);
        expect(containsTerm('We use Node.js.', 'node.js')).toBe(true);
    });
});
