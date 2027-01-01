import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSession } from '../context/SessionContext';
import { downloadBlob } from '../utils/downloadBlob';

const DownloadReportButton = () => {
    const { api } = useAuth();
    const { sessionId, atsData, skillGapData, interviewData } = useSession();
    const [downloading, setDownloading] = useState(false);

    const handleDownload = async () => {
        setDownloading(true);
        try {
            const { data } = await api.post('/api/report/generate', {
                sessionId,
                atsScore: atsData,
                skillGap: skillGapData,
                interviewPrep: interviewData,
            }, { responseType: 'blob' });
            downloadBlob(data, 'analysis-report.pdf');
        } catch (error) {
            console.error('Report download failed:', error);
            alert('Failed to download the report. Please try again.');
        } finally {
            setDownloading(false);
        }
    };

    return (
        <button
            onClick={handleDownload}
            disabled={downloading}
            className="flex items-center gap-2 px-5 py-2.5 border-[3px] border-zinc-900 text-zinc-900 bg-white rounded-xl text-sm font-black shadow-[4px_4px_0px_#18181b] hover:-translate-y-1 transition-all uppercase tracking-widest disabled:opacity-50"
        >
            {downloading ? <Loader2 size={16} className="animate-spin" strokeWidth={3} /> : <Download size={16} strokeWidth={3} />}
            Download Report
        </button>
    );
};

export default DownloadReportButton;
