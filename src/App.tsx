import { Routes, Route } from 'react-router-dom';
import { Sidebar, Header } from './components/layout';
import { Toaster } from './components/ui/sonner';
import { ThemeProvider } from './lib/theme-provider';
import { UpdaterProvider } from './lib/updater-provider';
import { useThemeContext } from './hooks/use-theme-context';
import { EngineProvider } from './lib/engine-provider';
import { SentryProvider } from './lib/sentry-provider';
import { LoadingScreen } from './components/ui/loading-spinner';
import {
  AptabaseProvider,
  APTABASE_APP_KEY,
  APP_VERSION,
  isAptabaseReleaseEnabled,
} from './lib/analytics';

import ContainersPage from './pages/ContainersPage';
import ImagesPage from './pages/ImagesPage';
import NetworksPage from './pages/NetworksPage';
import VolumesPage from './pages/VolumesPage';
import SettingsPage from './pages/SettingsPage';
import { usePageAnalytics } from './hooks/use-analytics';
import { useUnreadableConfigNotice } from './hooks/use-unreadable-config-notice';
import { EngineGate } from './components/engine';
import { AppErrorBoundary, PageErrorBoundary } from './components/errors';

function AppContent() {
  const { loading } = useThemeContext();

  usePageAnalytics('app_started');
  useUnreadableConfigNotice(!loading);

  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <div className="h-screen flex pt-6" data-tauri-drag-region>
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <EngineProvider>
          <Header />
          <main className="relative flex-1 overflow-auto">
            <PageErrorBoundary>
              <Routes>
                <Route
                  path="/"
                  element={
                    <EngineGate>
                      <ContainersPage />
                    </EngineGate>
                  }
                />
                <Route
                  path="/images"
                  element={
                    <EngineGate>
                      <ImagesPage />
                    </EngineGate>
                  }
                />
                <Route
                  path="/networks"
                  element={
                    <EngineGate>
                      <NetworksPage />
                    </EngineGate>
                  }
                />
                <Route
                  path="/volumes"
                  element={
                    <EngineGate>
                      <VolumesPage />
                    </EngineGate>
                  }
                />
                <Route path="/settings" element={<SettingsPage />} />
              </Routes>
            </PageErrorBoundary>
          </main>
        </EngineProvider>
      </div>
      <Toaster />
    </div>
  );
}

function App() {
  return (
    <AppErrorBoundary>
      <AptabaseProvider
        appKey={APTABASE_APP_KEY}
        options={{
          appVersion: APP_VERSION,
          isDebug: !isAptabaseReleaseEnabled(),
        }}
      >
        <SentryProvider>
          <ThemeProvider>
            <UpdaterProvider>
              <AppContent />
            </UpdaterProvider>
          </ThemeProvider>
        </SentryProvider>
      </AptabaseProvider>
    </AppErrorBoundary>
  );
}

export default App;
