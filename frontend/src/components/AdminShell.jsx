import React, { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import { CssBaseline, Box, Paper, BottomNavigation, BottomNavigationAction } from '@mui/material';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import survyaTheme from '../theme/survyaTheme';
import { queryClient } from '../state/queryClient';
import { useAppStore } from '../state/useAppStore';
import { useAuth } from '../context/AuthContext';
import { FeedbackProvider } from './ui/FeedbackProvider';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import ImpersonationBanner from './ImpersonationBanner';
import PageSystem from './PageSystem';
import DrawerHost from './drawers/DrawerHost';

class AdminErrorBoundary extends React.Component {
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
        <Box
          sx={{
            p: 4,
            maxWidth: 640,
            mx: 'auto',
            my: 5,
            bgcolor: 'background.paper',
            borderRadius: 3,
            border: '1px solid #E2E8F0',
            textAlign: 'center'
          }}
        >
          <Box
            sx={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              bgcolor: '#FEE2E2',
              color: '#DC2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              mx: 'auto',
              mb: 2,
              fontSize: 22,
              fontWeight: 700
            }}
          >
            !
          </Box>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px 0', color: '#0F172A' }}>
            Something went wrong rendering this view
          </h2>
          <p style={{ fontSize: '13.5px', color: '#475569', margin: '0 0 20px 0', lineHeight: 1.5 }}>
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
                background: '#0F172A',
                color: '#FFFFFF',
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
                background: '#F1F5F9',
                color: '#334155',
                border: '1px solid #CBD5E1',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              Reload Page
            </button>
          </div>
        </Box>
      );
    }
    return this.props.children;
  }
}

const MOBILE_TABS = [
  { id: 'dashboard', label: 'Overview', icon: DashboardOutlinedIcon },
  { id: 'enquiries', label: 'CRM', icon: PeopleOutlineIcon },
  { id: 'flows', label: 'Flows', icon: AccountTreeOutlinedIcon },
  { id: 'inbox', label: 'Inbox', icon: ChatBubbleOutlineIcon },
  { id: 'reports', label: 'Insights', icon: BarChartOutlinedIcon }
];

export default function AdminShell({
  activeTab,
  setActiveTab,
  mobileOpen,
  setMobileOpen
}) {
  const { user, allowedDomains = ['HOSPITALITY'], activeWorkspaceId } = useAuth();
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useAppStore((s) => s.setSidebarCollapsed);
  const setEnabledModules = useAppStore((s) => s.setEnabledModules);
  const setActiveWorkspaceId = useAppStore((s) => s.setActiveWorkspaceId);

  useEffect(() => {
    setEnabledModules({
      hospitality: allowedDomains.includes('HOSPITALITY'),
      ecommerce: allowedDomains.includes('RETAIL_ECOM') || allowedDomains.includes('B2B_WHOLESALE')
    });
  }, [allowedDomains, setEnabledModules]);

  useEffect(() => {
    if (activeWorkspaceId) setActiveWorkspaceId(activeWorkspaceId);
  }, [activeWorkspaceId, setActiveWorkspaceId]);

  return (
    <QueryClientProvider client={queryClient}>
      <StyledEngineProvider injectFirst>
        <ThemeProvider theme={survyaTheme}>
          <CssBaseline />
          <FeedbackProvider>
            <Box className="app-container" sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
              <a
                className="workspace-skip"
                href="#workspace-main"
                onClick={() => document.getElementById('workspace-main')?.focus()}
              >
                Skip to main content
              </a>
              <ImpersonationBanner />

              <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
                <Sidebar
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                  collapsed={sidebarCollapsed}
                  setCollapsed={setSidebarCollapsed}
                  mobileOpen={mobileOpen}
                  setMobileOpen={setMobileOpen}
                />

                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    bgcolor: 'background.default'
                  }}
                >
                  <Topbar
                    activeTab={activeTab}
                    setActiveTab={setActiveTab}
                    setMobileOpen={setMobileOpen}
                  />

                  <Box
                    component="main"
                    id="workspace-main"
                    tabIndex={-1}
                    sx={{ flex: 1, minWidth: 0, overflowX: 'hidden', outline: 'none' }}
                  >
                    <AdminErrorBoundary onReset={() => setActiveTab('dashboard')}>
                      <PageSystem
                        key={`ws-${activeWorkspaceId || user?.tenant_id || 1}`}
                        activeTab={activeTab}
                        setActiveTab={setActiveTab}
                        sidebarCollapsed={sidebarCollapsed}
                        mobileOpen={mobileOpen}
                      />
                    </AdminErrorBoundary>
                  </Box>

                  <Box sx={{ pb: { xs: 7.5, md: 0 } }}>
                    <footer className="enterprise-workspace-footer">
                      <div>
                        <strong>SARVYA</strong>
                        <span>Business workspace</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                          document.getElementById('workspace-main')?.focus({ preventScroll: true });
                        }}
                      >
                        Back to top ↑
                      </button>
                    </footer>
                  </Box>

                  {/* Mobile Bottom Navigation (< 900px) */}
                  <Paper
                    elevation={0}
                    sx={{
                      display: { xs: 'block', md: 'none' },
                      position: 'fixed',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      zIndex: 1100,
                      borderTop: '1px solid #E2E8F0',
                      borderRadius: 0
                    }}
                  >
                    <BottomNavigation
                      showLabels
                      value={activeTab}
                      onChange={(_, newValue) => setActiveTab(newValue)}
                      sx={{ height: 58, bgcolor: 'background.paper' }}
                    >
                      {MOBILE_TABS.map((t) => {
                        const Icon = t.icon;
                        return (
                          <BottomNavigationAction
                            key={t.id}
                            value={t.id}
                            label={t.label}
                            icon={<Icon fontSize="small" />}
                            sx={{
                              minWidth: 0,
                              px: 0.5,
                              fontSize: '11px',
                              '&.Mui-selected': { color: 'primary.main', fontWeight: 700 }
                            }}
                          />
                        );
                      })}
                    </BottomNavigation>
                  </Paper>
                </Box>
              </Box>

              <DrawerHost />
            </Box>
          </FeedbackProvider>
        </ThemeProvider>
      </StyledEngineProvider>
    </QueryClientProvider>
  );
}
