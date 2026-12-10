import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AppBar,
  Toolbar,
  Box,
  Button,
  IconButton,
  Chip,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Autocomplete,
  Typography,
  Badge,
  Tooltip,
  Avatar,
  Alert
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import RefreshIcon from '@mui/icons-material/Refresh';
import SmartphoneIcon from '@mui/icons-material/Smartphone';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined';
import DynamicFormOutlinedIcon from '@mui/icons-material/DynamicFormOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import CheckIcon from '@mui/icons-material/Check';
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import apiClient from '../utils/apiClient';
import { queryKeys } from '../state/queryKeys';
import { useAppStore } from '../state/useAppStore';
import { Can, usePermissions, evaluateClientAbac } from './auth/Can';
import AddPhoneNumberModal from './AddPhoneNumberModal';
import { useFeedback } from './ui/FeedbackProvider';

const MODULE_SEARCH_INDEX = [
  { id: 'dashboard', label: 'Overview', group: 'SARVYA Insights', keywords: 'overview dashboard metrics kpi summary', abac: { action: 'read', resource: 'dashboard' } },
  { id: 'enquiries', label: 'CRM & Booking Pipeline', group: 'SARVYA CRM', keywords: 'crm contacts leads pipeline enquiries quotes', abac: { action: 'read', resource: 'enquiry' } },
  { id: 'forms', label: 'Forms & CTA Builder', group: 'SARVYA CRM', keywords: 'forms hosted url embed utm cta submission', abac: { action: 'read', resource: 'form' } },
  { id: 'flows', label: 'Flow Builder', group: 'SARVYA Flow', keywords: 'flow builder forms workflows interactive json publish studio', abac: { action: 'read', resource: 'flow' } },
  { id: 'inbox', label: 'Shared Conversations', group: 'SARVYA Connect', keywords: 'inbox chat messages conversations whatsapp replies', abac: { action: 'read', resource: 'inbox' } },
  { id: 'broadcast', label: 'Campaigns Studio', group: 'SARVYA Connect', keywords: 'campaigns broadcast bulk template send', abac: { action: 'read', resource: 'campaign' } },
  { id: 'ai', label: 'AI Assistant & Guardrails', group: 'SARVYA AI', keywords: 'ai assistant auto reply rules prompts safety', abac: { action: 'read', resource: 'ai' } },
  { id: 'reports', label: 'Insights & Telemetry', group: 'SARVYA Insights', keywords: 'insights analytics reports export logs', abac: { action: 'read', resource: 'report' } },
  { id: 'catalog', label: 'Catalog, Menu & Inventory', group: 'Industry Modules', keywords: 'catalog menu dishes rooms items 86 stock inventory', abac: { action: 'read', resource: 'catalog' } },
  { id: 'inventory', label: 'Hospitality Inventory', group: 'Industry Modules', keywords: 'hospitality rooms inventory calendar rates', domain: 'HOSPITALITY', abac: { action: 'read', resource: 'hospitality' } },
  { id: 'transactions', label: 'Orders & Bookings', group: 'Industry Modules', keywords: 'transactions bookings payments orders', abac: { action: 'read', resource: 'order' } },
  { id: 'ecom_dashboard', label: 'E-Commerce Store Overview', group: 'E-Commerce Store', keywords: 'ecommerce store gmv profit margin attribution dashboard', domain: 'ECOM', abac: { action: 'read', resource: 'product' } },
  { id: 'ecom_catalog', label: 'Store Products & SKUs', group: 'E-Commerce Store', keywords: 'products variants sku hsn gst csv import', domain: 'ECOM', abac: { action: 'read', resource: 'product' } },
  { id: 'ecom_inventory', label: 'Stock & Warehouses', group: 'E-Commerce Store', keywords: 'warehouses stock balances ledger transfer adjustment', domain: 'ECOM', abac: { action: 'read', resource: 'product' } },
  { id: 'ecom_procurement', label: 'Suppliers & PO / GRN', group: 'E-Commerce Store', keywords: 'suppliers purchase orders grn goods receipt payables', domain: 'ECOM', abac: { action: 'read', resource: 'product' } },
  { id: 'ecom_orders', label: 'Store Orders & Shipments', group: 'E-Commerce Store', keywords: 'orders awb shipment tracking cod invoice', domain: 'ECOM', abac: { action: 'read', resource: 'order' } },
  { id: 'ecom_returns', label: 'Returns & Refunds', group: 'E-Commerce Store', keywords: 'returns rma refunds credit note', domain: 'ECOM', abac: { action: 'read', resource: 'order' } },
  { id: 'ecom_promotions', label: 'Coupons & Promos', group: 'E-Commerce Store', keywords: 'coupons promo discount free shipping', domain: 'ECOM', abac: { action: 'read', resource: 'product' } },
  { id: 'ecom_finance', label: 'GST, Expenses & P&L', group: 'E-Commerce Store', keywords: 'gst gstr1 expenses credit notes profit loss', domain: 'ECOM', abac: { action: 'read', resource: 'report' } },
  { id: 'ecom_settings', label: 'Store Settings', group: 'E-Commerce Store', keywords: 'store slug banner shipping cod settings', domain: 'ECOM', abac: { action: 'read', resource: 'settings' } },
  { id: 'links', label: 'Chat Links & In-App Chat', group: 'SARVYA Connect', keywords: 'chat links qr codes customer landing conversations', abac: { action: 'read', resource: 'inbox' } },
  { id: 'inapp_studio', label: 'SARVYA Studio', group: 'Workspace Controls', keywords: 'studio concierge experience branding preview analytics', workspaceAdminOnly: true, abac: { action: 'read', resource: 'settings' } },
  { id: 'connect', label: 'Connect & Integrations', group: 'Workspace Controls', keywords: 'connect waba templates webhooks sheets integrations', workspaceAdminOnly: true, abac: { action: 'read', resource: 'settings' } },
  { id: 'settings', label: 'Team & Settings', group: 'Account', keywords: 'profile settings password team users billing waba line auto-reply modules' },
  { id: 'payouts', label: 'Merchant Payment Ledger', group: 'Platform Governance', keywords: 'payments ledger settlements reconciliation upi razorpay merchant direct', adminOnly: true, platformAdminOnly: true },
  { id: 'pricing', label: 'Enterprise Plans', group: 'SARVYA Core', keywords: 'plans pricing tiers billing', abac: { action: 'read', resource: 'dashboard' } },
  { id: 'admin', label: 'System Admin Panel', group: 'Platform Governance', keywords: 'admin users roles tokens meta waba audit logs system', adminOnly: true, platformAdminOnly: true }
];

