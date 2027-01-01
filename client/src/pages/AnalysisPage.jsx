import { useEffect } from 'react';
import { useSession } from '../context/SessionContext';
import Banner, { DegradedNotice } from '../components/Banner';
import DownloadReportButton from '../components/DownloadReportButton';
import ATSScoreCard from '../components/ATSScoreCard';
import SkillGapDashboard from '../components/SkillGapDashboard';

/** Load one half of the analysis on first visit and show its result. */
const AnalysisPage = ({ taskName, data, Card, width }) => {
    const { tasks, runAnalysis } = useSession();
    const task = tasks[taskName];

    useEffect(() => {
        if (!data && !task) runAnalysis();
    }, [data, task, runAnalysis]);

    const loading = task?.loading || (!data && !task?.error);

    return (
        <div className={`${width} mx-auto space-y-6`}>
            {data && !loading && (
                <div className="flex justify-end">
                    <DownloadReportButton />
                </div>
            )}
            {task?.error && <Banner onRetry={runAnalysis}>{task.error}</Banner>}
            {data?.degraded && !loading && <DegradedNotice onRetry={runAnalysis} />}
            <Card data={data} loading={loading} />
        </div>
    );
};

export const ATSScorePage = () => (
    <AnalysisPage taskName="ats" data={useSession().atsData} Card={ATSScoreCard} width="max-w-2xl" />
);

export const SkillGapPage = () => (
    <AnalysisPage taskName="skillGap" data={useSession().skillGapData} Card={SkillGapDashboard} width="max-w-3xl" />
);
