import { Link, Outlet } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import LoadingScreen from './LoadingScreen';

/** Route guard for the tools that need both a resume and a job description. */
const RequireDocuments = () => {
    const { isReady, loadingSessions, tasks } = useSession();

    // Wait for the session and its saved results before deciding what to show.
    if (loadingSessions || tasks.restore?.loading) return <LoadingScreen className="py-20" />;
    if (isReady) return <Outlet />;

    return (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center border-[3px] border-dashed border-zinc-300 rounded-[2rem] bg-zinc-50">
            <div className="w-20 h-20 bg-zinc-200 border-2 border-zinc-900 shadow-[4px_4px_0px_#18181b] rounded-2xl flex items-center justify-center mb-6">
                <Upload size={36} className="text-zinc-600" strokeWidth={2} />
            </div>
            <h2 className="text-3xl font-black text-zinc-900 mb-3 uppercase tracking-tighter">Upload Documents First</h2>
            <p className="text-zinc-500 font-bold mb-8 max-w-md">
                Please upload both your resume and a job description on the Analyzer page before using this tool.
            </p>
            <Link
                to="/dashboard"
                className="px-8 py-4 bg-zinc-900 text-lime-400 border-[3px] border-zinc-900 rounded-xl font-black text-lg shadow-[6px_6px_0px_#a3e635] hover:-translate-y-1 hover:shadow-[8px_8px_0px_#a3e635] transition-all uppercase tracking-widest"
            >
                Go to Analyzer
            </Link>
        </div>
    );
};

export default RequireDocuments;
