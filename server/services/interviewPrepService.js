const { chatCompletionJson } = require('../utils/llmClient');
const { LIMITS, clampText } = require('../utils/llmInput');
const { logger } = require('../utils/logger');

/**
 * Interview Preparation Service
 * Generates likely interview questions with suggested answer strategies
 * based on the candidate's resume and target job description.
 */

const FALLBACK_QUESTIONS = [
    {
        question: 'Tell me about yourself and your relevant experience for this role.',
        type: 'Behavioral',
        difficulty: 'Easy',
        suggestedAnswer: 'Walk through your career chronologically, emphasizing experiences that match the job description requirements.'
    },
    {
        question: 'Describe a challenging technical problem you solved recently.',
        type: 'Technical',
        difficulty: 'Medium',
        suggestedAnswer: 'Pick a specific project from your resume. Describe the problem, your approach, and the measurable outcome.'
    },
    {
        question: 'How do you handle tight deadlines and competing priorities?',
        type: 'Situational',
        difficulty: 'Medium',
        suggestedAnswer: 'Use a specific example from your work experience. Describe how you prioritized tasks and communicated with stakeholders.'
    },
    {
        question: 'Where do you see yourself in 3 years?',
        type: 'Behavioral',
        difficulty: 'Easy',
        suggestedAnswer: 'Align your growth goals with the career path this role offers. Show enthusiasm for deepening expertise in the relevant domain.'
    }
];

/**
 * Generate interview questions using LLM.
 * `degraded: true` means the LLM failed and generic questions were returned,
 * so callers should not cache the result.
 * @param {string} resumeText - Resume text content.
 * @param {string} jdText - Job description text content.
 * @returns {Promise<{questions: Array, degraded: boolean}>}
 */
async function generateInterviewQuestions(resumeText, jdText) {
    try {
        const questions = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are an expert technical interviewer. Given a resume and job description, generate exactly 8 interview questions the candidate is likely to face.

For each question:
- Classify it: Behavioral / Technical / Situational / Role-specific
- Write a suggested answer strategy drawn ONLY from the candidate's resume (2-4 sentences)
- Rate difficulty: Easy / Medium / Hard

Respond ONLY in this JSON format, no markdown, no explanations:
[
  {
    "question": "string",
    "type": "Behavioral | Technical | Situational | Role-specific",
    "difficulty": "Easy | Medium | Hard",
    "suggestedAnswer": "string"
  }
]`
                },
                {
                    role: 'user',
                    content: `Resume:\n${clampText(resumeText, LIMITS.resume)}\n\nJob Description:\n${clampText(jdText, LIMITS.jd)}\n\nGenerate 8 interview questions.`
                }
            ],
            temperature: 0.4,
            // 8 questions with strategies do not reliably fit in the default limit.
            maxTokens: 2500
        });
        if (!Array.isArray(questions) || questions.length === 0) {
            throw new Error('The AI returned no questions');
        }
        return { questions, degraded: false };
    } catch (error) {
        logger.error({ err: error }, 'Interview question generation error');
        return { questions: FALLBACK_QUESTIONS, degraded: true };
    }
}

module.exports = { generateInterviewQuestions };