const TAB_META = {
  dashboard: { module: 'Insights', title: 'Overview' },
  enquiries: { module: 'CRM', title: 'Contacts & Pipeline' },
  forms: { module: 'CRM', title: 'Forms & CTA Links' },
  flows: { module: 'Flow', title: 'Flow Builder' },
  automation: { module: 'Flow', title: 'Automation Studio' },
  inbox: { module: 'Connect', title: 'Conversations' },
  autoreply: { module: 'Connect', title: 'Automation Studio' },
  flowStudio: { module: 'Flow', title: 'Automation Studio' },
  broadcast: { module: 'Connect', title: 'Campaigns' },
  ai: { module: 'AI', title: 'Assistant & Safety' },
  reports: { module: 'Insights', title: 'Analytics & Reports' },
  domain_hub: { module: 'Industry', title: 'Pre-Built Domain Workspace' },
  masters: { module: 'Industry', title: 'Universal Masters Hub' },
  catalog: { module: 'Industry', title: 'Catalog, Menu & Inventory' },
  transactions: { module: 'Industry', title: 'Orders, Bookings & Transactions' },
  inventory: { module: 'Industry', title: 'Hospitality Inventory' },
  ecom_dashboard: { module: 'E-Commerce', title: 'Store Overview' },
  ecom_catalog: { module: 'E-Commerce', title: 'Products & SKU Variants' },
  ecom_inventory: { module: 'E-Commerce', title: 'Stock & Warehouses' },
  ecom_procurement: { module: 'E-Commerce', title: 'Suppliers, PO & GRN' },
  ecom_orders: { module: 'E-Commerce', title: 'Store Orders & Shipments' },
  ecom_returns: { module: 'E-Commerce', title: 'Returns & Refunds' },
  ecom_promotions: { module: 'E-Commerce', title: 'Coupons & Promos' },
  ecom_finance: { module: 'E-Commerce', title: 'GST, Expenses & P&L' },
  ecom_settings: { module: 'E-Commerce', title: 'Store Settings' },
  inapp_studio: { module: 'Studio', title: 'SARVYA Studio' },
  payouts: { module: 'Governance', title: 'Merchant Payment Ledger' },
  links: { module: 'Connect', title: 'Chat Links' },
  pricing: { module: 'Core', title: 'Plans & Modules' },
  admin: { module: 'Governance', title: 'System Admin Panel' },
  settings: { module: 'Account', title: 'Team & Settings' },
  connect: { module: 'Connect', title: 'Connect & Integrations' }
};

