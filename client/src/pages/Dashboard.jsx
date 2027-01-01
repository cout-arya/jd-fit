import { Navigate, Route, Routes } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import RequireDocuments from '../components/RequireDocuments';
import { SessionProvider } from '../context/SessionContext';
import { ATSScorePage, SkillGapPage } from './AnalysisPage';
import AnalyzerPage from './AnalyzerPage';
import CoverLetterPage from './CoverLetterPage';
import InterviewPrepPage from './InterviewPrepPage';
import SuggestionsPage from './SuggestionsPage';

/** Everything behind the login. Loaded separately from the landing page. */
const Dashboard = () => (
    <SessionProvider>
        <DashboardLayout>
            <Routes>
                <Route index element={<AnalyzerPage />} />
                <Route element={<RequireDocuments />}>
                    <Route path="ats-score" element={<ATSScorePage />} />
                    <Route path="skill-gap" element={<SkillGapPage />} />
                    <Route path="interview-prep" element={<InterviewPrepPage />} />
                    <Route path="suggestions" element={<SuggestionsPage />} />
                    <Route path="cover-letter" element={<CoverLetterPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
        </DashboardLayout>
    </SessionProvider>
);

export default Dashboard;
