const LoadingScreen = ({ className = 'min-h-screen bg-[#f3f6ec]' }) => (
    <div className={`flex items-center justify-center ${className}`} role="status" aria-label="Loading">
        <div className="w-14 h-14 border-[4px] border-zinc-900 border-t-lime-400 rounded-full animate-spin shadow-[4px_4px_0px_#18181b]" />
    </div>
);

export default LoadingScreen;