export default function Topbar({ activeTab, setActiveTab, setMobileOpen }) {
  const {
    token,
    user,
    isPlatformAdmin,
    isWorkspaceAdmin,
    allowedDomains = ['HOSPITALITY'],
    logout,
    switchWorkspace
  } = useAuth();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const { subject: abacSubject, policies: abacPolicies } = usePermissions();
  const tenantId = user?.tenant_id || 1;

  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const openCommandPalette = useAppStore((s) => s.openCommandPalette);
  const closeCommandPalette = useAppStore((s) => s.closeCommandPalette);
  const toggleCommandPalette = useAppStore((s) => s.toggleCommandPalette);

  const [metaStatus, setMetaStatus] = useState({ connected: false, loading: true });
  const [isVerifying, setIsVerifying] = useState(false);

  // Dialogs
  const [showAddPhoneModal, setShowAddPhoneModal] = useState(false);
  const [showAddWsModal, setShowAddWsModal] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);
  const [wsError, setWsError] = useState(null);

  // Menu anchors
  const [wsAnchor, setWsAnchor] = useState(null);
  const [createAnchor, setCreateAnchor] = useState(null);
  const [notifAnchor, setNotifAnchor] = useState(null);
  const [helpAnchor, setHelpAnchor] = useState(null);
  const [profileAnchor, setProfileAnchor] = useState(null);

  // Global Cmd/Ctrl + K quick search shortcut
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleCommandPalette();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCommandPalette]);

  const healthQuery = useQuery({
    queryKey: ['survya', 'health'],
    queryFn: async () => {
      const data = await apiClient.get('/api/health', { cache: 'no-store' });
      return { reachable: data?.status === 'healthy' };
    },
    refetchInterval: 60_000,
    staleTime: 30_000
  });

  const serverHealth = {
    reachable: healthQuery.isError ? false : Boolean(healthQuery.data?.reachable ?? true),
    loading: healthQuery.isLoading
  };

  const checkServerHealth = useCallback(
    () => queryClient.refetchQueries({ queryKey: ['survya', 'health'] }),
    [queryClient]
  );

  const workspaceContextQuery = useQuery({
    queryKey: ['survya', 'topbarContext', String(tenantId), Boolean(token)],
    queryFn: async () => {
      const [numRes, sumRes, wsRes] = await Promise.all([
        apiClient.get('/api/admin/phone-numbers').catch(() => null),
        apiClient.get('/api/v1/dashboard/summary').catch(() => null),
        apiClient.get('/api/v1/agency/workspaces').catch(() => null)
      ]);
      return {
        phoneNumbers: Array.isArray(numRes?.data) ? numRes.data : [],
        pendingEnquiries: sumRes?.data?.pendingEnquiries || sumRes?.data?.openEnquiries || 0,
        unreadCount: sumRes?.data?.unreadMessages || 0,
        workspaces: Array.isArray(wsRes?.data) ? wsRes.data : []
      };
    },
    enabled: Boolean(token),
    staleTime: 30_000
  });

  const phoneNumbers = workspaceContextQuery.data?.phoneNumbers || [];
  const pendingEnquiries = workspaceContextQuery.data?.pendingEnquiries || 0;
  const unreadCount = workspaceContextQuery.data?.unreadCount || 0;
  const workspaces = workspaceContextQuery.data?.workspaces || [];

  const fetchWorkspaceContext = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['survya', 'topbarContext'] }),
    [queryClient]
  );

  const checkMetaHealth = useCallback(async () => {
    if (!token) return;
    setIsVerifying(true);
    try {
      const data = await apiClient.get('/api/settings/verify-meta');
      setMetaStatus({
        connected: Boolean(data.success),
        loading: false,
        message: data.message,
        hint: data.hint
      });
    } catch (err) {
      checkServerHealth();
      setMetaStatus({ connected: false, loading: false, message: err.message });
    } finally {
      setIsVerifying(false);
    }
  }, [token, tenantId, checkServerHealth]);

  useEffect(() => {
    checkMetaHealth();
    const handleLinesChanged = () => {
      checkMetaHealth();
      fetchWorkspaceContext();
    };
    window.addEventListener('survya:whatsapp-lines-changed', handleLinesChanged);
    return () => {
      window.removeEventListener('survya:whatsapp-lines-changed', handleLinesChanged);
    };
  }, [checkMetaHealth, fetchWorkspaceContext]);

  async function handleCreateWorkspace(e) {
    e.preventDefault();
    if (!newWsName.trim()) {
      setWsError('Workspace name is required.');
      return;
    }
    setCreatingWs(true);
    setWsError(null);
    try {
      const data = await apiClient.post('/api/v1/agency/workspaces', {
        name: newWsName.trim(),
        slug: newWsSlug.trim() || undefined
      });
      setShowAddWsModal(false);
      setNewWsName('');
      setNewWsSlug('');
      toast('Client workspace created.', 'success');
      if (data.workspace?.id && switchWorkspace) {
        await switchWorkspace(data.workspace.id);
      }
      await fetchWorkspaceContext();
    } catch (err) {
      setWsError(err.message);
    } finally {
      setCreatingWs(false);
    }
  }

  async function switchDefaultLine(lineId) {
    try {
      const endpoint = isPlatformAdmin
        ? `/api/admin/phone-numbers/${lineId}/default`
        : `/api/phone-numbers/${lineId}/default`;
      await apiClient.post(endpoint, {});
      await fetchWorkspaceContext();
      toast('Primary WhatsApp sender line switched.', 'success');
    } catch {
      // Ignore transient switch failures
    } finally {
      setWsAnchor(null);
    }
  }

  const permittedModules = useMemo(() => {
    const hasEcom = Boolean(isPlatformAdmin || allowedDomains.includes('RETAIL_ECOM') || allowedDomains.includes('B2B_WHOLESALE'));
    const hasHosp = Boolean(isPlatformAdmin || allowedDomains.includes('HOSPITALITY'));
    return MODULE_SEARCH_INDEX.filter((m) => {
      if ((m.platformAdminOnly || m.adminOnly) && !isPlatformAdmin) return false;
      if (m.workspaceAdminOnly && !isWorkspaceAdmin) return false;
      if (m.domain === 'ECOM' && !hasEcom) return false;
      if (m.domain === 'HOSPITALITY' && !hasHosp) return false;
      if (m.abac) {
        return evaluateClientAbac({
          subject: abacSubject,
          action: m.abac.action,
          resource: m.abac.resource,
          policies: abacPolicies
        });
      }
      return true;
    });
  }, [isPlatformAdmin, isWorkspaceAdmin, allowedDomains, abacSubject, abacPolicies]);

  const currentMeta = TAB_META[activeTab] || TAB_META.dashboard;
  const planCode = user?.tenant?.plan_code || 'TRIAL';

  return (
    <>
      <AppBar className="app-topbar" position="sticky" color="inherit" elevation={0} sx={{ zIndex: (theme) => theme.zIndex.appBar }}>
        <Toolbar
          sx={{
            minHeight: '52px !important',
            height: 52,
            px: { xs: 1.5, md: 3 },
            gap: 1.5,
            justifyContent: 'space-between'
          }}
        >
          {/* Left: Mobile drawer trigger, Workspace Switcher, Non-overlapping Breadcrumb */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0, flex: 1 }}>
            <IconButton
              size="small"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label="Open navigation menu"
              sx={{ display: { xs: 'inline-flex', md: 'none' }, border: '1px solid #E2E8F0' }}
            >
              <MenuIcon fontSize="small" />
            </IconButton>

            {/* Workspace Switcher Button */}
            <Box className="workspace-switcher" sx={{ flexShrink: 0 }}>
              <Button
                variant="outlined"
                color="inherit"
                size="small"
                aria-label={`Switch workspace: ${user?.tenant?.name || 'SARVYA Workspace'}`}
                onClick={(e) => setWsAnchor(e.currentTarget)}
                endIcon={<KeyboardArrowDownIcon fontSize="small" />}
                sx={{
                  borderColor: '#DBE5E9',
                  bgcolor: '#FFFFFF',
                  color: '#14242B',
                  height: 36,
                  px: 1.25,
                  minWidth: { xs: 44, sm: 175 },
                  maxWidth: 270,
                  justifyContent: 'space-between',
                  flexShrink: 0
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, overflow: 'hidden' }}>
                  <BusinessOutlinedIcon sx={{ fontSize: 16, color: 'primary.main', flexShrink: 0 }} />
                  <Typography className="workspace-switcher-name" noWrap sx={{ fontSize: '13px', fontWeight: 600 }}>
                    {user?.tenant?.name || 'SARVYA Workspace'}
                  </Typography>
                  <Chip
                    className="workspace-switcher-plan"
                    label={planCode}
                    size="small"
                    sx={{
                      height: 18,
                      fontSize: '10px',
                      fontWeight: 700,
                      flexShrink: 0,
                      bgcolor: planCode === 'ENTERPRISE' ? '#EDE9FE' : '#E5F4F0',
                      color: planCode === 'ENTERPRISE' ? '#6D28D9' : '#065950'
                    }}
                  />
                </Box>
              </Button>
            </Box>

            {/* Breadcrumb (Proper gap so Plan Chip never overlaps breadcrumb) */}
            <Box
              sx={{
                display: { xs: 'none', sm: 'flex' },
                alignItems: 'center',
                gap: 0.75,
                minWidth: 0,
                overflow: 'hidden'
              }}
            >
              <Typography variant="caption" noWrap sx={{ fontSize: '12.5px', color: 'text.secondary', flexShrink: 0 }}>
                {currentMeta.module}
              </Typography>
              <ChevronRightIcon sx={{ fontSize: 15, color: 'text.disabled', flexShrink: 0 }} />
              <Typography variant="body2" noWrap sx={{ fontSize: '13px', fontWeight: 600, color: 'text.primary' }}>
                {activeTab === 'settings' ? (isWorkspaceAdmin ? 'Team & Settings' : 'My Account & Preferences') : currentMeta.title}
              </Typography>
            </Box>
          </Box>

          {/* Right: Cmd+K Search Trigger, Health Indicators, Create, Notifications, Help, Profile */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
            <Button
              className="workspace-global-search"
              variant="outlined"
              color="inherit"
              size="small"
              onClick={openCommandPalette}
              startIcon={<SearchIcon sx={{ fontSize: 16, color: 'text.secondary' }} />}
              sx={{
                display: { xs: 'none', lg: 'inline-flex' },
                borderColor: '#E2E8F0',
                bgcolor: '#F8FAFC',
                color: 'text.secondary',
                height: 36,
                minWidth: 190,
                justifyContent: 'space-between',
                px: 1.25,
                fontWeight: 500
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 1.5 }}>
                <span style={{ fontSize: '12.5px' }}>Search modules...</span>
                <Chip
                  label="Ctrl+K"
                  size="small"
                  sx={{ height: 18, fontSize: '10px', bgcolor: '#FFFFFF', border: '1px solid #CBD5E1', color: '#475569' }}
                />
              </Box>
            </Button>

            <Tooltip title="Quick Search (Ctrl+K)">
              <IconButton
                size="small"
                onClick={openCommandPalette}
                aria-label="Open quick navigation search"
                sx={{ display: { xs: 'inline-flex', lg: 'none' }, border: '1px solid #E2E8F0' }}
              >
                <SearchIcon fontSize="small" />
              </IconButton>
            </Tooltip>

            {/* Backend Reachability Chip */}
            {!serverHealth.loading && !serverHealth.reachable ? (
              <Chip
                icon={<FiberManualRecordIcon sx={{ fontSize: '9px !important', color: '#DC2626 !important' }} />}
                label="Server Offline"
                onClick={checkServerHealth}
                sx={{ bgcolor: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA', cursor: 'pointer', display: { xs: 'none', sm: 'inline-flex' } }}
              />
            ) : (
              <Tooltip title="SARVYA backend & live SSE sync reachable">
                <Chip
                  icon={<FiberManualRecordIcon sx={{ fontSize: '9px !important', color: '#15803D !important' }} />}
                  label="System Live"
                  sx={{ bgcolor: '#EDF4E6', color: '#2F5219', border: '1px solid #C3D1AC', display: { xs: 'none', xl: 'inline-flex' } }}
                />
              </Tooltip>
            )}

            {/* Meta Cloud API Health Chip */}
            {isWorkspaceAdmin ? (
              <Tooltip title={metaStatus.connected ? 'Meta Cloud API connected' : (metaStatus.message || 'Meta Cloud API disconnected (click to recheck)')}>
                <Chip
                  icon={<FiberManualRecordIcon sx={{ fontSize: '9px !important', color: metaStatus.connected ? '#15803D !important' : '#DC2626 !important' }} />}
                  deleteIcon={<RefreshIcon sx={{ fontSize: '13px !important' }} className={isVerifying ? 'spin-slow' : ''} />}
                  onDelete={checkMetaHealth}
                  onClick={checkMetaHealth}
                  label={metaStatus.loading ? 'Checking' : (metaStatus.connected ? 'Meta Live' : 'Meta Offline')}
                  sx={{
                    bgcolor: metaStatus.connected ? '#EDF4E6' : '#FEF2F2',
                    color: metaStatus.connected ? '#2F5219' : '#991B1B',
                    border: `1px solid ${metaStatus.connected ? '#C3D1AC' : '#FECACA'}`,
                    cursor: 'pointer',
                    display: { xs: 'none', md: 'inline-flex' }
                  }}
                />
              </Tooltip>
            ) : (
              <Chip
                icon={<FiberManualRecordIcon sx={{ fontSize: '9px !important', color: metaStatus.connected ? '#15803D !important' : '#64748B !important' }} />}
                label={metaStatus.connected ? 'WhatsApp Ready' : 'Meta Standby'}
                sx={{
                  bgcolor: metaStatus.connected ? '#EDF4E6' : '#F1F5F9',
                  color: metaStatus.connected ? '#2F5219' : '#475569',
                  display: { xs: 'none', md: 'inline-flex' }
                }}
              />
            )}

            {isPlatformAdmin && (
              <Button
                variant="outlined"
                color="secondary"
                size="small"
                startIcon={<AdminPanelSettingsOutlinedIcon fontSize="small" />}
                onClick={() => setActiveTab('admin')}
                sx={{
                  display: { xs: 'none', md: 'inline-flex' },
                  bgcolor: '#EAF4FB',
                  borderColor: '#C4DCF0',
                  height: 36
                }}
              >
                Admin Panel
              </Button>
            )}

            {/* Quick Create */}
            <Button
              variant="contained"
              color="primary"
              size="small"
              startIcon={<AddIcon fontSize="small" />}
              onClick={(e) => setCreateAnchor(e.currentTarget)}
              sx={{ height: 36 }}
            >
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>Create</Box>
            </Button>

            {/* Notifications */}
            <Tooltip title="Notifications">
              <IconButton size="small" onClick={(e) => setNotifAnchor(e.currentTarget)} aria-label="Notifications">
                <Badge color="error" variant="dot" invisible={unreadCount === 0 && pendingEnquiries === 0}>
                  <NotificationsNoneIcon fontSize="small" />
                </Badge>
              </IconButton>
            </Tooltip>

            {/* Help */}
            <Tooltip title="Quick guide">
              <IconButton size="small" onClick={(e) => setHelpAnchor(e.currentTarget)} aria-label="Platform Help">
                <HelpOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>

            {/* User Profile */}
            <Tooltip title={user?.name || 'Account menu'}>
              <IconButton
                size="small"
                onClick={(e) => setProfileAnchor(e.currentTarget)}
                aria-label="User menu"
                sx={{ p: 0.25, border: '1px solid #E2E8F0', borderRadius: '999px' }}
              >
                <Avatar sx={{ width: 28, height: 28, fontSize: '12px', fontWeight: 700, bgcolor: '#EAF4FB', color: '#1B5886' }}>
                  {(user?.name || 'U').charAt(0).toUpperCase()}
                </Avatar>
              </IconButton>
            </Tooltip>
          </Box>
        </Toolbar>
      </AppBar>

      {/* Workspace & Line Switcher Menu */}
      <Menu
        anchorEl={wsAnchor}
        open={Boolean(wsAnchor)}
        onClose={() => setWsAnchor(null)}
        slotProps={{ paper: { sx: { width: 300, maxHeight: 440, borderRadius: 2.5, border: '1px solid #E2E8F0' } } }}
      >
        <Box sx={{ px: 2, py: 1, fontSize: '11px', fontWeight: 700, color: 'text.disabled', textTransform: 'uppercase' }}>
          Workspaces &amp; Accounts
        </Box>
        <Divider />
        {workspaces.length === 0 ? (
          <MenuItem disabled>
            <ListItemText primary={user?.tenant?.name || 'Primary Workspace'} />
          </MenuItem>
        ) : (
          workspaces.map((ws) => {
            const isCurrent = ws.isCurrent || ws.id === user?.tenant_id;
            return (
              <MenuItem
                key={ws.id}
                selected={isCurrent}
                onClick={async () => {
                  setWsAnchor(null);
                  if (!isCurrent && switchWorkspace) {
                    await switchWorkspace(ws.id);
                    await fetchWorkspaceContext();
                  }
                }}
              >
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: isCurrent ? 700 : 500 }}>
                        {ws.name}
                      </Typography>
                      <Chip label={ws.planCode} size="small" sx={{ height: 17, fontSize: '10px' }} />
                    </Box>
                  }
                  secondary={`${ws.connectedLinesCount} WhatsApp ${ws.connectedLinesCount === 1 ? 'Line' : 'Lines'}`}
                />
                {isCurrent && <CheckIcon fontSize="small" color="success" />}
              </MenuItem>
            );
          })
        )}

        {(isPlatformAdmin || planCode === 'ENTERPRISE') && (
          <MenuItem
            onClick={() => {
              setWsAnchor(null);
              setShowAddWsModal(true);
            }}
            sx={{ color: 'secondary.main', fontWeight: 600 }}
          >
            <ListItemIcon><AddIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="Create Client Workspace" />
          </MenuItem>
        )}

        <Divider />
        <Box sx={{ px: 2, py: 1, fontSize: '11px', fontWeight: 700, color: 'text.disabled', textTransform: 'uppercase' }}>
          Active WhatsApp Channels
        </Box>
        <Divider />
        {phoneNumbers.length === 0 ? (
          <MenuItem disabled>
            <ListItemText secondary="No channels connected to this workspace." />
          </MenuItem>
        ) : (
          phoneNumbers.map((line, idx) => (
            <MenuItem
              key={line.id ? `${line.id}_${idx}` : `line_${idx}`}
              onClick={() => switchDefaultLine(line.id)}
            >
              <ListItemText primary={line.display_name} secondary={line.phone_number} />
              {line.is_default ? <Chip label="Primary" size="small" color="info" /> : null}
            </MenuItem>
          ))
        )}

        {isWorkspaceAdmin && (
          <>
            <Divider />
            <MenuItem
              onClick={() => {
                setWsAnchor(null);
                setShowAddPhoneModal(true);
              }}
              sx={{ color: 'success.main', fontWeight: 600 }}
            >
              <ListItemIcon><AddIcon fontSize="small" color="success" /></ListItemIcon>
              <ListItemText primary="Connect WhatsApp Line" />
            </MenuItem>
          </>
        )}
      </Menu>

      {/* Quick Create Menu */}
      <Menu
        anchorEl={createAnchor}
        open={Boolean(createAnchor)}
        onClose={() => setCreateAnchor(null)}
        slotProps={{ paper: { sx: { width: 240, borderRadius: 2.5, border: '1px solid #E2E8F0' } } }}
      >
        <Box sx={{ px: 2, py: 0.75, fontSize: '11px', fontWeight: 700, color: 'text.disabled', textTransform: 'uppercase' }}>
          Quick Create
        </Box>
        <Divider />
        <Can action="create" resource="enquiry">
          <MenuItem onClick={() => { setCreateAnchor(null); setActiveTab('enquiries'); }}>
            <ListItemIcon><PeopleOutlineIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="CRM Enquiry / Contact" />
          </MenuItem>
        </Can>
        <Can action="create" resource="campaign">
          <MenuItem onClick={() => { setCreateAnchor(null); setActiveTab('broadcast'); }}>
            <ListItemIcon><SendOutlinedIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="Broadcast Campaign" />
          </MenuItem>
        </Can>
        <Can action="create" resource="flow">
          <MenuItem onClick={() => { setCreateAnchor(null); setActiveTab('flows'); }}>
            <ListItemIcon><DynamicFormOutlinedIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="Interactive Form / Flow" />
          </MenuItem>
        </Can>
        <Can action="manage" resource="settings">
          <MenuItem onClick={() => { setCreateAnchor(null); setShowAddPhoneModal(true); }}>
            <ListItemIcon><SmartphoneIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="Connect WhatsApp Line" />
          </MenuItem>
        </Can>
      </Menu>

      {/* Notifications Menu */}
      <Menu
        anchorEl={notifAnchor}
        open={Boolean(notifAnchor)}
        onClose={() => setNotifAnchor(null)}
        slotProps={{ paper: { sx: { width: 270, borderRadius: 2.5, border: '1px solid #E2E8F0' } } }}
      >
        <Box sx={{ px: 2, py: 1, fontSize: '13px', fontWeight: 700 }}>Workspace Notifications</Box>
        <Divider />
        <MenuItem onClick={() => { setNotifAnchor(null); setActiveTab('inbox'); }}>
          <ListItemIcon><ChatBubbleOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Unread Conversations" />
          <Chip label={unreadCount} size="small" color="info" />
        </MenuItem>
        <MenuItem onClick={() => { setNotifAnchor(null); setActiveTab('enquiries'); }}>
          <ListItemIcon><PeopleOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Active CRM Enquiries" />
          <Chip label={pendingEnquiries} size="small" color="success" />
        </MenuItem>
      </Menu>

      {/* Help Menu */}
      <Menu
        anchorEl={helpAnchor}
        open={Boolean(helpAnchor)}
        onClose={() => setHelpAnchor(null)}
        slotProps={{ paper: { sx: { width: 265, p: 2, borderRadius: 2.5, border: '1px solid #E2E8F0' } } }}
      >
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.75 }}>SARVYA Quick Guide</Typography>
        <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 1.5, lineHeight: 1.5 }}>
          Use <strong>Ctrl+K / ⌘K</strong> to jump between modules, manage chats in <strong>Inbox</strong>, and configure store or hospitality products.
        </Typography>
        <Button
          fullWidth
          variant="outlined"
          size="small"
          onClick={() => { setHelpAnchor(null); setActiveTab('settings'); }}
        >
          View Account Settings
        </Button>
      </Menu>

      {/* Profile Menu */}
      <Menu
        anchorEl={profileAnchor}
        open={Boolean(profileAnchor)}
        onClose={() => setProfileAnchor(null)}
        slotProps={{ paper: { sx: { width: 240, borderRadius: 2.5, border: '1px solid #E2E8F0' } } }}
      >
        <Box sx={{ px: 2, py: 1.25 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{user?.name || 'Authorized User'}</Typography>
          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 0.75 }}>{user?.email || ''}</Typography>
          <Chip
            label={isPlatformAdmin ? 'Platform Super-Admin' : isWorkspaceAdmin ? 'Workspace Owner' : 'Operator'}
            size="small"
            color={isPlatformAdmin ? 'info' : 'default'}
          />
        </Box>
        <Divider />
        <MenuItem onClick={() => { setProfileAnchor(null); setActiveTab('settings'); }}>
          <ListItemIcon><SettingsOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary={isWorkspaceAdmin ? 'Team & Settings' : 'My Account & Preferences'} />
        </MenuItem>
        {isPlatformAdmin && (
          <MenuItem onClick={() => { setProfileAnchor(null); setActiveTab('admin'); }}>
            <ListItemIcon><AdminPanelSettingsOutlinedIcon fontSize="small" color="secondary" /></ListItemIcon>
            <ListItemText primary="System Admin Panel" />
          </MenuItem>
        )}
        <Divider />
        <MenuItem onClick={logout} sx={{ color: 'error.main' }}>
          <ListItemIcon><LogoutIcon fontSize="small" color="error" /></ListItemIcon>
          <ListItemText primary="Sign Out" />
        </MenuItem>
      </Menu>

      {/* Cmd/Ctrl + K Quick Navigation Dialog */}
      <Dialog
        open={commandPaletteOpen}
        onClose={closeCommandPalette}
        maxWidth="sm"
        fullWidth
        aria-labelledby="quick-search-title"
      >
        <DialogTitle id="quick-search-title" sx={{ pb: 1, fontSize: '15px', fontWeight: 700 }}>
          Quick Jump &amp; Command Search
        </DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>
          <Autocomplete
            autoHighlight
            openOnFocus
            options={permittedModules}
            groupBy={(option) => option.group}
            getOptionLabel={(option) => `${option.label} (${option.group})`}
            filterOptions={(options, { inputValue }) => {
              const q = inputValue.trim().toLowerCase();
              if (!q) return options;
              return options.filter((o) =>
                o.label.toLowerCase().includes(q) ||
                o.group.toLowerCase().includes(q) ||
                o.keywords.toLowerCase().includes(q) ||
                `#${o.id}`.includes(q)
              );
            }}
            onChange={(_, selected) => {
              if (selected?.id) {
                setActiveTab(selected.id);
                closeCommandPalette();
              }
            }}
            renderOption={(props, option) => {
              const { key, ...rest } = props;
              return (
                <Box component="li" key={key || option.id} {...rest} sx={{ display: 'flex', justifyContent: 'space-between !important', width: '100%' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{option.label}</Typography>
                  <Chip label={`#${option.id}`} size="small" sx={{ height: 20, fontSize: '11px', fontFamily: 'monospace' }} />
                </Box>
              );
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                autoFocus
                placeholder="Type a module name, e.g. Products, Inbox, Flows, Store..."
              />
            )}
          />
          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 1.5 }}>
            Tip: Press <strong>↑ / ↓</strong> and <strong>Enter</strong> to navigate, or <strong>Esc</strong> to close.
          </Typography>
        </DialogContent>
      </Dialog>

      <AddPhoneNumberModal
        isOpen={showAddPhoneModal}
        onClose={() => setShowAddPhoneModal(false)}
        onSuccess={() => {
          fetchWorkspaceContext();
          checkMetaHealth();
        }}
      />

      {/* Create Client Workspace MUI Dialog */}
      <Dialog
        open={showAddWsModal}
        onClose={() => !creatingWs && setShowAddWsModal(false)}
        maxWidth="sm"
        fullWidth
      >
        <form onSubmit={handleCreateWorkspace}>
          <DialogTitle sx={{ fontWeight: 700, fontSize: '16px' }}>
            Create New Client Workspace
          </DialogTitle>
          <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Create an isolated sub-workspace for your agency client. Client accounts have their own CRM pipelines, WhatsApp lines, and in-app experiences.
            </Typography>
            <TextField
              label="Client / Workspace Name"
              placeholder="e.g. Acme Resorts & Tours"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="URL Slug (Optional)"
              placeholder="e.g. acme-resorts"
              value={newWsSlug}
              onChange={(e) => setNewWsSlug(e.target.value)}
              helperText="Leave blank to automatically generate from name."
              fullWidth
            />
            {wsError && <Alert severity="error">{wsError}</Alert>}
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button variant="outlined" color="inherit" onClick={() => setShowAddWsModal(false)} disabled={creatingWs}>
              Cancel
            </Button>
            <Button variant="contained" type="submit" disabled={creatingWs}>
              {creatingWs ? 'Creating...' : 'Create Workspace'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
