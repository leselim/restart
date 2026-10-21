import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { match, useLocation } from './lib/router';
import { useDb, useStore } from './lib/store';
import { Shell } from './components/Shell';
import { ConfirmProvider, ToastProvider, useToast } from './components/ui';
import { Overview } from './pages/Overview';
import { Learning } from './pages/Learning';
import { CourseDetail } from './pages/CourseDetail';
import { TopicDetail } from './pages/TopicDetail';
import { Session } from './pages/Session';
import { Checkpoints } from './pages/Checkpoints';
import { CatchUp } from './pages/CatchUp';
import { Planner } from './pages/Planner';
import { Progress } from './pages/Progress';
import { Thoughts } from './pages/Thoughts';
import { Settings } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';
import { NotFound } from './pages/NotFound';

function Routes() {
  const { path } = useLocation();
  let m: Record<string, string> | null;
  if (path === '/') return <Overview />;
  if (path === '/learning') return <Learning />;
  if ((m = match('/learning/:courseId', path))) return <CourseDetail key={m.courseId} courseId={m.courseId} />;
  if ((m = match('/learning/:courseId/topics/:topicId', path))) return <TopicDetail courseId={m.courseId} topicId={m.topicId} />;
  if (path === '/session') return <Session />;
  if (path === '/checkpoints') return <Checkpoints />;
  if (path === '/catch-up') return <CatchUp />;
  if (path === '/planner') return <Planner />;
  if (path === '/progress') return <Progress />;
  if (path === '/thoughts') return <Thoughts />;
  if (path === '/settings') return <Settings />;
  return <NotFound />;
}

function Root() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const { path } = useLocation();

  // Surface repairs made while loading, and storage write failures.
  useEffect(() => {
    if (store.loadProblems.length) toast.show('Some saved data couldn’t be read and was skipped. A copy was kept.', { tone: 'error' });
    store.onSaveError = (msg) => toast.show(msg, { tone: 'error' });
  }, [store, toast]);

  useEffect(() => {
    document.documentElement.dataset.motion = db.preferences.reduceMotion === 'reduce' ? 'reduce' : '';
  }, [db.preferences.reduceMotion]);

  const needsOnboarding = !db.preferences.onboarded;
  if (needsOnboarding) return <Onboarding />;
  return (
    <Shell>
      <ErrorBoundary key={path}>
        <Routes />
      </ErrorBoundary>
    </Shell>
  );
}

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <ErrorBoundary>
          <Root />
        </ErrorBoundary>
      </ConfirmProvider>
    </ToastProvider>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('RESTART error', error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="empty" role="alert">
          <h3>Something went wrong on this screen</h3>
          <p>Your data is saved and safe. Try going back to the overview, or reload the page.</p>
          <div className="row gap-2">
            <a className="btn btn--primary" href="#/" onClick={() => this.setState({ error: null })}>Back to overview</a>
            <button type="button" className="btn btn--outline" onClick={() => location.reload()}>Reload</button>
          </div>
        </div>
      </div>
    );
  }
}
