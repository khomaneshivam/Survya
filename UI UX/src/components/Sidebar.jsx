import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  LayoutDashboard,
  Users,
  GitBranch,
  MessageSquare,
  BotMessageSquare,
  Send,
  Bot,
  BarChart3,
  BedDouble,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  X,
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
  RotateCcw, ChevronDown, Search
} from 'lucide-react';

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
  const {
    user,
    isPlatformAdmin,
    isWorkspaceAdmin,
    logout,
    allowedDomains = ['HOSPITALITY'],
    primaryDomain = 'HOSPITALITY',
    activeDomainProfile
  } = useAuth();

  const [closed, setClosed] = useState({});
  const [query, setQuery] = useState('');
  const sidebarRef = useRef(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement;
    const sidebar = sidebarRef.current;
    sidebar?.querySelector('.workspace-nav-search input')?.focus();
    function handleKey(event) {
      if (event.key === 'Escape') setMobileOpen(false);
      if (event.key !== 'Tab' || !sidebar) return;
      const focusable = [...sidebar.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter(el => el.getClientRects().length);
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); }
      if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0]?.focus(); }
    }
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); if (previous instanceof HTMLElement) previous.focus(); };
  }, [mobileOpen, setMobileOpen]);

  const ActiveDomainIcon = DOMAIN_NAV_ICONS[primaryDomain] || Sparkles;
  const activeDomainLabel = activeDomainProfile?.sidebarLabel || activeDomainProfile?.shortLabel || 'My Domain';
  const showHospitalityModule = Boolean(isPlatformAdmin || allowedDomains.includes('HOSPITALITY'));
  const showEcomModule = Boolean(isPlatformAdmin || allowedDomains.includes('RETAIL_ECOM') || allowedDomains.includes('B2B_WHOLESALE'));

  // Role-based segmented navigation (Platform Super-Admin vs Workspace Owner vs Employee)
  const sections = [
    {
      title: 'Workspace',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
        { id: 'inbox', label: 'Inbox', icon: MessageSquare },
        { id: 'enquiries', label: 'CRM & Leads', icon: Users },
        { id: 'broadcast', label: 'Campaigns', icon: Send },
        { id: 'reports', label: 'Reports', icon: BarChart3 }
      ]
    },
    {
      title: 'Tools',
      items: [
        { id: 'flows', label: 'Flow Builder', icon: GitBranch },
        ...(isWorkspaceAdmin ? [{ id: 'autoreply', label: 'Automation Studio', icon: BotMessageSquare }] : []),
        { id: 'links', label: 'Chat Links', icon: Link2 },
        { id: 'ai', label: 'AI Assistant', icon: Bot }
      ]
    },
    ...(showEcomModule ? [
      {
        title: 'E-commerce',
        items: [
          { id: 'ecom_dashboard', label: 'Store Overview', icon: ShoppingBag, badge: 'ERP' },
          { id: 'ecom_catalog', label: 'Products & SKUs', icon: Layers },
          { id: 'ecom_inventory', label: 'Stock & Warehouses', icon: Package },
          { id: 'ecom_procurement', label: 'Suppliers & PO', icon: Boxes },
          { id: 'ecom_orders', label: 'Orders & Shipments', icon: Truck },
          { id: 'ecom_returns', label: 'Returns & Refunds', icon: RotateCcw },
          { id: 'ecom_promotions', label: 'Coupons & Promos', icon: Tag },
          { id: 'ecom_finance', label: 'GST, Invoices & P&L', icon: Receipt },
          { id: 'ecom_settings', label: 'Store Settings', icon: Settings }
        ]
      }
    ] : []),
    {
      title: 'Business operations',
      items: [
        { id: 'domain_hub', label: activeDomainLabel, icon: ActiveDomainIcon, badge: 'Suite' },
        { id: 'masters', label: 'Masters Hub', icon: Database, badge: 'ERP' },
        { id: 'catalog', label: 'Catalog & Menu', icon: Layers },
        { id: 'transactions', label: 'Orders & Bookings', icon: Receipt, badge: 'Live' },
        ...(showHospitalityModule ? [{ id: 'inventory', label: 'Hospitality', icon: BedDouble }] : [])
      ]
    },
    ...(isWorkspaceAdmin ? [
      {
        title: 'Setup',
        items: [
          { id: 'inapp_studio', label: 'Experience Studio', icon: Smartphone, badge: 'Studio' },
          { id: 'connect', label: 'Integrations', icon: Plug }
        ]
      }
    ] : []),
    ...(isPlatformAdmin ? [
      {
        title: 'Platform admin',
        isAdminSection: true,
        items: [
          { id: 'admin', label: 'System Admin', icon: ShieldCheck, highlight: true },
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

  function handleNavigate(id) {
    setQuery('');
    const group = sections.find(section => section.items.some(item => item.id === id));
    if (group) setClosed(prev => ({ ...prev, [group.title]: true }));
    setActiveTab(id);
    if (setMobileOpen) setMobileOpen(false);
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="mobile-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`app-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        ref={sidebarRef}
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label="Workspace navigation"
      >
        {/* Brand Header */}
        <div className="workspace-brand" style={{
          height: 'var(--topbar-height)',
          paddingInline: collapsed ? '12px' : '16px',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: '8px',
          flexShrink: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div style={{
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              background: 'var(--sarvya-blue)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: '14px',
              flexShrink: 0
            }}>
              S
            </div>

            {!collapsed && (
              <div style={{ minWidth: 0 }}>
                <div style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 700,
                  fontSize: '15px',
                  color: 'var(--text-primary)',
                  letterSpacing: '-0.02em',
                  lineHeight: 1.1
                }}>
                  SARVYA
                </div>
                <div style={{
                  fontSize: '11px',
                  color: 'var(--text-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {isPlatformAdmin ? 'System Admin Console' : isWorkspaceAdmin ? 'Workspace Admin Console' : 'Engagement Workspace'}
                </div>
              </div>
            )}
          </div>

          {!collapsed && (
            <button
              type="button"
              className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm sidebar-collapse-btn"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              style={{ padding: '5px' }}
            >
              <PanelLeftClose size={16} />
            </button>
          )}

          {mobileOpen && (
            <button
              type="button"
              className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              style={{ padding: '5px' }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {!collapsed && <label className="workspace-nav-search">
          <Search size={15} aria-hidden="true"/>
          <input value={query} onChange={event => setQuery(event.target.value)} aria-label="Filter navigation" placeholder="Find a page…"/>
        </label>}
        <div className="workspace-navigation">

          {collapsed && (
            <button
              type="button"
              className="sidebar-nav-btn sidebar-collapse-btn"
              onClick={() => setCollapsed(false)}
              data-tooltip="Expand sidebar"
              aria-label="Expand sidebar"
              style={{ color: 'var(--text-secondary)' }}
            >
              <PanelLeftOpen size={17} />
            </button>
          )}

          {query.trim() && !sections.some(section => section.items.some(item => item.label.toLowerCase().includes(query.trim().toLowerCase()))) && <p className="workspace-nav-empty">No matching pages.</p>}
          {sections.map((section, index) => {
            const items = section.items.filter(item => collapsed || item.label.toLowerCase().includes(query.trim().toLowerCase()));
            if (!items.length) return null;
            const selected = section.items.some(item => item.id === activeTab);
            const open = collapsed || Boolean(query.trim()) || (closed[section.title] ?? (index < 2 || selected));
            return (
            <div key={section.title} className="workspace-nav-group">
              {!collapsed && <button type="button" className="workspace-nav-section" aria-expanded={open}
                onClick={() => { setQuery(''); setClosed(prev => ({ ...prev, [section.title]: !open })); }}>
                <span>{section.title}</span><ChevronDown size={14} className={open ? 'is-open' : ''} aria-hidden="true"/>
              </button>}
              {open && <nav aria-label={section.title}>
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      className={`sidebar-nav-btn ${isActive ? 'is-active' : ''}`}
                      style={item.highlight && !isActive ? {
                        color: 'var(--sarvya-blue)',
                        fontWeight: 600
                      } : undefined}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                        <Icon size={17} strokeWidth={isActive ? 2.1 : 1.75} style={{ flexShrink: 0 }} />
                        {!collapsed && (
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.label}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </nav>}
            </div>
          ); })}
        </div>

        {/* Workspace User Footer */}
        <div className="workspace-user" style={{
          padding: collapsed ? '12px 10px' : '12px 14px',
          borderTop: '1px solid var(--border-color)',
          background: 'var(--bg-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: '8px'
        }}>
          {!collapsed && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                background: isPlatformAdmin ? 'var(--sarvya-blue)' : 'var(--sarvya-blue-soft)',
                border: isPlatformAdmin ? '1px solid var(--sarvya-blue)' : '1px solid var(--sarvya-blue-border)',
                color: isPlatformAdmin ? '#FFFFFF' : 'var(--sarvya-blue)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '12.5px',
                fontWeight: 700,
                flexShrink: 0
              }}>
                {(user?.name || 'U').charAt(0).toUpperCase()}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {user?.name || 'Operator'}
                </div>
                <div style={{
                  fontSize: '11px',
                  color: isPlatformAdmin ? 'var(--sarvya-blue)' : 'var(--text-muted)',
                  fontWeight: isPlatformAdmin || isWorkspaceAdmin ? 600 : 400
                }}>
                  {isPlatformAdmin ? 'Platform Super-Admin' : isWorkspaceAdmin ? 'Workspace Owner' : 'Workspace Agent'}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={logout}
            className="sarvya-btn sarvya-btn-ghost sarvya-btn-sm"
            title="Sign out"
            aria-label="Sign out"
            style={{ padding: '6px' }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>
    </>
  );
}
