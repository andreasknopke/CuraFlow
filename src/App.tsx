/**
 * CuraFlow — App Root Component
 *
 * Sets up the QueryClientProvider, Router, AuthProvider, and route definitions.
 * Pages are configured via `pages.config.js`.
 *
 * @module App
 */

import './App.css';
import { Toaster } from '@/components/ui/toaster';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { pagesConfig } from './pages.config';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/components/AuthProvider';
import { ThemeModeProvider } from '@/components/ThemeModeProvider';
import PlanUpdateListener from '@/components/PlanUpdateListener';
import ErrorBoundary from '@/components/ErrorBoundary';
import CertificateUploadPage from '@/pages/CertificateUpload';
import ImprintPage from '@/pages/Imprint';
import PrivacyPage from '@/pages/Privacy';
import NutzungsrichtliniePage from '@/pages/Nutzungsrichtlinie';
import React from 'react';

import type { ComponentType } from 'react';

// ── Extract page config ──────────────────────────────────────────────────────

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey: string = mainPage ?? Object.keys(Pages)[0];
const FallbackPage: ComponentType = () => <></>;
const MainPage: ComponentType = mainPageKey ? Pages[mainPageKey] : FallbackPage;

const LayoutWrapper = ({ children }: { children: React.ReactNode }) =>
  Layout ? <Layout>{children}</Layout> : <>{children}</>;

// ── Authenticated App ────────────────────────────────────────────────────────

const AuthenticatedApp: React.FC = () => {
  const { isLoading, isAuthenticated } = useAuth();

  // Loading spinner while checking auth
  if (isLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Main router
  return (
    <Routes>
      <Route
        path="/"
        element={
          <LayoutWrapper>
            <MainPage />
          </LayoutWrapper>
        }
      />
      {Object.entries(Pages).map(([path, Page]) => (
        <Route
          key={path}
          path={`/${path}`}
          element={
            <LayoutWrapper>
              <Page />
            </LayoutWrapper>
          }
        />
      ))}
      {/* Certificate upload does not use the layout wrapper */}
      <Route path="/upload/:token" element={<CertificateUploadPage />} />
      {/* Public legal pages — no layout wrapper, so they render without login */}
      <Route path="/impressum" element={<ImprintPage />} />
      <Route path="/nutzungsrichtlinie" element={<NutzungsrichtliniePage />} />
      <Route path="/datenschutz" element={<PrivacyPage />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};

// ── Root Component ───────────────────────────────────────────────────────────

const App: React.FC = () => {
  return (
    <ThemeModeProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <AuthProvider>
            <PlanUpdateListener />
            <ErrorBoundary>
              <AuthenticatedApp />
            </ErrorBoundary>
            <Toaster />
          </AuthProvider>
        </Router>
      </QueryClientProvider>
    </ThemeModeProvider>
  );
};

export default App;
