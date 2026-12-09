import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import ImpersonationBanner from './components/ImpersonationBanner';
import PageSystem from './components/PageSystem';
import lazyWithRetry from './utils/lazyWithRetry';

// Lazy-loaded route chunks with deployment chunk-mismatch auto-recovery
const PublicChatLandingPage = lazyWithRetry(() => import('./pages/PublicChatLandingPage'));
const PublicExperiencePage = lazyWithRetry(() => import('./pages/PublicExperiencePage'));
const PublicFlowPreviewPage = lazyWithRetry(() => import('./pages/PublicFlowPreviewPage'));
const PublicFormPage = lazyWithRetry(() => import('./pages/PublicFormPage'));
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage'));
const RegisterPage = lazyWithRetry(() => import('./pages/RegisterPage'));
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));

function FullPageLoader() {
  const isPublicRoute = typeof window !== 'undefined' && (
    window.location.pathname.startsWith('/x/') ||
    window.location.pathname.startsWith('/f/') ||
    window.location.pathname.startsWith('/c/') ||
    window.location.pathname.startsWith('/chat/') ||
    window.location.pathname.startsWith('/r/')
  );
  return (
    <div style={{
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '12px',
      background: 'var(--bg-app)',
      color: 'var(--text-secondary)'
    }}>
      {isPublicRoute ? (
        <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#475569' }}>
          Loading storefront experience...
        </div>
      ) : (
        <>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            background: 'var(--sarvya-blue)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'var(--font-display)',
            fontWeight: 800,
            fontSize: '18px'
          }}>
            S
          </div>
          <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
            Loading SARVYA Workspace...
          </div>
        </>
      )}
    </div>
  );
}
import {
  LayoutDashboard,
  Users,
  GitBranch,
  MessageSquare,
  BarChart3
} from 'lucide-react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('[React ErrorBoundary caught error]:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '40px 24px',
          maxWidth: '640px',
          margin: '40px auto',
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid var(--border-color, #e2e8f0)',
          boxShadow: '0 4px 16px rgba(0,0,0,0.06)',
          textAlign: 'center'
        }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            background: '#fee2e2',
            color: '#dc2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px auto',
            fontSize: '24px'
          }}>
            ⚠
          </div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px 0', color: '#1e293b' }}>
            Something went wrong rendering this view
          </h2>
          <p style={{ fontSize: '13.5px', color: '#64748b', margin: '0 0 20px 0', lineHeight: 1.5 }}>
            {this.state.error?.message || 'An unexpected runtime error occurred.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                background: 'var(--sarvya-blue, #2F5219)',
                color: '#ffffff',
                border: 'none',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              Return to Dashboard
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                background: '#f1f5f9',
                color: '#334155',
                border: '1px solid #cbd5e1',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AUTH_HASHES = new Set(['login', 'signup', 'register']);

function getInitialActiveTab() {
  if (typeof window !== 'undefined' && window.location.hash) {
    const raw = window.location.hash.replace('#', '').trim();
    if (raw && !AUTH_HASHES.has(raw.toLowerCase())) return raw;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('sarvya_active_tab');
      if (saved && !AUTH_HASHES.has(saved.toLowerCase())) return saved;
    } catch (_) {}
  }
  return 'dashboard';
}

function getInitialAuthView() {
  if (typeof window !== 'undefined' && window.location.hash) {
    const h = window.location.hash.replace('#', '').trim().toLowerCase();
    if (h === 'login') return 'login';
    if (h === 'signup' || h === 'register') return 'register';
  }
  return 'landing';
}

function AppContent() {
  const { isAuthenticated, loading, isPlatformAdmin, isWorkspaceAdmin, allowedDomains = ['HOSPITALITY'] } = useAuth();
  const [activeTab, setActiveTabState] = useState(getInitialActiveTab);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [authView, setAuthView] = useState(getInitialAuthView);

  const navigateAuthView = useCallback((nextView) => {
    setAuthView(nextView);
    if (typeof window !== 'undefined') {
      const nextHash = nextView === 'login' ? '#login' : nextView === 'register' ? '#signup' : '';
      try {
        const target = `${window.location.pathname}${window.location.search}${nextHash}`;
        window.history.replaceState(null, '', target);
      } catch (_) {}
    }
  }, []);

  // Deep-linking & history synchronization (only track dashboard tabs while authenticated)
  const setActiveTab = useCallback((nextTab) => {
    setActiveTabState(nextTab);
    if (typeof window !== 'undefined' && !AUTH_HASHES.has(String(nextTab || '').toLowerCase())) {
      try {
        localStorage.setItem('sarvya_active_tab', nextTab);
        if (window.location.hash.replace('#', '') !== nextTab) {
          window.history.pushState(null, '', `#${nextTab}`);
        }
      } catch (_) {}
    }
  }, []);

  // Sync authView on logout / hash changes when unauthenticated, and prevent #dashboard lingering after logout
  useEffect(() => {
    if (!isAuthenticated && !loading && typeof window !== 'undefined') {
      const h = window.location.hash.replace('#', '').trim().toLowerCase();
      if (h === 'login') {
        setAuthView('login');
      } else if (h === 'signup' || h === 'register') {
        setAuthView('register');
      } else if (h) {
        setAuthView('login');
        try {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#login`);
        } catch (_) {}
      }
    } else if (isAuthenticated && AUTH_HASHES.has(window.location.hash.replace('#', '').trim().toLowerCase())) {
      setActiveTab('dashboard');
    }
  }, [isAuthenticated, loading, setActiveTab]);

  // Sync state if user clicks browser back/forward buttons or hash changes externally
  useEffect(() => {
    const handlePopState = () => {
      const hashTab = window.location.hash.replace('#', '').trim();
      const lower = hashTab.toLowerCase();
      if (!isAuthenticated) {
        if (lower === 'login') setAuthView('login');
        else if (lower === 'signup' || lower === 'register') setAuthView('register');
        else if (!lower) setAuthView('landing');
        return;
      }
      if (hashTab && !AUTH_HASHES.has(lower) && hashTab !== activeTab) {
        setActiveTabState(hashTab);
        try {
          localStorage.setItem('sarvya_active_tab', hashTab);
        } catch (_) {}
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, [activeTab, isAuthenticated]);

  // Client-side RBAC + Domain Guard: enforce Platform Super-Admin, Workspace Admin, and Plan-Scoped Domain views
  useEffect(() => {
    if (!isPlatformAdmin && (activeTab === 'admin' || activeTab === 'payouts')) {
      setActiveTab('dashboard');
      return;
    }
    if (!isWorkspaceAdmin && (activeTab === 'connect' || activeTab === 'inapp_studio' || activeTab === 'autoreply' || activeTab === 'flowStudio')) {
      setActiveTab('dashboard');
      return;
    }
    if (!isPlatformAdmin && activeTab === 'inventory' && !allowedDomains.includes('HOSPITALITY')) {
      setActiveTab('domain_hub');
    }
  }, [isPlatformAdmin, isWorkspaceAdmin, allowedDomains, activeTab, setActiveTab]);

  // Intercept public customer chat links (/c/:slug or /chat/:slug) without requiring login
  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
  const currentHash = typeof window !== 'undefined' ? window.location.hash : '';
  const previewMatch = currentHash.match(/^#flow-preview\/([A-Za-z0-9_-]{43})$/);
  if (previewMatch) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicFlowPreviewPage token={previewMatch[1]} />
      </Suspense>
    );
  }

  const chatMatch = currentPath.match(/^\/(?:c|chat)\/([a-zA-Z0-9_-]+)/);
  if (chatMatch) {
    const slug = chatMatch[1];
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicChatLandingPage slug={slug} />
      </Suspense>
    );
  }

  // Intercept public in-app multi-screen experiences (/x/:slug) without requiring login
  const expMatch = currentPath.match(/^\/x\/([a-zA-Z0-9_-]+)/);
  if (expMatch) {
    const slug = expMatch[1];
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicExperiencePage slug={slug} />
      </Suspense>
    );
  }

  // Intercept public hosted forms (/f/:tenantSlug/:formSlug) without requiring login
  const formMatch = currentPath.match(/^\/f\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)/);
  if (formMatch) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicFormPage tenantSlug={formMatch[1]} formSlug={formMatch[2]} />
      </Suspense>
    );
  }

  if (loading) {
    return <FullPageLoader />;
  }

  if (!isAuthenticated) {
    if (authView === 'landing') {
      return (
        <Suspense fallback={<FullPageLoader />}>
          <LandingPage
            onGetStarted={() => navigateAuthView('register')}
            onSignIn={() => navigateAuthView('login')}
          />
        </Suspense>
      );
    }
    if (authView === 'register') {
      return (
        <Suspense fallback={<FullPageLoader />}>
          <RegisterPage
            onSwitchToLogin={() => navigateAuthView('login')}
            onBackToLanding={() => navigateAuthView('landing')}
          />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LoginPage
          onSwitchToRegister={() => navigateAuthView('register')}
          onBackToLanding={() => navigateAuthView('landing')}
        />
      </Suspense>
    );
  }

  return (
    <div className="app-container">
      <ImpersonationBanner />

      <div className="app-body">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />

        <div className="app-main">
          <Topbar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            setMobileOpen={setMobileOpen}
          />

          <main style={{ flex: 1, minWidth: 0, overflowX: 'hidden' }}>
            <ErrorBoundary onReset={() => setActiveTab('dashboard')}>
              <PageSystem
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                sidebarCollapsed={sidebarCollapsed}
                mobileOpen={mobileOpen}
              />
            </ErrorBoundary>
          </main>

          <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
            <button
              type="button"
              className={`mobile-nav-item ${activeTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => setActiveTab('dashboard')}
            >
              <LayoutDashboard size={18} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${activeTab === 'enquiries' ? 'active' : ''}`}
              onClick={() => setActiveTab('enquiries')}
            >
              <Users size={18} />
              <span>CRM</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${activeTab === 'flows' ? 'active' : ''}`}
              onClick={() => setActiveTab('flows')}
            >
              <GitBranch size={18} />
              <span>Flows</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${activeTab === 'inbox' ? 'active' : ''}`}
              onClick={() => setActiveTab('inbox')}
            >
              <MessageSquare size={18} />
              <span>Inbox</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-item ${activeTab === 'reports' ? 'active' : ''}`}
              onClick={() => setActiveTab('reports')}
            >
              <BarChart3 size={18} />
              <span>Insights</span>
            </button>
          </nav>

          <footer style={{
            borderTop: '1px solid var(--border-color)',
            padding: '14px 24px',
            textAlign: 'center',
            fontSize: '12px',
            color: 'var(--text-muted)',
            background: 'var(--bg-surface)'
          }}>
            SARVYA Engagement &amp; Automation Ecosystem • Core, CRM, Forms, Flow, Connect, AI &amp; Insights
          </footer>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
