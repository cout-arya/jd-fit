import { FileText } from 'lucide-react';
import ChatInterface from '../components/ChatInterface';
import FileUpload from '../components/FileUpload';
import { useSession } from '../context/SessionContext';

const STEPS = [
    <>Upload your formatted Resume.</>,
    <>Upload the Job Description file.</>,
    <>Navigate to <strong>ATS Score</strong>, <strong>Skill Gap</strong>, <strong>Suggestions</strong>, and more.</>,
    <>Ask the AI Assistant questions about your fit, missing skills, or interview prep.</>,
];

/** Upload documents and chat about them. */
const AnalyzerPage = () => {
    const { files, uploadDocument } = useSession();

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Left Sidebar: Uploads */}
            <div className="lg:col-span-4 flex flex-col gap-6">
                <div className="bg-white p-6 rounded-[2rem] border-[3px] border-zinc-900 shadow-[6px_6px_0px_#18181b]">
                    <h2 className="text-lg font-black text-zinc-900 uppercase tracking-tighter mb-5 flex items-center gap-3">
                        <span className="w-8 h-8 bg-lime-400 border-2 border-zinc-900 rounded-xl flex items-center justify-center">
                            <FileText size={16} className="text-zinc-900" strokeWidth={3} />
                        </span>
                        Upload Documents
                    </h2>

                    <div className="space-y-5">
                        <div className="space-y-2">
                            <p className="text-xs font-black text-zinc-500 uppercase tracking-widest">1. Resume (PDF/DOCX)</p>
                            <FileUpload
                                label="Upload Resume"
                                onUpload={file => uploadDocument(file, 'resume')}
                                acceptedFile={files.resume}
                            />
                        </div>

                        <div className="space-y-2">
                            <p className="text-xs font-black text-zinc-500 uppercase tracking-widest">2. Job Description (PDF/DOCX)</p>
                            <FileUpload
                                label="Upload Job Description"
                                onUpload={file => uploadDocument(file, 'jd')}
                                acceptedFile={files.jd}
                            />
                        </div>
                    </div>
                </div>

                <div className="bg-lime-50 p-6 rounded-[2rem] border-[3px] border-zinc-900 shadow-[6px_6px_0px_#18181b]">
                    <h3 className="font-black text-zinc-900 mb-3 uppercase tracking-wider text-sm flex items-center gap-2">
                        <span className="text-lg">💡</span> How to use
                    </h3>
                    <ul className="text-sm font-bold text-zinc-700 space-y-2.5">
                        {STEPS.map((step, index) => (
                            <li key={index} className="flex items-start gap-2">
                                <span className="text-lime-600 font-black mt-0.5">→</span>
                                <span>{step}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>

            {/* Right Area: Chat */}
            <div className="lg:col-span-8">
                <div className="h-[calc(100vh-10rem)] min-h-[600px]">
                    <ChatInterface />
                </div>
            </div>
        </div>
    );
};

export default AnalyzerPage;
