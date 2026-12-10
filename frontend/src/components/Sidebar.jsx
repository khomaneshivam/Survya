import React, { useState, useRef } from 'react';
import {
  Box,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
  IconButton,
  Typography,
  Chip,
  Avatar,
  Divider,
  useMediaQuery
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import MenuOpenIcon from '@mui/icons-material/MenuOpen';
import MenuIcon from '@mui/icons-material/Menu';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import CloseIcon from '@mui/icons-material/Close';
import {
  LayoutDashboard,
  Users,
  FileSpreadsheet,
  GitBranch,
  MessageSquare,
  Send,
  Bot,
  BarChart3,
  BedDouble,
  ShieldCheck,
  Link2,
  Layers,
  Landmark,
  Settings,
  Plug,
  Database,
  Smartphone,
  Receipt,
  Sparkles,
  UtensilsCrossed,
  ShoppingBag,
  Stethoscope,
  Building,
  GraduationCap,
  Boxes,
  Package,
  Truck,
  Tag,
  RotateCcw,
  ChevronDown,
  Search
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePermissions, evaluateClientAbac } from './auth/Can';

export const DRAWER_WIDTH = 240;
export const DRAWER_MINI_WIDTH = 64;

const DOMAIN_NAV_ICONS = {
  HOSPITALITY: BedDouble,
  RESTAURANT_FOOD: UtensilsCrossed,
  RETAIL_ECOM: ShoppingBag,
  CLINIC_HEALTH: Stethoscope,
  SALON_WELLNESS: Sparkles,
  REAL_ESTATE: Building,
  EDUCATION_COACHING: GraduationCap,
  B2B_WHOLESALE: Boxes
};

export default function Sidebar({
  activeTab,
  setActiveTab,
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen
}) {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const {
    user,
    isPlatformAdmin,
    isWorkspaceAdmin,
    logout,
    allowedDomains = ['HOSPITALITY'],
    primaryDomain = 'HOSPITALITY',
    activeDomainProfile
  } = useAuth();

  const ActiveDomainIcon = DOMAIN_NAV_ICONS[primaryDomain] || Sparkles;
  const activeDomainLabel = activeDomainProfile?.sidebarLabel || activeDomainProfile?.shortLabel || 'My Domain';
  const workspaceDomains = Array.isArray(user?.tenant?.allowed_domains) && user.tenant.allowed_domains.length > 0
    ? user.tenant.allowed_domains
    : (user?.tenant?.primary_domain ? [user.tenant.primary_domain] : allowedDomains);
  const isWorkspaceHospitality = workspaceDomains.includes('HOSPITALITY');
  const isWorkspaceEcom = workspaceDomains.includes('RETAIL_ECOM') || workspaceDomains.includes('B2B_WHOLESALE');
  const workspacePrimaryDomain = user?.tenant?.primary_domain || primaryDomain;
  const isPrimaryEcom = workspacePrimaryDomain === 'RETAIL_ECOM' || workspacePrimaryDomain === 'B2B_WHOLESALE';
  const showHospitalityModule = Boolean(isPlatformAdmin || isWorkspaceHospitality);
  const showEcomModule = Boolean(isPlatformAdmin || isWorkspaceEcom);
  const [groupOpenMap, setGroupOpenMap] = useState({});
  const [navQuery, setNavQuery] = useState('');
  const searchInputRef = useRef(null);
  const { subject: abacSubject, policies: abacPolicies } = usePermissions();

  const rawSections = [
    {
      title: 'Operations & Messaging',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, abac: { action: 'read', resource: 'dashboard' } },
        { id: 'enquiries', label: 'CRM', icon: Users, abac: { action: 'read', resource: 'enquiry' } },
        { id: 'forms', label: 'Forms & CTAs', icon: FileSpreadsheet, abac: { action: 'read', resource: 'form' } },
        { id: 'flows', label: 'Flow Builder', icon: GitBranch, badge: 'Studio', abac: { action: 'read', resource: 'flow' } },
        { id: 'inbox', label: 'Conversations', icon: MessageSquare, abac: { action: 'read', resource: 'inbox' } },
        { id: 'broadcast', label: 'Campaigns', icon: Send, abac: { action: 'read', resource: 'campaign' } },
        { id: 'links', label: 'Chat Links', icon: Link2, abac: { action: 'read', resource: 'inbox' } },
        { id: 'ai', label: 'SARVYA AI', icon: Bot, abac: { action: 'read', resource: 'ai' } },
        { id: 'reports', label: 'Insights', icon: BarChart3, abac: { action: 'read', resource: 'report' } }
      ]
    },
    ...(showEcomModule ? [
      {
        title: 'E-Commerce Store & ERP',
        collapsible: !isPrimaryEcom,
        items: [
          { id: 'ecom_dashboard', label: 'Store Overview', icon: ShoppingBag, badge: 'ERP', abac: { action: 'read', resource: 'product' } },
          { id: 'ecom_catalog', label: 'Products & SKUs', icon: Layers, abac: { action: 'read', resource: 'product' } },
          { id: 'ecom_inventory', label: 'Stock & Warehouses', icon: Package, abac: { action: 'read', resource: 'product' } },
          { id: 'ecom_procurement', label: 'Suppliers & PO', icon: Boxes, abac: { action: 'read', resource: 'product' } },
          { id: 'ecom_orders', label: 'Orders & Shipments', icon: Truck, abac: { action: 'read', resource: 'order' } },
          { id: 'ecom_returns', label: 'Returns & Refunds', icon: RotateCcw, abac: { action: 'read', resource: 'order' } },
          { id: 'ecom_promotions', label: 'Coupons & Promos', icon: Tag, abac: { action: 'read', resource: 'product' } },
          { id: 'ecom_finance', label: 'GST, Invoices & P&L', icon: Receipt, abac: { action: 'read', resource: 'report' } },
          { id: 'ecom_settings', label: 'Store Settings', icon: Settings, abac: { action: 'read', resource: 'settings' } }
        ]
      }
    ] : []),
    {
      title: 'Industry Modules',
      collapsible: isPrimaryEcom && !isWorkspaceHospitality,
      items: [
        { id: 'domain_hub', label: activeDomainLabel, icon: ActiveDomainIcon, badge: 'Suite', abac: { action: 'read', resource: 'catalog' } },
        { id: 'masters', label: 'Masters Hub', icon: Database, badge: 'ERP', abac: { action: 'read', resource: 'catalog' } },
        { id: 'catalog', label: 'Catalog & Menu', icon: Layers, abac: { action: 'read', resource: 'catalog' } },
        { id: 'transactions', label: 'Orders & Bookings', icon: Receipt, badge: 'Live', abac: { action: 'read', resource: 'order' } },
        ...(showHospitalityModule ? [{ id: 'inventory', label: 'Hospitality', icon: BedDouble, abac: { action: 'read', resource: 'hospitality' } }] : [])
      ]
    },
    ...(isWorkspaceAdmin ? [
      {
        title: 'Workspace Controls',
        items: [
          { id: 'inapp_studio', label: 'SARVYA Studio', icon: Smartphone, badge: 'Studio', abac: { action: 'read', resource: 'settings' } },
          { id: 'connect', label: 'Connect', icon: Plug, abac: { action: 'read', resource: 'settings' } }
        ]
      }
    ] : []),
    ...(isPlatformAdmin ? [
      {
        title: 'Platform Governance',
        isAdminSection: true,
        items: [
          { id: 'admin', label: 'System Admin Panel', icon: ShieldCheck, highlight: true },
          { id: 'payouts', label: 'Payouts & Settlements', icon: Landmark }
        ]
      }
    ] : []),
    {
      title: 'Account',
      items: [
        { id: 'settings', label: isWorkspaceAdmin ? 'Team & Settings' : 'My Account', icon: Settings }
      ]
    }
  ];

  const sections = rawSections
    .map((sec) => ({
      ...sec,
      items: (sec.items || []).filter((item) => {
        if (!item.abac) return true;
        return evaluateClientAbac({
          subject: abacSubject,
          action: item.abac.action,
          resource: item.abac.resource,
          policies: abacPolicies
        });
      })
    }))
    .filter((sec) => sec.items.length > 0);

  const isMini = isDesktop && collapsed;
  const drawerWidth = isMini ? DRAWER_MINI_WIDTH : DRAWER_WIDTH;

  const handleNavigate = (id) => {
    setNavQuery('');
    const matchedSection = sections.find((sec) => (sec.items || []).some((it) => it.id === id));
    if (matchedSection) {
      setGroupOpenMap((prev) => ({ ...prev, [matchedSection.title]: { open: true, forTab: id } }));
    }
    setActiveTab(id);
    if (setMobileOpen) setMobileOpen(false);
  };

  const normalizedQuery = navQuery.trim().toLowerCase();
  const hasSearchMatch = !normalizedQuery || sections.some((sec) => sec.items.some((it) => it.label.toLowerCase().includes(normalizedQuery)));

  const drawerContent = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: 'background.paper',
        overflowX: 'hidden'
      }}
    >
      {/* Brand Header */}
      <Box
        className="workspace-brand"
        sx={{
          height: 52,
          px: isMini ? 1 : 2,
          borderBottom: '1px solid #DBE5E9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isMini ? 'center' : 'space-between',
          gap: 1,
          flexShrink: 0
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
          <Box
            sx={{
              width: 32,
              height: 32,
              borderRadius: '8px',
              bgcolor: 'primary.main',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: '15px',
              flexShrink: 0
            }}
          >
            S
          </Box>
          {!isMini && (
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="subtitle2"
                sx={{ fontWeight: 800, fontSize: '14.5px', lineHeight: 1.15, color: 'text.primary', letterSpacing: '-0.02em' }}
              >
                SARVYA
              </Typography>
              <Typography
                variant="caption"
                noWrap
                sx={{ display: 'block', color: 'text.secondary', fontSize: '11px' }}
              >
                {isPlatformAdmin ? 'System Admin Console' : isWorkspaceAdmin ? 'Workspace Admin Console' : 'Engagement Workspace'}
              </Typography>
            </Box>
          )}
        </Box>

        {isDesktop && !isMini && (
          <Tooltip title="Collapse navigation rail">
            <IconButton size="small" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar">
              <MenuOpenIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}

        {!isDesktop && mobileOpen && (
          <IconButton size="small" onClick={() => setMobileOpen(false)} aria-label="Close navigation menu">
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </Box>

      {/* Quick Navigation Filter */}
      {!isMini && (
        <label className="workspace-nav-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={searchInputRef}
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            aria-label="Filter navigation"
            placeholder="Find a page…"
          />
        </label>
      )}

      {/* Scrollable Navigation Rail */}
      <Box className="workspace-navigation" sx={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', px: isMini ? 0.75 : 1.25, py: 1.25 }}>
        {isMini && (
          <Box sx={{ display: 'flex', justifyContent: 'center', mb: 1.5 }}>
            <Tooltip title="Expand navigation rail" placement="right">
              <IconButton size="small" onClick={() => setCollapsed(false)} aria-label="Expand sidebar">
                <MenuIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        )}

        {normalizedQuery && !hasSearchMatch && (
          <p className="workspace-nav-empty">No matching pages.</p>
        )}

        {sections.map((section, sIdx) => {
          const filteredItems = section.items.filter((it) => isMini || !normalizedQuery || it.label.toLowerCase().includes(normalizedQuery));
          if (!filteredItems.length) return null;
          const containsActive = (section.items || []).some((it) => it.id === activeTab);
          const defaultOpen = section.collapsible ? containsActive : true;
          const override = groupOpenMap[section.title];
          const useOverride = override && (!containsActive || override.forTab === activeTab);
          const isGroupOpen = isMini || Boolean(normalizedQuery) || (useOverride ? override.open : defaultOpen);
          return (
          <List
            key={section.title}
            dense
            disablePadding
            className="workspace-nav-group"
            sx={{ mb: sIdx === sections.length - 1 ? 0 : 1 }}
            subheader={
              !isMini ? (
                <li style={{ listStyle: 'none' }}>
                  <button
                    type="button"
                    className="workspace-nav-section"
                    aria-expanded={isGroupOpen}
                    onClick={() => {
                      if (normalizedQuery) setNavQuery('');
                      setGroupOpenMap((prev) => ({
                        ...prev,
                        [section.title]: { open: !isGroupOpen, forTab: activeTab }
                      }));
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: section.isAdminSection ? '#086E66' : undefined }}>
                      <span>{section.title}</span>
                      {section.isAdminSection && (
                        <Chip
                          label="ADMIN"
                          size="small"
                          sx={{
                            height: 16,
                            fontSize: '9px',
                            fontWeight: 800,
                            bgcolor: '#E5F4F0',
                            color: '#065950'
                          }}
                        />
                      )}
                    </span>
                    <ChevronDown
                      size={14}
                      className={isGroupOpen ? 'is-open' : ''}
                      style={{ transition: 'transform 150ms ease' }}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ) : null
            }
          >
            {isGroupOpen && filteredItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const button = (
                <ListItemButton
                  key={item.id}
                  selected={isActive}
                  onClick={() => handleNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  sx={{
                    borderRadius: '8px',
                    minHeight: 37,
                    mb: 0.25,
                    px: isMini ? 1 : 1.25,
                    justifyContent: isMini ? 'center' : 'flex-start',
                    color: isActive ? '#065950' : (item.highlight ? 'primary.main' : 'text.secondary'),
                    bgcolor: isActive ? '#E5F4F0' : 'transparent',
                    border: isActive ? '1px solid #B8DED5' : '1px solid transparent',
                    '&.Mui-selected': {
                      bgcolor: '#E5F4F0',
                      color: '#065950',
                      borderColor: '#B8DED5',
                      boxShadow: 'inset 3px 0 #086E66',
                      fontWeight: 600,
                      '&:hover': {
                        bgcolor: '#D6EFE9'
                      }
                    },
                    '&:hover': {
                      bgcolor: '#F5F8F9',
                      color: '#14242B'
                    }
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: isMini ? 0 : 30,
                      color: 'inherit',
                      justifyContent: 'center'
                    }}
                  >
                    <Icon size={17} strokeWidth={isActive ? 2.2 : 1.75} />
                  </ListItemIcon>
                  {!isMini && (
                    <>
                      <ListItemText
                        primary={item.label}
                        slotProps={{
                          primary: {
                            fontSize: '13px',
                            fontWeight: isActive ? 600 : 500,
                            noWrap: true
                          }
                        }}
                      />
                      {item.badge && (
                        <Chip
                          label={item.badge}
                          size="small"
                          sx={{
                            height: 18,
                            fontSize: '9.5px',
                            fontWeight: 700,
                            ml: 0.75,
                            bgcolor: isActive ? '#C5EFE5' : '#EEF3F5',
                            color: isActive ? '#065950' : '#435662'
                          }}
                        />
                      )}
                    </>
                  )}
                </ListItemButton>
              );

              return isMini ? (
                <Tooltip key={item.id} title={item.label} placement="right">
                  {button}
                </Tooltip>
              ) : (
                button
              );
            })}
          </List>
          );
        })}
      </Box>

      <Divider />

      {/* Workspace User Footer */}
      <Box
        className="workspace-user"
        sx={{
          p: isMini ? 1 : 1.5,
          bgcolor: '#F8FAFB',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isMini ? 'center' : 'space-between',
          gap: 1,
          flexShrink: 0
        }}
      >
        {!isMini && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.15, minWidth: 0 }}>
            <Avatar
              sx={{
                width: 32,
                height: 32,
                fontSize: '12.5px',
                fontWeight: 700,
                bgcolor: isPlatformAdmin ? 'primary.main' : '#E5F4F0',
                color: isPlatformAdmin ? '#FFFFFF' : '#065950',
                border: '1px solid #B8DED5'
              }}
            >
              {(user?.name || 'U').charAt(0).toUpperCase()}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap sx={{ fontSize: '12.5px', fontWeight: 600, color: 'text.primary' }}>
                {user?.name || 'Operator'}
              </Typography>
              <Typography
                variant="caption"
                noWrap
                sx={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: isPlatformAdmin || isWorkspaceAdmin ? 600 : 400,
                  color: isPlatformAdmin ? 'primary.main' : 'text.secondary'
                }}
              >
                {isPlatformAdmin ? 'Platform Super-Admin' : isWorkspaceAdmin ? 'Workspace Owner' : 'Workspace Agent'}
              </Typography>
            </Box>
          </Box>
        )}

        <Tooltip title="Sign out" placement={isMini ? 'right' : 'top'}>
          <IconButton size="small" onClick={logout} aria-label="Sign out" sx={{ color: 'text.secondary' }}>
            <LogoutOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );

  if (isDesktop) {
    return (
      <Drawer
        variant="permanent"
        open
        aria-label="Workspace navigation"
        slotProps={{
          paper: {
            component: 'aside',
            'aria-label': 'Workspace navigation'
          }
        }}
        sx={{
          width: drawerWidth,
          flexShrink: 0,
          transition: theme.transitions.create('width', {
            easing: theme.transitions.easing.sharp,
            duration: 180
          }),
          '& .MuiDrawer-paper': {
            width: drawerWidth,
            boxSizing: 'border-box',
            overflowX: 'hidden',
            borderRight: '1px solid #DBE5E9',
            transition: theme.transitions.create('width', {
              easing: theme.transitions.easing.sharp,
              duration: 180
            })
          }
        }}
      >
        {drawerContent}
      </Drawer>
    );
  }

  return (
    <Drawer
      variant="temporary"
      open={Boolean(mobileOpen)}
      onClose={() => setMobileOpen && setMobileOpen(false)}
      ModalProps={{ keepMounted: true }}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-modal': true,
          'aria-label': 'Workspace navigation',
          sx: {
            width: DRAWER_WIDTH,
            boxSizing: 'border-box',
            borderRight: '1px solid #DBE5E9'
          }
        }
      }}
    >
      {drawerContent}
    </Drawer>
  );
}
