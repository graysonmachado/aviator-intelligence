import { ErrorBoundary } from './components/ErrorBoundary';
import { TerminalShell } from './components/TerminalShell';
import { ResearchProvider } from './context/ResearchContext';

export default function App() {
  return (
    <ErrorBoundary>
      <ResearchProvider>
        <TerminalShell />
      </ResearchProvider>
    </ErrorBoundary>
  );
}
