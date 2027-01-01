import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, CheckCircle2, Copy, Lightbulb, Loader2, Pencil } from 'lucide-react';
import Banner from '../components/Banner';
import { useSession } from '../context/SessionContext';

const confidenceColors = {
    high: 'bg-lime-400',
    medium: 'bg-amber-400',
    low: 'bg-rose-400'
};

const categoryLabels = {
    quantification: '📊 Quantification',
    keywords: '🔑 Keywords',
    impact: '💥 Impact',
    clarity: '✏️ Clarity',
    relevance: '🎯 Relevance'
};

const SuggestionsPage = () => {
    const { suggestions, tasks, runSuggestions, acceptSuggestion } = useSession();
    const [copiedId, setCopiedId] = useState(null);

    const handleCopy = async ({ id, rewrittenBullet }) => {
        try {
            await navigator.clipboard.writeText(rewrittenBullet);
        } catch (error) {
            console.error('Failed to copy suggestion:', error);
            return;
        }
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
        acceptSuggestion(id);
    };

    if (tasks.suggestions?.loading) {
        return (
            <div className="space-y-6">
                <div className="flex items-center gap-3 text-zinc-900 mb-8 p-4 bg-lime-400 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl w-fit font-black uppercase tracking-widest text-sm">
                    <Loader2 size={24} className="animate-spin" strokeWidth={3} />
                    <span>Analyzing your resume...</span>
                </div>
                {[1, 2, 3].map(i => (
                    <div key={i} className="animate-pulse bg-zinc-100 rounded-[2rem] h-40 border-[3px] border-zinc-200" />
                ))}
            </div>
        );
    }

    const errorBanner = tasks.suggestions?.error && (
        <Banner onRetry={runSuggestions}>{tasks.suggestions.error}</Banner>
    );

    // Nothing generated yet
    if (!suggestions) {
        return errorBanner || (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center border-[3px] border-zinc-900 rounded-[2rem] shadow-[8px_8px_0px_#18181b] bg-white">
                <div className="w-16 h-16 bg-lime-400 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl flex items-center justify-center mb-6">
                    <Lightbulb size={32} className="text-zinc-900" strokeWidth={2.5} />
                </div>
                <p className="text-2xl font-black text-zinc-900 mb-3 uppercase tracking-tighter">AI-Powered Bullet Improvements</p>
                <p className="text-sm font-bold text-zinc-500 mb-8 max-w-md">
                    Get targeted suggestions to strengthen your resume bullets against this specific job description.
                </p>
                <button
                    onClick={runSuggestions}
                    className="px-8 py-4 bg-zinc-900 text-lime-400 rounded-xl font-black text-lg border-[3px] border-zinc-900 shadow-[6px_6px_0px_#a3e635] hover:-translate-y-1 hover:shadow-[8px_8px_0px_#a3e635] transition-all uppercase tracking-widest"
                >
                    Generate
                </button>
            </div>
        );
    }

    // Empty results
    if (suggestions.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-16 border-[3px] border-zinc-900 bg-lime-50 rounded-[2rem] shadow-[8px_8px_0px_#18181b]">
                <div className="w-16 h-16 bg-lime-400 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl flex items-center justify-center mb-6">
                    <CheckCircle2 size={32} className="text-zinc-900" strokeWidth={3} />
                </div>
                <p className="text-2xl font-black text-zinc-900 uppercase tracking-tighter">Your resume looks strong!</p>
                <p className="text-sm font-bold text-zinc-600 mt-2">No significant improvements were identified for this JD.</p>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            {errorBanner}

            <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm font-bold text-zinc-600">
                    Fill in anything in [brackets], and check that each line is true before you use it.
                </p>
                <button
                    onClick={runSuggestions}
                    className="px-6 py-3 text-sm text-zinc-900 bg-white border-[3px] border-zinc-900 font-black rounded-xl shadow-[4px_4px_0px_#18181b] hover:-translate-y-1 transition-all uppercase tracking-widest flex items-center gap-2"
                >
                    ↻ Regenerate
                </button>
            </div>

            {/* Suggestion Cards */}
            <AnimatePresence mode="popLayout">
                {suggestions.map(suggestion => {
                    const color = confidenceColors[suggestion.confidence];
                    return (
                        <motion.div
                            key={suggestion.id}
                            layout
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, x: -200, transition: { duration: 0.3 } }}
                            className="bg-white rounded-[2rem] border-[3px] border-zinc-900 shadow-[8px_8px_0px_#18181b] p-8 relative overflow-hidden"
                        >
                            <div className={`absolute top-0 left-0 bottom-0 w-4 ${color} border-r-[3px] border-zinc-900`} />

                            <div className="ml-4">
                                {/* Header */}
                                <div className="flex items-center flex-wrap gap-3 mb-6">
                                    <span className={`text-xs font-black px-3 py-1.5 rounded-lg shadow-[2px_2px_0px_#18181b] uppercase tracking-widest ${color} text-zinc-900 border-2 border-zinc-900`}>
                                        {suggestion.confidence}
                                    </span>
                                    <span className="text-xs font-bold text-zinc-500 uppercase tracking-widest border-2 border-zinc-200 px-3 py-1.5 rounded-lg">
                                        {categoryLabels[suggestion.category] || suggestion.category}
                                    </span>
                                    {suggestion.accepted && (
                                        <span className="flex items-center gap-1 text-xs font-black text-lime-700 uppercase tracking-widest">
                                            <Check size={14} strokeWidth={3} /> Copied
                                        </span>
                                    )}
                                </div>

                                {/* Original bullet */}
                                <div className="mb-6">
                                    <p className="text-xs font-black text-zinc-500 mb-2 uppercase tracking-widest">Original</p>
                                    <p className="text-sm font-semibold text-zinc-500 bg-zinc-50 p-4 rounded-2xl border-2 border-zinc-200 border-dashed line-through decoration-zinc-400">
                                        "{suggestion.originalBullet}"
                                    </p>
                                </div>

                                {/* Reason */}
                                <div className="flex items-start gap-3 bg-white border-2 border-zinc-900 p-4 rounded-xl mb-6 shadow-[4px_4px_0px_#18181b] -translate-y-2 translate-x-2 w-[calc(100%-8px)]">
                                    <Lightbulb size={20} className="text-zinc-900 shrink-0 mt-0.5" strokeWidth={2.5} />
                                    <p className="text-sm font-bold text-zinc-900">
                                        {suggestion.reason}
                                    </p>
                                </div>

                                {/* Rewritten bullet */}
                                <div className="mb-8">
                                    <p className="text-xs font-black text-zinc-500 mb-2 uppercase tracking-widest flex items-center gap-2">
                                        <span className="w-5 h-5 bg-lime-400 rounded-md border-[1.5px] border-zinc-900 flex items-center justify-center">
                                            <Pencil size={11} className="text-zinc-900" strokeWidth={3} />
                                        </span>
                                        Suggested Rewrite
                                    </p>
                                    <p className="text-base text-zinc-900 bg-lime-50 p-5 rounded-2xl border-[3px] border-zinc-900 font-bold shadow-[4px_4px_0px_#18181b]">
                                        {suggestion.rewrittenBullet}
                                    </p>
                                </div>

                                {/* Actions */}
                                <div className="flex items-center gap-3 mt-4">
                                    <button
                                        onClick={() => handleCopy(suggestion)}
                                        className={`flex items-center gap-2 text-sm font-black px-6 py-3 border-[3px] border-zinc-900 rounded-xl transition-all uppercase tracking-widest shadow-[4px_4px_0px_#18181b] hover:-translate-y-1 hover:shadow-[6px_6px_0px_#18181b] ${copiedId === suggestion.id ? 'bg-lime-400 text-zinc-900' : 'bg-zinc-900 text-white'}`}
                                    >
                                        {copiedId === suggestion.id ? (
                                            <><Check size={18} strokeWidth={3} /> Copied!</>
                                        ) : (
                                            <><Copy size={18} strokeWidth={2.5} /> Copy</>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    );
                })}
            </AnimatePresence>
        </div>
    );
};

export default SuggestionsPage;
