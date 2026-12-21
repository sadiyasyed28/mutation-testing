import { useEffect, useState } from 'react';
import { ExecutionEvidencePage } from './components/ExecutionEvidencePage';
import { MorningReportPage } from './components/MorningReportPage';
import { NewPatrolPage } from './components/NewPatrolPage';
import { DEV_EXECUTION_EVIDENCE_FIXTURE } from './services/evidenceDevFixtures';
import { DEV_MORNING_REPORT_FIXTURE } from './services/reportDevFixtures';

type ActiveRoute = 'new-patrol' | 'report' | 'evidence';

function getRouteFromHash(): ActiveRoute {
  if (typeof window === 'undefined') return 'new-patrol';
  const hash = window.location.hash.toLowerCase();
  if (hash.includes('/evidence') || hash.startsWith('#/evidence')) {
    return 'evidence';
  }
  if (hash.startsWith('#/report') || hash.startsWith('#/runs/')) {
    return 'report';
  }
  return 'new-patrol';
}

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>(getRouteFromHash);

  useEffect(() => {
    const onHashChange = () => setRoute(getRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateHome = () => {
    window.location.hash = '';
    setRoute('new-patrol');
  };

  const navigateToReport = (reportRoute = '#/report') => {
    window.location.hash = reportRoute.startsWith('#') ? reportRoute : `#${reportRoute}`;
    setRoute('report');
  };

  const navigateToEvidence = () => {
    window.location.hash = '#/evidence';
    setRoute('evidence');
  };

  if (route === 'evidence') {
    return (
      <ExecutionEvidencePage
        evidence={DEV_EXECUTION_EVIDENCE_FIXTURE}
        onNavigateHome={navigateHome}
        onNavigateReport={() => navigateToReport('#/report')}
      />
    );
  }

  if (route === 'report') {
    return (
      <MorningReportPage
        report={DEV_MORNING_REPORT_FIXTURE}
        onNavigateHome={navigateHome}
        onNavigateEvidence={navigateToEvidence}
      />
    );
  }

  return <NewPatrolPage onNavigateToReport={navigateToReport} />;
}
