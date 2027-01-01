const { fallbackCategorization } = require('../services/skillGapService');

describe('fallbackCategorization()', () => {
    it('should not treat JavaScript as a partial match for Java', () => {
        const result = fallbackCategorization(['java', 'react native', 'react', 'go'], ['javascript', 'React', 'mongodb']);
        expect(result).toEqual({
            matched: ['react'],
            partial: [{ jdSkill: 'react native', resumeSkill: 'React' }],
            missing: ['java', 'go'],
        });
    });
});
