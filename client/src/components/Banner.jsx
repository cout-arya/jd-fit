const TONES = {
    error: { box: 'bg-rose-50 border-rose-500 shadow-[4px_4px_0px_#f43f5e] text-rose-700', button: 'bg-rose-500 text-white' },
    warning: { box: 'bg-amber-50 border-amber-500 shadow-[4px_4px_0px_#f59e0b] text-amber-800', button: 'bg-amber-400 text-zinc-900' },
};

/** Inline message with an optional retry button. */
const Banner = ({ tone = 'error', onRetry, children }) => (
    <div
        role={tone === 'error' ? 'alert' : 'status'}
        className={`p-5 border-[3px] rounded-2xl font-bold flex items-center justify-between gap-4 ${TONES[tone].box}`}
    >
        <span>{children}</span>
        {onRetry && (
            <button
                onClick={onRetry}
                className={`px-4 py-2 border-2 border-zinc-900 rounded-xl text-xs font-black uppercase tracking-widest shrink-0 ${TONES[tone].button}`}
            >
                Retry
            </button>
        )}
    </div>
);

/** Shown with results the server estimated because the AI was unavailable. */
export const DegradedNotice = ({ onRetry }) => (
    <Banner tone="warning" onRetry={onRetry}>
        The AI service was unavailable, so this is only a rough estimate.
    </Banner>
);

export default Banner;
