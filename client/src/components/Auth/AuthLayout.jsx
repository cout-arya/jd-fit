import { CircleAlert, Loader2 } from 'lucide-react';
import GoogleSignInButton from './GoogleSignInButton';

/** Labelled input with an icon. Extra props go to the <input>. */
export const AuthField = ({ label, icon: Icon, onChange, ...inputProps }) => (
    <label className="block space-y-1">
        <span className="block text-xs font-black text-zinc-900 uppercase tracking-widest ml-1">{label}</span>
        <span className="block relative group">
            <Icon className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 w-5 h-5 group-focus-within:text-lime-500 transition-colors" />
            <input
                {...inputProps}
                onChange={(e) => onChange(e.target.value)}
                className="w-full pl-12 pr-4 py-3 bg-zinc-50 border-2 border-zinc-200 rounded-2xl focus:ring-0 focus:border-zinc-900 transition-all text-zinc-900 font-medium placeholder:text-zinc-400 outline-none"
                required
            />
        </span>
    </label>
);

/** Page frame shared by Login and Signup: artwork, heading, Google button and form. */
const AuthLayout = ({ icon: Icon, title, subtitle, badge, error, loading, submitLabel, onSubmit, footer, children }) => (
    <div className="min-h-screen flex items-center justify-center bg-[#f3f6ec] p-4 font-body">
        <div className="w-full max-w-5xl bg-white rounded-[2.5rem] p-3 md:p-4 shadow-[12px_12px_0px_#18181b] border-4 border-zinc-900 flex flex-col md:flex-row overflow-hidden min-h-[600px]">

            {/* Left Side - Image */}
            <div className="hidden md:flex w-1/2 rounded-[2rem] overflow-hidden relative border-4 border-transparent p-1">
                <div className="absolute inset-0 bg-lime-400 mix-blend-multiply opacity-20 z-10 pointer-events-none rounded-[1.5rem]"></div>
                <img
                    src="/images/interview_illustration.webp"
                    alt="Job Interview"
                    width={640}
                    height={640}
                    loading="lazy"
                    className="w-full h-full object-cover rounded-[1.5rem]"
                />
                <div className="absolute bottom-10 left-10 z-20 bg-white border-[3px] border-zinc-900 rounded-xl p-4 shadow-[4px_4px_0px_#18181b] animate-float rotate-2">
                    <div className="flex items-center gap-3">
                        <div className="w-3 h-3 bg-lime-400 rounded-full animate-pulse"></div>
                        <span className="font-bold text-zinc-900 text-sm tracking-wide">{badge}</span>
                    </div>
                </div>
            </div>

            {/* Right Side - Form */}
            <div className="w-full md:w-1/2 flex flex-col justify-center px-8 md:px-14 py-10 relative bg-white rounded-[2rem]">
                <div className="text-center md:text-left mb-6">
                    <div className="w-12 h-12 mx-auto md:mx-0 bg-lime-400 rounded-xl border-2 border-zinc-900 shadow-[2px_2px_0px_#18181b] mb-4 flex items-center justify-center">
                        <Icon size={24} strokeWidth={2.5} className="text-zinc-900" />
                    </div>
                    <h2 className="text-4xl font-black text-zinc-900 mb-2 font-headline tracking-tighter">{title}</h2>
                    <p className="text-zinc-500 font-medium text-sm md:text-base">{subtitle}</p>
                </div>

                {error && (
                    <div role="alert" className="bg-rose-50 border-2 border-rose-200 text-rose-600 px-4 py-3 rounded-xl text-sm mb-6 font-bold flex items-center gap-2">
                        <CircleAlert size={18} className="shrink-0" />
                        {error}
                    </div>
                )}

                <GoogleSignInButton />

                <form onSubmit={onSubmit} className="space-y-4">
                    {children}
                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-zinc-900 hover:bg-zinc-800 text-white font-bold py-4 rounded-2xl transition-all flex items-center justify-center shadow-[0px_4px_0px_#4d4d4d] hover:-translate-y-1 border border-zinc-900"
                    >
                        {loading ? <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading" /> : submitLabel}
                    </button>
                </form>

                <p className="text-center text-zinc-500 text-sm mt-6 font-medium">{footer}</p>
            </div>
        </div>
    </div>
);

export default AuthLayout;
