import { useState } from 'react';
import { motion } from 'framer-motion';
import { FileSignature, Download, RefreshCw, Loader2, Send, FileText } from 'lucide-react';
import Banner from '../components/Banner';
import { useAuth } from '../context/AuthContext';
import { useSession } from '../context/SessionContext';
import { downloadBlob } from '../utils/downloadBlob';

const MAX_NOTES_LENGTH = 300;

const tones = [
    { value: 'formal', label: 'Formal', emoji: '🎩', desc: 'Polished & professional' },
    { value: 'confident', label: 'Confident', emoji: '💪', desc: 'Direct & assertive' },
    { value: 'concise', label: 'Concise', emoji: '⚡', desc: 'Under 200 words' }
];

const CoverLetterPage = () => {
    const { coverLetter, setCoverLetter, runCoverLetter, tasks } = useSession();
    const { api } = useAuth();

    const [tone, setTone] = useState('formal');
    const [personalNotes, setPersonalNotes] = useState('');
    const [companyName, setCompanyName] = useState('');
    const [jobTitle, setJobTitle] = useState('');
    const [downloadError, setDownloadError] = useState(null);

    const generating = tasks.coverLetter?.loading;
    const error = downloadError || tasks.coverLetter?.error;
    const filename = `cover-letter-${(companyName.trim() || 'draft').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`;

    const handleGenerate = () => {
        setDownloadError(null);
        runCoverLetter({ companyName, jobTitle, tone, personalNotes });
    };

    const handleDownloadTxt = () => {
        downloadBlob(new Blob([coverLetter], { type: 'text/plain' }), `${filename}.txt`);
    };

    const handleDownloadPdf = async () => {
        setDownloadError(null);
        try {
            const { data } = await api.post(
                '/api/cover-letter/download-pdf',
                { text: coverLetter, companyName, jobTitle },
                { responseType: 'blob' }
            );
            downloadBlob(data, `${filename}.pdf`);
        } catch (err) {
            console.error('PDF download failed:', err);
            setDownloadError('Failed to download PDF. Please try again.');
        }
    };

    return (
        <div className="max-w-3xl mx-auto space-y-8">
            {/* Header */}
            <div className="flex items-center gap-4">
                <div className="w-14 h-14 shrink-0 bg-lime-400 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl flex items-center justify-center">
                    <FileSignature size={28} className="text-zinc-900" strokeWidth={2.5} />
                </div>
                <div>
                    <h1 className="text-3xl font-black text-zinc-900 uppercase tracking-tighter">Cover Letter Generator</h1>
                    <p className="text-sm font-bold text-zinc-500">AI-crafted, tailored to this specific JD</p>
                </div>
            </div>

            {/* Configuration */}
            <div className="bg-white rounded-[2rem] border-[3px] border-zinc-900 shadow-[8px_8px_0px_#18181b] p-8 space-y-7">
                {/* Company + Job Title */}
                <div className="grid sm:grid-cols-2 gap-5">
                    <div>
                        <label htmlFor="company-name" className="text-xs font-black text-zinc-500 mb-2 block uppercase tracking-widest">Company Name</label>
                        <input
                            id="company-name"
                            type="text"
                            value={companyName}
                            onChange={e => setCompanyName(e.target.value)}
                            placeholder="e.g., Google"
                            className="w-full px-4 py-3 border-[3px] border-zinc-900 rounded-xl text-sm font-bold focus:outline-none focus:shadow-[4px_4px_0px_#18181b] transition-all bg-zinc-50 placeholder-zinc-400"
                        />
                    </div>
                    <div>
                        <label htmlFor="job-title" className="text-xs font-black text-zinc-500 mb-2 block uppercase tracking-widest">Job Title</label>
                        <input
                            id="job-title"
                            type="text"
                            value={jobTitle}
                            onChange={e => setJobTitle(e.target.value)}
                            placeholder="e.g., Senior Software Engineer"
                            className="w-full px-4 py-3 border-[3px] border-zinc-900 rounded-xl text-sm font-bold focus:outline-none focus:shadow-[4px_4px_0px_#18181b] transition-all bg-zinc-50 placeholder-zinc-400"
                        />
                    </div>
                </div>

                {/* Tone Selector */}
                <div>
                    <p className="text-xs font-black text-zinc-500 mb-3 uppercase tracking-widest">Tone</p>
                    <div className="flex flex-col sm:flex-row gap-4">
                        {tones.map(t => (
                            <button
                                key={t.value}
                                onClick={() => setTone(t.value)}
                                className={`flex-1 p-4 rounded-2xl border-[3px] transition-all text-center ${tone === t.value
                                    ? 'border-zinc-900 bg-lime-400 shadow-[4px_4px_0px_#18181b] -translate-y-1'
                                    : 'border-zinc-200 hover:border-zinc-900 bg-white hover:shadow-[2px_2px_0px_#18181b]'
                                    }`}
                            >
                                <span className="text-2xl">{t.emoji}</span>
                                <p className={`text-sm font-black mt-2 uppercase tracking-wider ${tone === t.value ? 'text-zinc-900' : 'text-zinc-700'}`}>
                                    {t.label}
                                </p>
                                <p className="text-xs font-bold text-zinc-500 mt-1">{t.desc}</p>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Personal Notes */}
                <div>
                    <div className="flex justify-between items-center mb-2">
                        <label htmlFor="personal-notes" className="text-xs font-black text-zinc-500 uppercase tracking-widest">Anything specific to highlight?</label>
                        <span className={`text-xs font-bold ${personalNotes.length > 280 ? 'text-rose-500' : 'text-zinc-400'}`}>
                            {personalNotes.length}/{MAX_NOTES_LENGTH}
                        </span>
                    </div>
                    <textarea
                        id="personal-notes"
                        value={personalNotes}
                        onChange={e => setPersonalNotes(e.target.value)}
                        maxLength={MAX_NOTES_LENGTH}
                        placeholder="e.g., I'm passionate about their recent AI product launch..."
                        rows={3}
                        className="w-full px-4 py-3 border-[3px] border-zinc-900 rounded-xl text-sm font-bold focus:outline-none focus:shadow-[4px_4px_0px_#18181b] transition-all bg-zinc-50 resize-none placeholder-zinc-400"
                    />
                </div>

                {/* Generate Button */}
                <button
                    onClick={handleGenerate}
                    disabled={generating}
                    className="w-full py-4 bg-zinc-900 text-lime-400 rounded-xl font-black text-lg border-[3px] border-zinc-900 shadow-[6px_6px_0px_#a3e635] hover:-translate-y-1 hover:shadow-[8px_8px_0px_#a3e635] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:shadow-none flex items-center justify-center gap-3 uppercase tracking-widest"
                >
                    {generating ? (
                        <><Loader2 size={22} className="animate-spin" strokeWidth={3} /> Generating...</>
                    ) : coverLetter ? (
                        <><RefreshCw size={22} strokeWidth={3} /> Regenerate</>
                    ) : (
                        <><Send size={22} strokeWidth={3} /> Generate Cover Letter</>
                    )}
                </button>
            </div>

            {/* Error */}
            {error && <Banner>{error}</Banner>}

            {/* Output */}
            {(coverLetter || generating) && (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white rounded-[2rem] border-[3px] border-zinc-900 shadow-[8px_8px_0px_#18181b] p-8"
                >
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                        <h2 className="text-2xl font-black text-zinc-900 uppercase tracking-tighter">Your Cover Letter</h2>
                        {coverLetter && !generating && (
                            <div className="flex gap-3">
                                <button
                                    onClick={handleDownloadTxt}
                                    className="flex items-center gap-2 text-sm font-black px-4 py-2 bg-white text-zinc-900 rounded-xl border-2 border-zinc-900 shadow-[2px_2px_0px_#18181b] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_#18181b] transition-all uppercase tracking-widest"
                                >
                                    <Download size={16} strokeWidth={3} /> TXT
                                </button>
                                <button
                                    onClick={handleDownloadPdf}
                                    className="flex items-center gap-2 text-sm font-black px-4 py-2 bg-zinc-900 text-lime-400 rounded-xl border-2 border-zinc-900 shadow-[2px_2px_0px_#a3e635] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_#a3e635] transition-all uppercase tracking-widest"
                                >
                                    <FileText size={16} strokeWidth={3} /> PDF
                                </button>
                            </div>
                        )}
                    </div>

                    {generating && !coverLetter && (
                        <div className="flex items-center gap-3 font-black text-zinc-900 p-4 bg-lime-400 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl mb-6 w-fit uppercase tracking-widest text-sm">
                            <Loader2 size={20} className="animate-spin" strokeWidth={3} />
                            <span>Writing your cover letter...</span>
                        </div>
                    )}

                    <textarea
                        aria-label="Your cover letter"
                        value={coverLetter}
                        onChange={e => setCoverLetter(e.target.value)}
                        readOnly={generating}
                        rows={16}
                        className="w-full px-5 py-4 border-[3px] border-zinc-900 rounded-2xl text-sm font-semibold leading-relaxed focus:outline-none focus:shadow-[4px_4px_0px_#18181b] transition-all resize-y bg-zinc-50 text-zinc-900"
                    />
                </motion.div>
            )}
        </div>
    );
};

export default CoverLetterPage;
