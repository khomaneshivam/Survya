import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  PageHeader,
  Tabs,
  VerticalTabsLayout,
  Card,
  CardHeader,
  CardBody,
  Badge,
  Button,
  Modal,
  DataTable,
  HelpTip
} from '../components/ui';
import {
  User,
  Key,
  Smartphone,
  Save,
  CheckCircle2,
  AlertCircle,
  Bot,
  Clock,
  Shield,
  ShieldCheck,
  RefreshCw,
  Plus,
  KeyRound,
  ExternalLink,
  Copy,
  Star,
  CreditCard,
  FileText,
  Download,
  Sparkles,
  Zap,
  Users,
  Trash2,
  Activity,
  Boxes
} from 'lucide-react';
import {
  Box as MuiBox,
  Card as MuiCard,
  CardContent as MuiCardContent,
  Chip as MuiChip,
  Switch as MuiSwitch,
  FormControlLabel as MuiFormControlLabel,
  Typography as MuiTypography,
  Button as MuiButton
} from '@mui/material';
import { useFeedback } from '../components/ui';
import { formatIndianDate } from '../utils/indianTime';
import { getAuthHeaders } from '../utils/apiAuth';
import AddPhoneNumberModal from '../components/AddPhoneNumberModal';
import AccessControlTab from '../components/settings/AccessControlTab';
import { queryClient } from '../state/queryClient';
import {
  ChangeWhatsAppLineModal,
  DisconnectWhatsAppLineModal,
  RemoveWhatsAppLineModal,
  dispatchWhatsAppLinesChanged,
  isLineActive
} from '../components/whatsapp/WhatsAppLineLifecycleModals';

export default function SettingsPage() {
  const { user, token, refreshUser, isWorkspaceAdmin, isPlatformAdmin, allowedDomains = ['HOSPITALITY'], primaryDomain = 'HOSPITALITY' } = useAuth();
  const { toast } = useFeedback();
  const [activeTab, setActiveTab] = useState(() => (isWorkspaceAdmin ? 'lines' : 'profile')); // lines | modules | team | billing | profile | security | autoreply
  const [savingProfile, setSavingProfile] = useState(false);
  const [successMsg, setSuccessMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  // Profile Form
  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    email: user?.email || '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  // Phone Lines Registry
  const [phoneNumbers, setPhoneNumbers] = useState([]);

  // WhatsApp Commands State (backed by tenant_commands & team_members)
  const [waCommands, setWaCommands] = useState([]);
  const [authorizedStaffPhones, setAuthorizedStaffPhones] = useState([]);
  const [loadingCommands, setLoadingCommands] = useState(false);
  const [savingCommands, setSavingCommands] = useState(false);
  const [loadingPhones, setLoadingPhones] = useState(true);
  const [testingLineId, setTestingLineId] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [settingDefaultId, setSettingDefaultId] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addModalInitialData, setAddModalInitialData] = useState(null);
  const [changeLineTarget, setChangeLineTarget] = useState(null);
  const [disconnectLineTarget, setDisconnectLineTarget] = useState(null);
  const [removeLineTarget, setRemoveLineTarget] = useState(null);
  const [reconnectingId, setReconnectingId] = useState(null);

  // Update Permanent Token Modal State
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [tokenModalPhone, setTokenModalPhone] = useState(null);
  const [tokenInput, setTokenInput] = useState('');
  const [savingToken, setSavingToken] = useState(false);
  const [tokenModalError, setTokenModalError] = useState(null);

  // Auto Reply Settings
  const [autoReplySettings, setAutoReplySettings] = useState({
    autoReplyEnabled: true,
    autoReplyMode: 'ONCE_PER_CONTACT',
    autoReplyMessage: ''
  });
  const [savingAutoReply, setSavingAutoReply] = useState(false);

  // Google Review Booster Settings
  const [reviewBoosterForm, setReviewBoosterForm] = useState({
    google_review_url: '',
    review_booster_enabled: false,
    review_delay_hours: 24,
    review_template_name: ''
  });
  const [loadingReviewBooster, setLoadingReviewBooster] = useState(false);
  const [savingReviewBooster, setSavingReviewBooster] = useState(false);

  // Billing & Subscriptions State
  const [billingData, setBillingData] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState('GROWTH');
  const [billingCycle, setBillingCycle] = useState('MONTHLY');
  const [customerStateCode, setCustomerStateCode] = useState('27');
  const [checkoutGstin, setCheckoutGstin] = useState('');
  const [checkoutAddress, setCheckoutAddress] = useState('');
  const [checkoutBreakdown, setCheckoutBreakdown] = useState(null);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [processingCheckout, setProcessingCheckout] = useState(false);

  // Workspace Team State (/api/v1/workspace/users)
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [invitingMember, setInvitingMember] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    workspaceRole: 'AGENT',
    permissionFlags: {
      manage_team: false,
      manage_forms: false,
      manage_workflows: false,
      manage_enquiries: true,
      view_audit_logs: false,
      send_broadcasts: false
    }
  });
  const [editingMember, setEditingMember] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [auditFilterAction, setAuditFilterAction] = useState('');
  const [auditFilterSearch, setAuditFilterSearch] = useState('');
  const [waUsageData, setWaUsageData] = useState(null);
  const [loadingWaUsage, setLoadingWaUsage] = useState(false);
  const [waUsageFrom, setWaUsageFrom] = useState('');
  const [waUsageTo, setWaUsageTo] = useState('');
  const [domainAccessState, setDomainAccessState] = useState(null);
  const [loadingModules, setLoadingModules] = useState(false);
  const [activatingDomain, setActivatingDomain] = useState('');

  function flashSuccess(msg) {
    setSuccessMsg(msg);
    toast(msg, 'success');
    setTimeout(() => setSuccessMsg(null), 4000);
  }

  function flashError(msg) {
    setErrorMsg(msg);
    toast(msg, 'error');
    setTimeout(() => setErrorMsg(null), 5000);
  }

  const loadDomainModules = useCallback(async () => {
    if (!token || !isWorkspaceAdmin) return;
    setLoadingModules(true);
    try {
      const res = await fetch('/api/v1/studio/domain-access', {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success && data.data) {
        setDomainAccessState(data.data);
      }
    } catch (_) {
      // Ignore transient module list failure
    } finally {
      setLoadingModules(false);
    }
  }, [token, isWorkspaceAdmin]);

  async function handleToggleDomainModule(domainCode, makePrimary = false) {
    setActivatingDomain(domainCode);
    try {
      const res = await fetch('/api/v1/studio/domain-access/activate', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ domain: domainCode, makePrimary })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Unable to update active workspace modules');
      }
      if (data.data) setDomainAccessState(data.data);
      if (typeof refreshUser === 'function') await refreshUser();
      await loadDomainModules();
      flashSuccess(`${domainCode.replace(/_/g, ' ')} module updated for workspace navigation.`);
    } catch (err) {
      flashError(err.message || 'Failed to switch industry module');
    } finally {
      setActivatingDomain('');
    }
  }

  const [billingError, setBillingError] = useState(null);

  const loadBillingData = useCallback(async () => {
    if (!token) {
      setLoadingBilling(false);
      return;
    }
    setLoadingBilling(true);
    setBillingError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const headers = getAuthHeaders(token);
      const [subRes, invRes] = await Promise.all([
        fetch('/api/v1/billing/subscription', { headers, signal: controller.signal }),
        fetch('/api/v1/billing/invoices', { headers, signal: controller.signal })
      ]);
      const subData = subRes.ok ? await subRes.json().catch(() => ({})) : {};
      const invData = invRes.ok ? await invRes.json().catch(() => ({})) : {};
      if (subData.success && subData.data) {
        setBillingData(subData.data);
      } else {
        setBillingError(subData.message || `Subscription status unavailable (${subRes.status})`);
      }
      if (invData.success) setInvoices(invData.data || []);
    } catch (err) {
      console.warn('[Billing] Failed to load billing telemetry:', err);
      setBillingError(err.name === 'AbortError' ? 'Billing telemetry timed out. Showing workspace defaults.' : 'Unable to reach billing service.');
    } finally {
      clearTimeout(timer);
      setLoadingBilling(false);
    }
  }, [token]);

  const loadTeamMembers = useCallback(async () => {
    if (!token || !isWorkspaceAdmin) return;
    setLoadingTeam(true);
    try {
      const res = await fetch('/api/v1/workspace/users', {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setTeamMembers(data.data);
      }
    } catch (err) {
      console.warn('[WorkspaceTeam] Failed to load members:', err);
    } finally {
      setLoadingTeam(false);
    }
  }, [token, isWorkspaceAdmin]);

  const loadReviewBoosterSettings = useCallback(async () => {
    if (!token || !isWorkspaceAdmin) return;
    setLoadingReviewBooster(true);
    try {
      const res = await fetch('/api/v1/settings/review-booster', {
        headers: getAuthHeaders(token)
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setReviewBoosterForm({
          google_review_url: json.data.google_review_url || '',
          review_booster_enabled: Boolean(json.data.review_booster_enabled),
          review_delay_hours: Number(json.data.review_delay_hours || 24),
          review_template_name: json.data.review_template_name || ''
        });
      }
    } catch (_) {} finally {
      setLoadingReviewBooster(false);
    }
  }, [token, isWorkspaceAdmin]);

  const handleSaveReviewBooster = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    setSavingReviewBooster(true);
    try {
      const res = await fetch('/api/v1/settings/review-booster', {
        method: 'PUT',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          google_review_url: String(reviewBoosterForm.google_review_url || '').trim(),
          review_booster_enabled: Boolean(reviewBoosterForm.review_booster_enabled),
          review_delay_hours: Number(reviewBoosterForm.review_delay_hours || 24),
          review_template_name: String(reviewBoosterForm.review_template_name || '').trim()
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Unable to save Google Review Booster settings.');
      }
      if (json.data) {
        setReviewBoosterForm({
          google_review_url: json.data.google_review_url || '',
          review_booster_enabled: Boolean(json.data.review_booster_enabled),
          review_delay_hours: Number(json.data.review_delay_hours || 24),
          review_template_name: json.data.review_template_name || ''
        });
      }
      flashSuccess('Google Review Booster settings saved.');
    } catch (err) {
      flashError(err.message);
    } finally {
      setSavingReviewBooster(false);
    }
  };

  const loadWhatsappCommands = useCallback(async () => {
    if (!token || !isWorkspaceAdmin) return;
    setLoadingCommands(true);
    try {
      const res = await fetch('/api/v1/commands?includeInactive=true', {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success) {
        setWaCommands(Array.isArray(data.commands) ? data.commands : []);
        setAuthorizedStaffPhones(Array.isArray(data.authorizedStaff) ? data.authorizedStaff : []);
      }
    } catch (err) {
      console.warn('[WhatsAppCommands] Failed to load commands:', err);
    } finally {
      setLoadingCommands(false);
    }
  }, [token, isWorkspaceAdmin]);

  const handleSaveWhatsappCommands = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setSavingCommands(true);
    try {
      const payload = waCommands.map((cmd) => ({
        id: cmd.id,
        keyword: cmd.keyword,
        aliases: Array.isArray(cmd.aliases) ? cmd.aliases : [],
        audience: cmd.audience,
        action_type: cmd.action_type,
        response_template: cmd.response_template || null,
        is_active: cmd.is_active ? 1 : 0
      }));
      const res = await fetch('/api/v1/commands/bulk', {
        method: 'PUT',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ commands: payload })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save WhatsApp commands');
      }
      if (Array.isArray(data.commands)) setWaCommands(data.commands);
      if (Array.isArray(data.authorizedStaff)) setAuthorizedStaffPhones(data.authorizedStaff);
      flashSuccess('WhatsApp commands saved successfully.');
    } catch (err) {
      flashError(err.message);
    } finally {
      setSavingCommands(false);
    }
  };

  const loadAuditLogs = useCallback(async () => {
    if (!token) return;
    setLoadingAuditLogs(true);
    try {
      const qs = new URLSearchParams({ limit: '60' });
      if (auditFilterAction.trim()) qs.set('action', auditFilterAction.trim());
      if (auditFilterSearch.trim()) qs.set('search', auditFilterSearch.trim());
      const res = await fetch(`/api/v1/workspace/audit-logs?${qs.toString()}`, { headers: getAuthHeaders(token) });
      const data = await res.json();
      if (data.success) setAuditLogs(Array.isArray(data.data) ? data.data : []);
    } catch (_) {} finally { setLoadingAuditLogs(false); }
  }, [token, auditFilterAction, auditFilterSearch]);

  const loadWaUsage = useCallback(async () => {
    if (!token) return;
    setLoadingWaUsage(true);
    try {
      const qs = new URLSearchParams();
      if (waUsageFrom) qs.set('dateFrom', waUsageFrom);
      if (waUsageTo) qs.set('dateTo', waUsageTo);
      const res = await fetch(`/api/v1/whatsapp/usage?${qs.toString()}`, { headers: getAuthHeaders(token) });
      const data = await res.json();
      if (data.success) setWaUsageData(data);
    } catch (_) {} finally { setLoadingWaUsage(false); }
  }, [token, waUsageFrom, waUsageTo]);

  useEffect(() => {
    if (!isWorkspaceAdmin && ['lines', 'modules', 'team', 'access_control', 'billing', 'autoreply', 'commands', 'reviews', 'audit', 'wa_usage'].includes(activeTab)) {
      setActiveTab('profile');
    }
    if (activeTab === 'reviews' && isWorkspaceAdmin) {
      loadReviewBoosterSettings();
    }
    if (activeTab === 'modules' && isWorkspaceAdmin) {
      loadDomainModules();
    }
    if (activeTab === 'billing' && isWorkspaceAdmin) {
      loadBillingData();
    }
    if (activeTab === 'team' && isWorkspaceAdmin) {
      loadTeamMembers();
    }
    if (activeTab === 'commands' && isWorkspaceAdmin) {
      loadWhatsappCommands();
    }
    if (activeTab === 'audit' && isWorkspaceAdmin) {
      loadAuditLogs();
    }
    if (activeTab === 'wa_usage' && isWorkspaceAdmin) {
      loadWaUsage();
    }
  }, [activeTab, isWorkspaceAdmin, loadDomainModules, loadBillingData, loadTeamMembers, loadWhatsappCommands, loadReviewBoosterSettings, loadAuditLogs, loadWaUsage]);

  useEffect(() => {
    if (user) {
      setProfileForm((prev) => ({
        ...prev,
        name: user.name || '',
        phone: user.phone || '',
        email: user.email || ''
      }));
    }
  }, [user]);

  // Load All Registered Phone Lines
  const loadPhoneNumbers = useCallback(async () => {
    setLoadingPhones(true);
    try {
      const res = await fetch('/api/phone-numbers', {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setPhoneNumbers(data.data);
      }
    } catch (e) {
      console.warn('Failed to load phone numbers:', e);
    } finally {
      setLoadingPhones(false);
    }
  }, [token]);

  // Load Auto-reply settings (tenant-scoped)
  const loadAutoReplySettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/auto-reply', {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success && data.data) {
        const s = data.data;
        setAutoReplySettings({
          autoReplyEnabled: s.autoReplyEnabled ?? s.enabled ?? true,
          autoReplyMode: s.autoReplyMode || s.mode || 'ONCE_PER_CONTACT',
          autoReplyMessage: s.autoReplyMessage ?? s.fallbackMessage ?? s.message ?? ''
        });
      }
    } catch (e) {}
  }, [token]);

  useEffect(() => {
    if (isWorkspaceAdmin) {
      loadPhoneNumbers();
      loadAutoReplySettings();
    } else {
      setLoadingPhones(false);
    }
  }, [isWorkspaceAdmin, loadPhoneNumbers, loadAutoReplySettings]);

  // Test live connection with Meta Graph API
  async function handleTestLine(line) {
    setTestingLineId(line.id);
    setTestResult(null);
    const startTime = Date.now();
    try {
      const res = await fetch(`/api/phone-numbers/${line.id}/test`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' })
      });
      const latency = Date.now() - startTime;
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to verify with Meta Graph API.');
      }
      setTestResult({
        id: line.id,
        success: true,
        latency,
        message: data.message || `Connected to ${line.display_name} in ${latency}ms.`
      });
      flashSuccess(`✓ Verified with Meta: '${line.display_name}' (${data.data?.phone_number || line.phone_number}) is ${data.data?.status || 'ACTIVE'} (${latency}ms)!`);
      if (data.data && typeof data.data === 'object') {
        setPhoneNumbers((prev) => prev.map((p) => (p.id === line.id ? { ...p, ...data.data } : p)));
      }
      dispatchWhatsAppLinesChanged({ action: 'verified', lineId: line.id });
      loadPhoneNumbers();
    } catch (err) {
      setTestResult({
        id: line.id,
        success: false,
        message: err.message
      });
      flashError(`Meta Connection Error: ${err.message}`);
    } finally {
      setTestingLineId(null);
    }
  }

  // Set line as Default sender
  async function handleSetDefault(id) {
    setSettingDefaultId(id);
    try {
      const res = await fetch(`/api/phone-numbers/${id}/default`, {
        method: 'POST',
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        flashSuccess(data.message || 'Primary default sender line updated.');
        loadPhoneNumbers();
      } else {
        flashError(data.message || 'Failed to set default sender line.');
      }
    } catch (err) {
      flashError(err.message);
    } finally {
      setSettingDefaultId(null);
    }
  }

  // Open Update Token Modal
  function handleOpenTokenModal(phone) {
    setTokenModalPhone(phone);
    setTokenInput('');
    setTokenModalError(null);
    setTokenModalOpen(true);
  }

  // Submit Update Permanent Token
  async function handleSaveToken(e) {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setTokenModalError('Please enter a valid Meta Bearer Access Token.');
      return;
    }
    setSavingToken(true);
    setTokenModalError(null);
    try {
      const res = await fetch(`/api/phone-numbers/${tokenModalPhone.id}/token`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          token: tokenInput.trim(),
          tokenType: 'PERMANENT'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Meta rejected the token. Please check token permissions.');
      }
      flashSuccess(data.message || 'Permanent token verified and saved successfully!');
      if (data.data && typeof data.data === 'object') {
        setPhoneNumbers((prev) => prev.map((p) => (p.id === tokenModalPhone.id ? { ...p, ...data.data } : p)));
      }
      dispatchWhatsAppLinesChanged({ action: 'token_updated', lineId: tokenModalPhone.id });
      setTokenModalOpen(false);
      setTokenModalPhone(null);
      setTokenInput('');
      loadPhoneNumbers();
    } catch (err) {
      setTokenModalError(err.message);
    } finally {
      setSavingToken(false);
    }
  }

  async function handleReconnectLine(line) {
    if (!line?.id) return;
    setReconnectingId(line.id);
    try {
      const res = await fetch(`/api/v1/whatsapp/lines/${encodeURIComponent(line.id)}/reconnect`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to reconnect WhatsApp line');
      flashSuccess('WhatsApp Business line reconnected and active.');
      dispatchWhatsAppLinesChanged({ action: 'reconnected', lineId: line.id });
      loadPhoneNumbers();
    } catch (err) {
      flashError(err.message);
    } finally {
      setReconnectingId(null);
    }
  }

  // Save Profile Details
  async function handleSaveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: profileForm.name,
          phone: profileForm.phone
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update profile');
      flashSuccess('Profile details updated successfully.');
      if (refreshUser) refreshUser();
    } catch (err) {
      flashError(err.message);
    } finally {
      setSavingProfile(false);
    }
  }

  // Change Password
  async function handleChangePassword(e) {
    e.preventDefault();
    if (!profileForm.currentPassword) {
      flashError('Current password is required.');
      return;
    }
    if (!profileForm.newPassword || profileForm.newPassword.length < 8) {
      flashError('New password must be at least 8 characters long.');
      return;
    }
    if (profileForm.newPassword !== profileForm.confirmPassword) {
      flashError('New password and confirmation do not match.');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          currentPassword: profileForm.currentPassword,
          newPassword: profileForm.newPassword
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to change password');
      flashSuccess('Your password has been changed successfully.');
      setProfileForm((prev) => ({
        ...prev,
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
      }));
    } catch (err) {
      flashError(err.message);
    } finally {
      setSavingProfile(false);
    }
  }

  // Save Auto Reply
  async function handleSaveAutoReply(e) {
    e.preventDefault();
    setSavingAutoReply(true);
    try {
      const res = await fetch('/api/settings/auto-reply', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          enabled: autoReplySettings.autoReplyEnabled,
          mode: autoReplySettings.autoReplyMode,
          message: autoReplySettings.autoReplyMessage
        })
      });
      const data = await res.json();
      if (data.success) {
        if (data.data) {
          setAutoReplySettings({
            autoReplyEnabled: data.data.autoReplyEnabled ?? data.data.enabled ?? true,
            autoReplyMode: data.data.autoReplyMode || data.data.mode || 'ONCE_PER_CONTACT',
            autoReplyMessage: data.data.autoReplyMessage ?? data.data.fallbackMessage ?? data.data.message ?? ''
          });
        }
        flashSuccess('Auto-reply configuration saved.');
      } else {
        flashError(data.message || 'Failed to save auto-reply settings.');
      }
    } catch (err) {
      flashError(err.message);
    } finally {
      setSavingAutoReply(false);
    }
  }

  async function handleOpenCheckout(planCode, overrides = {}) {
    const nextCycle = overrides.billingCycle || billingCycle;
    const nextStateCode = overrides.customerStateCode || customerStateCode;
    setSelectedPlan(planCode);
    setShowCheckoutModal(true);
    try {
      const res = await fetch('/api/v1/billing/checkout', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          planCode,
          billingCycle: nextCycle,
          customerStateCode: nextStateCode,
          gstin: checkoutGstin,
          billingAddress: checkoutAddress
        })
      });
      const data = await res.json();
      if (data.success) {
        setCheckoutBreakdown(data.breakdown);
        setCheckoutOrder(data);
      } else {
        setCheckoutOrder(null);
        flashError(data.message || 'Unable to prepare subscription checkout.');
      }
    } catch (e) {
      setCheckoutOrder(null);
    }
  }

  function loadRazorpaySdk() {
    if (typeof window !== 'undefined' && window.Razorpay) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(Boolean(window.Razorpay));
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }

  async function handleCompletePayment() {
    if (!checkoutOrder?.gatewayConfigured || !checkoutOrder?.key || !checkoutOrder?.orderId) {
      flashError('Razorpay checkout credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server.');
      return;
    }

    setProcessingCheckout(true);
    try {
      const sdkLoaded = await loadRazorpaySdk();
      if (!sdkLoaded || !window.Razorpay) {
        throw new Error('Unable to load Razorpay Checkout SDK. Please verify network access and try again.');
      }

      const rzp = new window.Razorpay({
        key: checkoutOrder.key,
        amount: checkoutOrder.amount,
        currency: checkoutOrder.currency || 'INR',
        name: 'SARVYA',
        description: `${selectedPlan} (${billingCycle}) Workspace Subscription`,
        order_id: checkoutOrder.orderId,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
          contact: user?.phone || ''
        },
        modal: {
          ondismiss: () => setProcessingCheckout(false)
        },
        handler: async (rzpResponse) => {
          try {
            const verifyRes = await fetch('/api/v1/billing/verify-payment', {
              method: 'POST',
              headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                planCode: selectedPlan,
                billingCycle,
                customerStateCode,
                gstin: checkoutGstin,
                billingAddress: checkoutAddress,
                razorpay_order_id: rzpResponse.razorpay_order_id || checkoutOrder.orderId,
                razorpay_payment_id: rzpResponse.razorpay_payment_id,
                razorpay_signature: rzpResponse.razorpay_signature
              })
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok || !verifyData.success) {
              throw new Error(verifyData.message || 'Payment signature verification failed.');
            }
            flashSuccess(`Subscription successfully activated! GST Tax Invoice ${verifyData.invoiceNumber} generated.`);
            setShowCheckoutModal(false);
            await loadBillingData();
            if (refreshUser) refreshUser();
          } catch (verifyErr) {
            flashError(verifyErr.message);
          } finally {
            setProcessingCheckout(false);
          }
        }
      });

      rzp.on('payment.failed', (failure) => {
        flashError(failure?.error?.description || 'Razorpay payment was cancelled or failed.');
        setProcessingCheckout(false);
      });

      rzp.open();
    } catch (err) {
      flashError(err.message);
      setProcessingCheckout(false);
    }
  }

  async function handleInviteMember(e) {
    e.preventDefault();
    setInvitingMember(true);
    try {
      const res = await fetch('/api/v1/workspace/users', {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(inviteForm)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to add team member.');
      }
      flashSuccess(data.message || 'Team member added to workspace.');
      setShowInviteModal(false);
      setInviteForm({
        name: '',
        email: '',
        phone: '',
        password: '',
        workspaceRole: 'AGENT',
        permissionFlags: { manage_team: false, manage_forms: false, manage_workflows: false, manage_enquiries: true, view_audit_logs: false, send_broadcasts: false }
      });
      loadTeamMembers();
    } catch (err) {
      flashError(err.message);
    } finally {
      setInvitingMember(false);
    }
  }

  async function handleSaveMemberRoleAndPerms(e) {
    e.preventDefault();
    if (!editingMember) return;
    try {
      const res = await fetch(`/api/v1/workspace/users/${editingMember.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          workspaceRole: editingMember.workspaceRole,
          permissionFlags: editingMember.permissionFlags || {}
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update role.');
      flashSuccess(`Updated role & permissions for ${editingMember.name}.`);
      setEditingMember(null);
      loadTeamMembers();
    } catch (err) {
      flashError(err.message);
    }
  }

  async function handleToggleMemberStatus(member) {
    const nextStatus = member.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      const res = await fetch(`/api/v1/workspace/users/${member.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: nextStatus })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to update status.');
      flashSuccess(`Updated ${member.name} to ${nextStatus}.`);
      loadTeamMembers();
    } catch (err) {
      flashError(err.message);
    }
  }

  async function handleRemoveMember(member) {
    try {
      const res = await fetch(`/api/v1/workspace/users/${member.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to remove team member.');
      flashSuccess(data.message || 'Team member removed.');
      loadTeamMembers();
      queryClient.invalidateQueries({ queryKey: ['survya', 'team'] });
    } catch (err) {
      flashError(err.message);
    }
  }

  const tabs = isWorkspaceAdmin
    ? [
        { id: 'lines', label: 'WhatsApp Sender Lines & Tokens', icon: Smartphone },
        { id: 'modules', label: 'Industry Modules', icon: Boxes },
        { id: 'access_control', label: 'Access Control', icon: Shield },
        { id: 'team', label: 'Team & Access', icon: Users },
        { id: 'billing', label: 'Billing & GST Invoices', icon: CreditCard },
        { id: 'profile', label: 'My Profile', icon: User },
        { id: 'security', label: 'Security & Password', icon: Key },
        { id: 'autoreply', label: 'Inbound Auto-Reply', icon: Bot },
        { id: 'commands', label: 'WhatsApp Commands', icon: Zap },
        { id: 'reviews', label: 'Google Reviews', icon: Star },
        { id: 'wa_usage', label: 'WhatsApp Usage', icon: Activity }
      ]
    : [
        { id: 'profile', label: 'My Profile', icon: User },
        { id: 'security', label: 'Security & Password', icon: Key }
      ];

  const teamColumns = useMemo(() => [
    {
      key: 'name',
      header: 'Member',
      sortable: true,
      render: (v, m) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{v}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{m.email}</div>
        </div>
      )
    },
    {
      key: 'workspaceRole',
      header: 'Workspace Role',
      render: (v) => <Badge variant={v === 'OWNER' || v === 'ADMIN' ? 'info' : 'neutral'}>{v || 'USER'}</Badge>
    },
    {
      key: 'status',
      header: 'Status',
      render: (v) => <Badge variant={v === 'ACTIVE' ? 'success' : 'danger'}>{v}</Badge>
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (_, m) => (
        m.id === user?.id || m.workspaceRole === 'OWNER' ? (
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Protected</span>
        ) : (
          <div style={{ display: 'inline-flex', gap: '6px' }}>
            <Button variant="secondary" size="sm" onClick={() => setEditingMember({ ...m, permissionFlags: { ...(m.permissionFlags || {}) } })}>
              Role & Perms
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleToggleMemberStatus(m)}>
              {m.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => handleRemoveMember(m)} title="Remove member">
              <Trash2 size={14} />
            </Button>
          </div>
        )
      )
    }
  ], [user?.id]);

  const invoiceColumns = useMemo(() => [
    {
      key: 'invoice_number',
      header: 'Invoice Number',
      sortable: true,
      render: (v, inv) => (
        <span style={{ fontWeight: 600, fontFamily: 'monospace' }}>
          {v || `INV-${inv.id}`}
        </span>
      )
    },
    {
      key: 'created_at',
      header: 'Date',
      sortable: true,
      render: (v) => v ? String(v).slice(0, 10) : '-'
    },
    {
      key: 'plan_code',
      header: 'Plan',
      sortable: true,
      render: (v) => <span style={{ fontWeight: 600 }}>{v}</span>
    },
    {
      key: 'billing_cycle',
      header: 'Cycle',
      sortable: true
    },
    {
      key: 'amount_inr',
      header: 'Taxable (₹)',
      align: 'right',
      sortable: true,
      render: (v) => <span className="tabular-nums">₹{Number(v).toFixed(2)}</span>
    },
    {
      key: 'gst_inr',
      header: 'GST 18% (₹)',
      align: 'right',
      sortable: true,
      render: (v) => <span className="tabular-nums">₹{Number(v).toFixed(2)}</span>
    },
    {
      key: 'total_inr',
      header: 'Total (₹)',
      align: 'right',
      sortable: true,
      render: (v) => <span className="tabular-nums" style={{ fontWeight: 700 }}>₹{Number(v).toFixed(2)}</span>
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (v) => <Badge variant={v === 'ACTIVE' ? 'success' : 'neutral'}>PAID</Badge>
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (_, inv) => (
        <a
          href={`/api/v1/billing/invoices/${inv.invoice_number || inv.id}/html`}
          target="_blank"
          rel="noreferrer"
          className="sarvya-btn sarvya-btn-secondary sarvya-btn-sm"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none' }}
        >
          <Download size={13} />
          <span>HTML</span>
        </a>
      )
    }
  ], []);

  return (
    <div className="app-content-container" style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      <PageHeader
        title="Settings & Sender Management"
        description="Manage your verified WhatsApp Business sender lines, permanent System User tokens, and staff account security."
      />

      {successMsg && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '8px',
          background: 'var(--status-success-bg, #EDF3E7)',
          color: 'var(--status-success-text, #4C7A2B)',
          border: '1px solid var(--status-success-border, #C3D1AC)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '13.5px',
          fontWeight: 600
        }}>
          <CheckCircle2 size={16} /> {successMsg}
        </div>
      )}

      {errorMsg && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '8px',
          background: 'var(--color-danger-subtle, #fef2f2)',
          color: 'var(--color-danger, #dc2626)',
          border: '1px solid var(--color-danger-border, #fecaca)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '13.5px',
          fontWeight: 600
        }}>
          <AlertCircle size={16} /> {errorMsg}
        </div>
      )}

      <VerticalTabsLayout tabs={tabs} activeTab={activeTab} onChange={setActiveTab} ariaLabel="Workspace settings sections">

      {/* =========================================================================
          TAB 1: WHATSAPP SENDER LINES & PERMANENT TOKENS
          ========================================================================= */}
      {activeTab === 'lines' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Header Action Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Registered WhatsApp Sender Lines
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                Each phone line connects directly to Meta Cloud API for bulk broadcasting and real-time chat.
              </p>
            </div>
            <Button
              variant="primary"
              onClick={() => {
                setAddModalInitialData(null);
                setShowAddModal(true);
              }}
            >
              <Plus size={15} />
              <span>Register New WhatsApp Line</span>
            </Button>
          </div>

          {/* Permanent Token Setup Guide (Collapsible) */}
          <details className="sarvya-card" style={{ padding: '14px 18px', background: 'var(--color-info-subtle, #f0fdf4)', border: '1px solid var(--color-info-border, #bbf7d0)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#166534', fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldCheck size={16} color="#16a34a" />
              <span>Meta Permanent System User Token &amp; Webhook Setup Guide</span>
              <HelpTip text="Follow these steps to generate a permanent System User token that never expires." />
            </summary>
            <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <a
                  href="https://business.facebook.com/settings/system-users"
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#15803d',
                    textDecoration: 'none',
                    background: '#dcfce7',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}
                >
                  <span>Open Meta Business Settings</span>
                  <ExternalLink size={12} />
                </a>
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', fontSize: '12px', color: '#166534', lineHeight: 1.6 }}>
                <li>Go to <strong>Meta Business Suite &gt; Business Settings &gt; Users &gt; System Users</strong>.</li>
                <li>Click <strong>Add</strong> to create a System User (role: <strong>Admin</strong>), then assign your WhatsApp App as an asset.</li>
                <li>Click <strong>Generate New Token</strong> with <code>whatsapp_business_messaging</code> &amp; <code>whatsapp_business_management</code>, and select <strong>Never</strong> for expiration.</li>
                <li>Click <strong>Update Permanent Token</strong> on your phone line below and paste your token to verify.</li>
              </ol>
            </div>
          </details>

          {/* Phone Numbers List */}
          {loadingPhones ? (
            <Card>
              <CardBody>
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                  <RefreshCw size={22} className="spin-slow" style={{ margin: '0 auto 8px' }} />
                  <div>Loading registered WhatsApp sender lines...</div>
                </div>
              </CardBody>
            </Card>
          ) : phoneNumbers.length === 0 ? (
            <Card>
              <CardBody>
                <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                  <Smartphone size={36} style={{ color: 'var(--text-muted)', margin: '0 auto 10px' }} />
                  <h4 style={{ margin: '0 0 6px', fontSize: '15px', color: 'var(--text-primary)' }}>No WhatsApp Lines Registered</h4>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', maxWidth: '440px', margin: '0 auto 16px' }}>
                    Connect your Meta Cloud API Phone Number ID and Permanent Access Token to start broadcasting.
                  </p>
                  <Button variant="primary" onClick={() => setShowAddModal(true)}>
                    <Plus size={15} /> Add First Phone Line
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', gap: '16px' }}>
              {phoneNumbers.map((line) => {
                const isTesting = testingLineId === line.id;
                const isSettingDefault = settingDefaultId === line.id;
                const isDefault = Boolean(line.is_default);

                return (
                  <Card key={line.id} style={{
                    border: isDefault ? '2px solid var(--sarvya-primary, #2F5219)' : '1px solid var(--border-color)',
                    background: 'var(--bg-card)'
                  }}>
                    <CardBody style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      
                      {/* Top Row: Name, Status, Default Badge */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                              {line.display_name}
                            </h4>
                            {isDefault && (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                background: '#EDF4E6',
                                color: '#2F5219',
                                border: '1px solid #C3D1AC',
                                padding: '2px 8px',
                                borderRadius: '12px'
                              }}>
                                <Star size={11} fill="#2F5219" /> Default Line
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '14px', fontFamily: 'monospace', fontWeight: 600, color: 'var(--sarvya-blue)', marginTop: '3px' }}>
                            {line.phone_number}
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                          {(() => {
                            const stUpper = String(line.status || 'ACTIVE').toUpperCase();
                            const isHealthy = isLineActive(line) && !['EXPIRED', 'RESTRICTED', 'FLAGGED', 'BANNED'].includes(stUpper);
                            return (
                              <Badge variant={isHealthy ? 'success' : 'warning'}>
                                {stUpper || 'ACTIVE'}
                              </Badge>
                            );
                          })()}
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            Quality: <strong>{line.quality_rating || 'GREEN'}</strong>
                          </span>
                        </div>
                      </div>

                      {/* Meta Identifiers & Token Badge */}
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '6px',
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        fontSize: '12px'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Phone Number ID:</span>
                          <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {line.phone_number_id}
                          </span>
                        </div>

                        {line.waba_id && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: 'var(--text-muted)' }}>WABA ID:</span>
                            <span style={{ fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                              {line.waba_id}
                            </span>
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px', borderTop: '1px dashed var(--border-color)' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Token Storage:</span>
                          {line.has_token ? (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              color: '#15803d',
                              fontWeight: 600,
                              fontFamily: 'monospace'
                            }}>
                              <ShieldCheck size={13} color="#16a34a" />
                              <span>{line.access_token_preview || 'Permanent Token Active'}</span>
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                              Global Fallback Token
                            </span>
                          )}
                        </div>

                        {line.last_verified_at && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
                            <span>Last Verified with Meta:</span>
                            <span>{new Date(line.last_verified_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        )}
                      </div>

                      {/* Action Controls */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleTestLine(line)}
                            disabled={isTesting}
                            title="Ping Meta Graph API live to verify token and line connectivity"
                          >
                            <RefreshCw size={13} className={isTesting ? 'spin-slow' : ''} />
                            <span>{isTesting ? 'Pinging Meta...' : 'Test Connection'}</span>
                          </Button>

                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleOpenTokenModal(line)}
                            title="Update or replace permanent System User Token for this line"
                          >
                            <Key size={13} />
                            <span>Update Token</span>
                          </Button>

                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setChangeLineTarget(line)}
                            title="Replace Phone Number ID, WABA ID, label, or token in-place"
                          >
                            <span>Change Line</span>
                          </Button>
                        </div>

                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {!isDefault && isLineActive(line) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleSetDefault(line.id)}
                              disabled={isSettingDefault}
                              title="Set this line as default sender for broadcast and automated messages"
                            >
                              <Star size={13} />
                              <span>{isSettingDefault ? 'Setting...' : 'Set Default'}</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setAddModalInitialData({
                                phone_number_id: line.phone_number_id,
                                display_name: line.display_name,
                                phone_number: line.phone_number,
                                waba_id: line.waba_id,
                                is_default: line.is_default,
                                mode: 'meta_pin'
                              });
                              setShowAddModal(true);
                            }}
                            title="Register 2-step verification PIN with Meta"
                          >
                            <KeyRound size={13} />
                            <span>PIN</span>
                          </Button>

                          {isLineActive(line) ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setDisconnectLineTarget(line)}
                              title="Pause outbound sends and webhook replies without deleting config"
                            >
                              <span>Disconnect</span>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={reconnectingId === line.id}
                              onClick={() => handleReconnectLine(line)}
                              title="Restore this disconnected WhatsApp line"
                            >
                              <span>{reconnectingId === line.id ? 'Reconnecting...' : 'Reconnect'}</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setRemoveLineTarget(line)}
                            title="Safely unbind dependencies and remove WhatsApp line"
                          >
                            <Trash2 size={13} />
                            <span>Remove</span>
                          </Button>
                        </div>
                      </div>

                    </CardBody>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB: SUBSCRIPTION, PRICING & GST INVOICES (SAC 998314)
          ========================================================================= */}
      {activeTab === 'billing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
          {/* Active Subscription & Quota Card */}
          <Card>
            <CardHeader
              title="Active Subscription & Resource Quotas"
              icon={CreditCard}
              action={
                <Button
                  variant="primary"
                  onClick={() => handleOpenCheckout(billingData?.planCode === 'GROWTH' ? 'ENTERPRISE' : 'GROWTH')}
                >
                  <Sparkles size={14} /> Upgrade Plan
                </Button>
              }
            />
            <CardBody>
              {loadingBilling ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Loading billing and subscription telemetry...
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  {billingError && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 14px', borderRadius: '8px', background: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '12.5px', color: '#92400E', flexWrap: 'wrap' }}>
                      <span>{billingError}</span>
                      <Button type="button" variant="secondary" size="sm" onClick={loadBillingData}>
                        <RefreshCw size={13} /> Retry
                      </Button>
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', paddingBottom: '14px', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Current Plan</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                        <span style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)' }}>
                          {billingData?.planCode || 'TRIAL'}
                        </span>
                        <Badge variant={billingData?.subscriptionStatus === 'ACTIVE' ? 'success' : 'warning'}>
                          {billingData?.subscriptionStatus || 'TRIALING'}
                        </Badge>
                      </div>
                      {billingData?.trialEndsAt && (
                        <div style={{ fontSize: '12px', color: 'var(--accent-coral)', marginTop: '2px' }}>
                          7-Day Trial expires on: {String(billingData.trialEndsAt).slice(0, 10)}
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Billing Entity</div>
                      <div style={{ fontWeight: 600, fontSize: '13.5px' }}>{billingData?.tenantName}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        GSTIN: {billingData?.gstin || 'Unregistered'}
                      </div>
                    </div>
                  </div>

                  {/* Quota Usage Meters */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                    <div style={{ padding: '14px', borderRadius: '8px', background: 'var(--surface-hover)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '6px' }}>
                        <span style={{ fontWeight: 600 }}>WhatsApp Lines</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {billingData?.usage?.wabaLinesUsed || 0} / {billingData?.usage?.wabaLinesLimit || 1}
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '8px', borderRadius: '4px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, ((billingData?.usage?.wabaLinesUsed || 0) / (billingData?.usage?.wabaLinesLimit || 1)) * 100)}%`,
                            height: '100%',
                            background: 'var(--sarvya-blue)'
                          }}
                        />
                      </div>
                    </div>

                    <div style={{ padding: '14px', borderRadius: '8px', background: 'var(--surface-hover)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '6px' }}>
                        <span style={{ fontWeight: 600 }}>Monthly Messages</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {billingData?.usage?.messagesUsed || 0} / {(billingData?.usage?.messagesLimit || 1000).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '8px', borderRadius: '4px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, ((billingData?.usage?.messagesUsed || 0) / (billingData?.usage?.messagesLimit || 1000)) * 100)}%`,
                            height: '100%',
                            background: '#2F5219'
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          {/* Pricing Tiers Comparison Cards */}
          <div>
            <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '12px' }}>Choose a Plan that Scales with Your Business</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '16px' }}>
              {/* Starter Plan */}
              <div style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '20px', background: 'var(--surface-card)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>Starter</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>For single-location businesses &amp; boutique resorts</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '12px', color: 'var(--text-primary)' }}>
                    ₹1,499 <span style={{ fontSize: '13px', fontWeight: 400, color: 'var(--text-muted)' }}>/ month</span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '14px' }}>+ 18% GST (₹269.82)</div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <li>✓ 1 WhatsApp Business Line</li>
                    <li>✓ 10,000 Messages / month</li>
                    <li>✓ Full CRM &amp; Booking Pipelines</li>
                    <li>✓ Meta 131049 Delivery Shield</li>
                    <li>✓ 24h Standard Support</li>
                  </ul>
                </div>
                <div style={{ marginTop: '20px' }}>
                  <Button
                    variant="secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => handleOpenCheckout('STARTER')}
                  >
                    Select Starter
                  </Button>
                </div>
              </div>

              {/* Growth Plan (Popular) */}
              <div style={{ border: '2px solid #2563eb', borderRadius: '10px', padding: '20px', background: 'var(--surface-card)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', position: 'relative' }}>
                <div style={{ position: 'absolute', top: '-11px', right: '16px', background: '#2563eb', color: '#fff', fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '10px', textTransform: 'uppercase' }}>
                  Most Popular
                </div>
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>Growth</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>For fast-growing hospitality chains &amp; clinics</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '12px', color: '#2563eb' }}>
                    ₹3,999 <span style={{ fontSize: '13px', fontWeight: 400, color: 'var(--text-muted)' }}>/ month</span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '14px' }}>+ 18% GST (₹719.82)</div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <li>✓ 3 WhatsApp Business Lines</li>
                    <li>✓ 50,000 Messages / month</li>
                    <li>✓ <strong>Meta v4 Coexistence Mode</strong></li>
                    <li>✓ AI Knowledge Agent &amp; Copilot</li>
                    <li>✓ Live Availability &amp; Dynamic Quote Engine</li>
                    <li>✓ Priority Support (4h SLA)</li>
                  </ul>
                </div>
                <div style={{ marginTop: '20px' }}>
                  <Button
                    variant="primary"
                    style={{ width: '100%', justifyContent: 'center', background: '#2563eb' }}
                    onClick={() => handleOpenCheckout('GROWTH')}
                  >
                    Select Growth
                  </Button>
                </div>
              </div>

              {/* Enterprise Plan */}
              <div style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '20px', background: 'var(--surface-card)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>Enterprise</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>For large operators &amp; digital marketing agencies</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '12px', color: 'var(--text-primary)' }}>
                    ₹9,999 <span style={{ fontSize: '13px', fontWeight: 400, color: 'var(--text-muted)' }}>/ month</span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '14px' }}>+ 18% GST (₹1,799.82)</div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <li>✓ 10 WhatsApp Business Lines</li>
                    <li>✓ 200,000 Messages / month</li>
                    <li>✓ <strong>Agency White-Label Multi-Workspace</strong></li>
                    <li>✓ RBI-Safe Direct Merchant Gateway</li>
                    <li>✓ Dedicated Account Manager (1h SLA)</li>
                  </ul>
                </div>
                <div style={{ marginTop: '20px' }}>
                  <Button
                    variant="secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => handleOpenCheckout('ENTERPRISE')}
                  >
                    Select Enterprise
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Past GST Tax Invoices Table */}
          <Card>
            <CardHeader title="GST Tax Invoices (SAC 998314)" icon={FileText} />
            <CardBody>
              <DataTable
                columns={invoiceColumns}
                data={invoices}
                density="compact"
                pageSize={10}
                emptyMessage="No past invoices generated yet. Invoices appear here automatically upon subscription activation."
              />
            </CardBody>
          </Card>

          {/* Checkout & GST Breakdown Modal */}
          <Modal
            isOpen={showCheckoutModal}
            onClose={() => setShowCheckoutModal(false)}
            title={`Subscribe to SARVYA ${selectedPlan} Plan`}
            size="md"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                    Billing Cycle
                  </label>
                  <select
                    className="sarvya-input"
                    value={billingCycle}
                    onChange={(e) => {
                      const nextCycle = e.target.value;
                      setBillingCycle(nextCycle);
                      handleOpenCheckout(selectedPlan, { billingCycle: nextCycle });
                    }}
                    style={{ width: '100%' }}
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="YEARLY">Yearly (2 Months Free)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                    Customer State (Place of Supply)
                  </label>
                  <select
                    className="sarvya-input"
                    value={customerStateCode}
                    onChange={(e) => {
                      const nextState = e.target.value;
                      setCustomerStateCode(nextState);
                      handleOpenCheckout(selectedPlan, { customerStateCode: nextState });
                    }}
                    style={{ width: '100%' }}
                  >
                    <option value="27">27 - Maharashtra (CGST 9% + SGST 9%)</option>
                    <option value="29">29 - Karnataka (IGST 18%)</option>
                    <option value="07">07 - Delhi (IGST 18%)</option>
                    <option value="33">33 - Tamil Nadu (IGST 18%)</option>
                    <option value="99">Other State (IGST 18%)</option>
                  </select>
                </div>
              </div>

              {/* Tax Invoice SAC 998314 Breakdown */}
              {checkoutBreakdown && (
                <div style={{ padding: '14px', borderRadius: '8px', background: 'var(--surface-hover)', border: '1px solid var(--border-subtle)', fontSize: '13px' }}>
                  <div style={{ fontWeight: 700, marginBottom: '8px', color: 'var(--text-primary)' }}>
                    GST Tax Calculation (SAC {checkoutBreakdown.sacCode})
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span>Taxable Base Value:</span>
                    <span>₹{checkoutBreakdown.baseAmount.toFixed(2)}</span>
                  </div>
                  {checkoutBreakdown.isMaharashtra ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        <span>Central GST (CGST @ 9%):</span>
                        <span>₹{checkoutBreakdown.cgst.toFixed(2)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        <span>State GST (SGST @ 9%):</span>
                        <span>₹{checkoutBreakdown.sgst.toFixed(2)}</span>
                      </div>
                    </>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-secondary)' }}>
                      <span>Integrated GST (IGST @ 18%):</span>
                      <span>₹{checkoutBreakdown.igst.toFixed(2)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '6px', marginTop: '6px', display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '14.5px', color: 'var(--sarvya-blue)' }}>
                    <span>Grand Total:</span>
                    <span>₹{checkoutBreakdown.totalAmount.toFixed(2)}</span>
                  </div>
                </div>
              )}

              {checkoutOrder && !checkoutOrder.gatewayConfigured && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fff7ed', border: '1px solid #fdba74', color: '#9a3412', fontSize: '12.5px', lineHeight: 1.45 }}>
                  Online Razorpay checkout requires server payment gateway keys (<code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code>). Configure credentials on the backend to complete payment verification.
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}>
                <Button variant="secondary" onClick={() => setShowCheckoutModal(false)} disabled={processingCheckout}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={handleCompletePayment}
                  disabled={processingCheckout || !checkoutOrder?.gatewayConfigured}
                >
                  {processingCheckout ? 'Processing Payment...' : 'Pay with Razorpay (Verified Checkout)'}
                </Button>
              </div>
            </div>
          </Modal>
        </div>
      )}
      {/* =========================================================================
          TAB: INDUSTRY MODULES TOGGLE (Hospitality vs E-Commerce & Multi-Domain)
          ========================================================================= */}
      {isWorkspaceAdmin && activeTab === 'modules' && (
        <MuiCard variant="outlined" sx={{ borderRadius: 3 }}>
          <MuiCardContent sx={{ p: 3 }}>
            <MuiBox sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
              <MuiBox>
                <MuiTypography variant="h6" sx={{ fontSize: '16px', fontWeight: 700 }}>
                  Workspace Industry Modules &amp; Sidebar Experience
                </MuiTypography>
                <MuiTypography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
                  Toggle active industry verticals for this workspace. Sidebar modules adapt automatically based on enabled domains and plan entitlements.
                </MuiTypography>
              </MuiBox>
              <MuiChip
                label={`Primary: ${(domainAccessState?.primaryDomain || primaryDomain).replace(/_/g, ' ')}`}
                color="info"
              />
            </MuiBox>

            {loadingModules && !domainAccessState ? (
              <MuiTypography variant="body2" sx={{ color: 'text.secondary', py: 2 }}>
                Loading workspace module entitlements...
              </MuiTypography>
            ) : (
              <MuiBox sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 2 }}>
                {(domainAccessState?.availableProfiles || [
                  { code: 'HOSPITALITY', name: 'Hospitality & Resorts', tagline: 'Rooms, availability calendar, meal plans, and concierge.' },
                  { code: 'RETAIL_ECOM', name: 'E-Commerce Store & ERP', tagline: 'Products, SKU variants, MAC inventory, PO/GRN, Orders & GST.' }
                ]).map((prof) => {
                  const activeList = domainAccessState?.allowedDomains || allowedDomains || [];
                  const isUnlocked = Boolean(isPlatformAdmin || prof.unlocked || activeList.includes(prof.code));
                  const isPrimary = (domainAccessState?.primaryDomain || primaryDomain) === prof.code;
                  const busy = activatingDomain === prof.code;

                  return (
                    <MuiCard
                      key={prof.code}
                      variant="outlined"
                      sx={{
                        borderRadius: 2.5,
                        borderColor: isPrimary ? '#0F172A' : '#E2E8F0',
                        bgcolor: isUnlocked ? '#FFFFFF' : '#F8FAFC'
                      }}
                    >
                      <MuiCardContent sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                        <MuiBox sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                          <MuiTypography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {prof.name}
                          </MuiTypography>
                          {isPrimary ? (
                            <MuiChip label="Primary" size="small" color="success" />
                          ) : isUnlocked ? (
                            <MuiChip label="Enabled" size="small" color="info" />
                          ) : (
                            <MuiChip label="Locked" size="small" />
                          )}
                        </MuiBox>
                        <MuiTypography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.45, minHeight: 34 }}>
                          {prof.tagline}
                        </MuiTypography>
                        <MuiBox sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', pt: 0.5 }}>
                          <MuiFormControlLabel
                            control={
                              <MuiSwitch
                                size="small"
                                checked={isUnlocked}
                                disabled={busy || isPrimary}
                                onChange={() => handleToggleDomainModule(prof.code, false)}
                              />
                            }
                            label={<span style={{ fontSize: '12px', fontWeight: 600 }}>{isUnlocked ? 'Module Active' : 'Enable'}</span>}
                          />
                          {!isPrimary && (
                            <MuiButton
                              size="small"
                              variant={isUnlocked ? 'outlined' : 'contained'}
                              disabled={busy}
                              onClick={() => handleToggleDomainModule(prof.code, true)}
                            >
                              {busy ? 'Switching...' : 'Set Primary'}
                            </MuiButton>
                          )}
                        </MuiBox>
                      </MuiCardContent>
                    </MuiCard>
                  );
                })}
              </MuiBox>
            )}
          </MuiCardContent>
        </MuiCard>
      )}

      {/* =========================================================================
          TAB 2: WORKSPACE TEAM & ACCESS (Owner / Workspace Admin Only)
          ========================================================================= */}
      {isWorkspaceAdmin && activeTab === 'team' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Workspace Team Members
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                Invite operators and workspace managers scoped strictly to your workspace.
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={() => setShowInviteModal(true)}>
              <Plus size={14} /> Invite Member
            </Button>
          </div>
          <Card>
            <CardBody style={{ padding: 0 }}>
              <DataTable
                columns={teamColumns}
                data={teamMembers}
                loading={loadingTeam}
                emptyMessage="No team members added yet."
              />
            </CardBody>
          </Card>

          <Modal
            isOpen={Boolean(editingMember)}
            onClose={() => setEditingMember(null)}
            title={`Edit Role & Permissions: ${editingMember?.name || ''}`}
          >
            {editingMember && (
              <form onSubmit={handleSaveMemberRoleAndPerms} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Workspace Role</label>
                  <select
                    className="sarvya-input"
                    style={{ width: '100%' }}
                    value={editingMember.workspaceRole}
                    onChange={(e) => setEditingMember((m) => ({ ...m, workspaceRole: e.target.value }))}
                  >
                    <option value="AGENT">Inbox Agent (AGENT)</option>
                    <option value="MANAGER">Manager (MANAGER)</option>
                    <option value="TENANT_ADMIN">Tenant Admin (TENANT_ADMIN)</option>
                    <option value="USER">Operator (USER)</option>
                    <option value="ADMIN">Legacy Admin (ADMIN)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '6px' }}>Override Permission Flags</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
                    {['manage_team', 'manage_forms', 'manage_workflows', 'manage_enquiries', 'view_audit_logs', 'send_broadcasts'].map((permKey) => (
                      <label key={permKey} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(editingMember.permissionFlags?.[permKey])}
                          onChange={(e) => setEditingMember((m) => ({
                            ...m,
                            permissionFlags: { ...(m.permissionFlags || {}), [permKey]: e.target.checked }
                          }))}
                        />
                        <span>{permKey}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <Button type="button" variant="secondary" onClick={() => setEditingMember(null)}>Cancel</Button>
                  <Button type="submit" variant="primary">Save Role & Flags</Button>
                </div>
              </form>
            )}
          </Modal>
        </div>
      )}

      {isWorkspaceAdmin && activeTab === 'wa_usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>WhatsApp Usage & Delivery Report</h3>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>Category counts (MARKETING, UTILITY, AUTHENTICATION, SERVICE), delivery rates, and failed counts.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="date" className="sarvya-input" value={waUsageFrom} onChange={(e) => setWaUsageFrom(e.target.value)} />
              <input type="date" className="sarvya-input" value={waUsageTo} onChange={(e) => setWaUsageTo(e.target.value)} />
              <Button size="sm" variant="secondary" onClick={loadWaUsage}>Apply</Button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
            <Card><CardBody><div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Total Messages</div><div style={{ fontSize: '22px', fontWeight: 800 }}>{waUsageData?.whatsappMessagesSummary?.total ?? 0}</div></CardBody></Card>
            <Card><CardBody><div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Delivered</div><div style={{ fontSize: '22px', fontWeight: 800, color: '#16A34A' }}>{waUsageData?.whatsappMessagesSummary?.delivered ?? 0} ({waUsageData?.whatsappMessagesSummary?.deliveryRate ?? 0}%)</div></CardBody></Card>
            <Card><CardBody><div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Read</div><div style={{ fontSize: '22px', fontWeight: 800, color: '#2563EB' }}>{waUsageData?.whatsappMessagesSummary?.read ?? 0} ({waUsageData?.whatsappMessagesSummary?.readRate ?? 0}%)</div></CardBody></Card>
            <Card><CardBody><div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Failed</div><div style={{ fontSize: '22px', fontWeight: 800, color: '#DC2626' }}>{waUsageData?.whatsappMessagesSummary?.failed ?? 0}</div></CardBody></Card>
          </div>

          <Card>
            <CardHeader title="Breakdown by Meta Category" />
            <CardBody style={{ padding: 0 }}>
              <DataTable
                columns={[
                  { key: 'category', header: 'Category', render: (v) => <strong>{v}</strong> },
                  { key: 'total', header: 'Total', align: 'right' },
                  { key: 'delivered_count', header: 'Delivered', align: 'right' },
                  { key: 'read_count', header: 'Read', align: 'right' },
                  {
                    key: 'failed_count',
                    header: 'Failed',
                    align: 'right',
                    render: (v) => (
                      <span style={{ color: Number(v) > 0 ? '#DC2626' : 'inherit', fontWeight: Number(v) > 0 ? 700 : 400 }}>
                        {v}
                      </span>
                    )
                  }
                ]}
                data={waUsageData?.whatsappMessagesSummary?.byCategory || []}
                loading={loadingWaUsage}
                emptyTitle="No WhatsApp messages recorded in range."
              />
            </CardBody>
          </Card>
        </div>
      )}

      {isWorkspaceAdmin && (activeTab === 'access_control' || activeTab === 'audit') && (
        <AccessControlTab onInviteMember={() => setShowInviteModal(true)} />
      )}

      {isWorkspaceAdmin && (
        <Modal
          isOpen={showInviteModal}
          onClose={() => setShowInviteModal(false)}
          title="Invite Workspace Member"
        >
          <form onSubmit={handleInviteMember} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Full Name</label>
              <input
                type="text"
                className="sarvya-input"
                style={{ width: '100%' }}
                value={inviteForm.name}
                onChange={(e) => setInviteForm(f => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Work Email</label>
              <input
                type="email"
                className="sarvya-input"
                style={{ width: '100%' }}
                value={inviteForm.email}
                onChange={(e) => setInviteForm(f => ({ ...f, email: e.target.value }))}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Phone (Optional)</label>
              <input
                type="text"
                className="sarvya-input"
                style={{ width: '100%' }}
                value={inviteForm.phone}
                onChange={(e) => setInviteForm(f => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Temporary Password (min 8 chars)</label>
              <input
                type="password"
                className="sarvya-input"
                style={{ width: '100%' }}
                value={inviteForm.password}
                onChange={(e) => setInviteForm(f => ({ ...f, password: e.target.value }))}
                minLength={8}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Workspace Role</label>
              <select
                className="sarvya-input"
                style={{ width: '100%' }}
                value={inviteForm.workspaceRole}
                onChange={(e) => setInviteForm(f => ({ ...f, workspaceRole: e.target.value }))}
              >
                <option value="AGENT">Inbox Agent (AGENT)</option>
                <option value="MANAGER">Manager (MANAGER)</option>
                <option value="TENANT_ADMIN">Tenant Admin (TENANT_ADMIN)</option>
                <option value="USER">Operator (USER)</option>
                <option value="ADMIN">Legacy Admin (ADMIN)</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '6px' }}>Custom Permission Flags</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
                {['manage_team', 'manage_forms', 'manage_workflows', 'manage_enquiries', 'view_audit_logs', 'send_broadcasts'].map((permKey) => (
                  <label key={permKey} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(inviteForm.permissionFlags?.[permKey])}
                      onChange={(e) => setInviteForm((f) => ({
                        ...f,
                        permissionFlags: { ...(f.permissionFlags || {}), [permKey]: e.target.checked }
                      }))}
                    />
                    <span>{permKey}</span>
                  </label>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}>
              <Button type="button" variant="secondary" onClick={() => setShowInviteModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={invitingMember}>
                {invitingMember ? 'Inviting...' : 'Add Member'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {isWorkspaceAdmin && activeTab === 'profile' && false && null}

      {activeTab === 'profile' && (
        <Card style={{ maxWidth: '560px' }}>
          <CardHeader title="Account Details" icon={User} />
          <CardBody>
            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Full Name
                </label>
                <input
                  type="text"
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  placeholder="Your full name"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Email Address
                </label>
                <input
                  type="email"
                  className="sarvya-input"
                  style={{ width: '100%', opacity: 0.7 }}
                  value={profileForm.email}
                  disabled
                  title="Email cannot be modified directly."
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Contact Phone Number
                </label>
                <input
                  type="text"
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  placeholder="e.g. 919876543210"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
                <Button type="submit" variant="primary" disabled={savingProfile}>
                  <Save size={14} /> {savingProfile ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {/* =========================================================================
          TAB 3: SECURITY & PASSWORD MANAGEMENT
          ========================================================================= */}
      {activeTab === 'security' && (
        <Card style={{ maxWidth: '560px' }}>
          <CardHeader title="Change Account Password" icon={Key} />
          <CardBody>
            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Current Password
                </label>
                <input
                  type="password"
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={profileForm.currentPassword}
                  onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                  placeholder="Enter current password"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  New Password
                </label>
                <input
                  type="password"
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={profileForm.newPassword}
                  onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
                  placeholder="Minimum 8 characters"
                  required
                  minLength={8}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Confirm New Password
                </label>
                <input
                  type="password"
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={profileForm.confirmPassword}
                  onChange={(e) => setProfileForm({ ...profileForm, confirmPassword: e.target.value })}
                  placeholder="Re-type new password"
                  required
                  minLength={8}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
                <Button type="submit" variant="primary" disabled={savingProfile}>
                  <Key size={14} /> {savingProfile ? 'Updating Password...' : 'Change Password'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {/* =========================================================================
          TAB 4: INBOUND AUTO-REPLY
          ========================================================================= */}
      {activeTab === 'autoreply' && (
        <Card style={{ maxWidth: '640px' }}>
          <CardHeader title="Automated Inbound Greeting & Response" icon={Bot} />
          <CardBody>
            <form onSubmit={handleSaveAutoReply} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                When customers message your business WhatsApp number or click your chat links, SARVYA can immediately send an automated acknowledgment.
              </p>

              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13.5px', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={autoReplySettings.autoReplyEnabled}
                    onChange={(e) => setAutoReplySettings({ ...autoReplySettings, autoReplyEnabled: e.target.checked })}
                  />
                  Enable Automated Greeting on First Inbound Message
                </label>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Dispatch Frequency
                </label>
                <select
                  className="sarvya-input"
                  style={{ width: '100%' }}
                  value={autoReplySettings.autoReplyMode}
                  onChange={(e) => setAutoReplySettings({ ...autoReplySettings, autoReplyMode: e.target.value })}
                >
                  <option value="ONCE_PER_CONTACT">Once Per Customer (Prevents Spam)</option>
                  <option value="ALWAYS">On Every Inbound Message</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Auto-Reply Message Text (supports {'{{name}}'} variable)
                </label>
                <textarea
                  className="sarvya-input"
                  rows={4}
                  style={{ width: '100%', resize: 'vertical' }}
                  value={autoReplySettings.autoReplyMessage}
                  onChange={(e) => setAutoReplySettings({ ...autoReplySettings, autoReplyMessage: e.target.value })}
                  placeholder="Hi {{name}}, thank you for reaching out! Our team has received your message and will reply shortly."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
                <Button type="submit" variant="primary" disabled={savingAutoReply}>
                  <Save size={14} /> {savingAutoReply ? 'Saving...' : 'Save Greeting Settings'}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      {/* =========================================================================
          TAB 7: DYNAMIC WHATSAPP COMMANDS (tenant_commands & team_members)
          ========================================================================= */}
      {isWorkspaceAdmin && activeTab === 'commands' && (
        <form onSubmit={handleSaveWhatsappCommands} style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '880px' }}>
          <Card>
            <CardHeader
              title="Customer WhatsApp Commands"
              subtitle="Toggle commands on/off or customize keywords & aliases (MENU, STATUS <ref>, MY BOOKINGS, OFFER <amount>, AGENT)."
              icon={Zap}
            />
            <CardBody>
              {loadingCommands ? (
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>Loading configured commands...</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {waCommands.filter((c) => c.audience === 'CUSTOMER').map((cmd) => (
                    <div
                      key={cmd.id || cmd.keyword}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'auto 180px 1fr 170px',
                        gap: '12px',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: cmd.is_active ? '#FFFFFF' : '#F8FAFC'
                      }}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Enable ${cmd.keyword}`}
                        checked={Boolean(cmd.is_active)}
                        onChange={(e) => {
                          const checked = e.target.checked ? 1 : 0;
                          setWaCommands((prev) => prev.map((x) => (x.id === cmd.id && x.keyword === cmd.keyword ? { ...x, is_active: checked } : x)));
                        }}
                      />
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '2px' }}>Trigger Keyword</label>
                        <input
                          type="text"
                          className="sarvya-input"
                          style={{ width: '100%', fontWeight: 700, fontSize: '12.5px' }}
                          value={cmd.keyword || ''}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setWaCommands((prev) => prev.map((x) => (x.id === cmd.id ? { ...x, keyword: val } : x)));
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '2px' }}>Aliases (comma-separated, e.g. START, BOOK, MY BOOKINGS)</label>
                        <input
                          type="text"
                          className="sarvya-input"
                          style={{ width: '100%', fontSize: '12.5px' }}
                          value={Array.isArray(cmd.aliases) ? cmd.aliases.join(', ') : ''}
                          onChange={(e) => {
                            const list = e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
                            setWaCommands((prev) => prev.map((x) => (x.id === cmd.id ? { ...x, aliases: list } : x)));
                          }}
                          placeholder="START, BOOK"
                        />
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <Badge variant="info">{cmd.action_type}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Authorized Staff Slash Commands"
              subtitle="Staff slash commands (/approve, /counter, /block, /unblock, /price, /today) execute only from authorized team_members phones."
              icon={ShieldCheck}
            />
            <CardBody>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#166534' }}>
                      Authorized Team Phone Numbers ({authorizedStaffPhones.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('team')}
                      style={{ background: 'none', border: 'none', color: '#15803D', fontSize: '12px', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Manage Team Phones →
                    </button>
                  </div>
                  {authorizedStaffPhones.length === 0 ? (
                    <div style={{ fontSize: '12px', color: '#166534' }}>
                      No team member phone numbers found. Add phone numbers in Team &amp; Access to authorize WhatsApp staff commands.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {authorizedStaffPhones.map((m, idx) => (
                        <span
                          key={`${m.phone}-${idx}`}
                          style={{
                            fontSize: '12px',
                            fontWeight: 600,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: '#FFFFFF',
                            border: '1px solid #86EFAC',
                            color: '#14532D'
                          }}
                        >
                          {m.name} ({m.role}): {m.phone}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {waCommands.filter((c) => c.audience === 'STAFF').map((cmd) => (
                  <div
                    key={cmd.id || cmd.keyword}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: cmd.is_active ? '#FFFFFF' : '#F8FAFC'
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(cmd.is_active)}
                        onChange={(e) => {
                          const checked = e.target.checked ? 1 : 0;
                          setWaCommands((prev) => prev.map((x) => (x.id === cmd.id ? { ...x, is_active: checked } : x)));
                        }}
                      />
                      <code>{cmd.keyword}</code>
                    </label>
                    <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{cmd.action_type}</span>
                  </div>
                ))}

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <Button type="submit" variant="primary" disabled={savingCommands}>
                    <Save size={14} /> {savingCommands ? 'Saving Commands...' : 'Save Commands'}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        </form>
      )}
      {isWorkspaceAdmin && activeTab === 'reviews' && (
        <Card style={{ maxWidth: '680px' }}>
          <CardHeader title="Automated Google Review Booster" icon={Star} />
          <CardBody>
            {loadingReviewBooster ? (
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Loading Google Review Booster configuration...</div>
            ) : (
              <form onSubmit={handleSaveReviewBooster} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13.5px', fontWeight: 700 }}>
                  <input
                    type="checkbox"
                    checked={reviewBoosterForm.review_booster_enabled}
                    onChange={(e) => setReviewBoosterForm({ ...reviewBoosterForm, review_booster_enabled: e.target.checked })}
                  />
                  Automatically request a Google Review after booking CHECKED_OUT or order DELIVERED
                </label>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '5px' }}>
                    Google Review URL *
                  </label>
                  <input
                    type="url"
                    className="sarvya-input"
                    style={{ width: '100%' }}
                    placeholder="https://g.page/r/your-business/review"
                    value={reviewBoosterForm.google_review_url}
                    onChange={(e) => setReviewBoosterForm({ ...reviewBoosterForm, google_review_url: e.target.value })}
                  />
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Must be an HTTPS direct Google review link (e.g., https://g.page/r/.../review or search.google.com/local/writereview).
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '5px' }}>
                      Send Delay (Hours after Check-out / Delivery)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      className="sarvya-input"
                      style={{ width: '100%' }}
                      value={reviewBoosterForm.review_delay_hours}
                      onChange={(e) => setReviewBoosterForm({ ...reviewBoosterForm, review_delay_hours: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '5px' }}>
                      WhatsApp Template Name (Optional, for &gt;24h)
                    </label>
                    <input
                      type="text"
                      className="sarvya-input"
                      style={{ width: '100%' }}
                      placeholder="google_review_request"
                      value={reviewBoosterForm.review_template_name}
                      onChange={(e) => setReviewBoosterForm({ ...reviewBoosterForm, review_template_name: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '12px', color: '#334155' }}>
                  Opted-out customers are strictly skipped by the worker before dispatch, and each booking or order receives at most one review request.
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button type="submit" variant="primary" disabled={savingReviewBooster}>
                    <Save size={14} /> {savingReviewBooster ? 'Saving...' : 'Save Review Booster'}
                  </Button>
                </div>
              </form>
            )}
          </CardBody>
        </Card>
      )}

      </VerticalTabsLayout>

      {/* =========================================================================
          MODAL: UPDATE PERMANENT TOKEN
          ========================================================================= */}
      <Modal
        isOpen={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        title={`Update Permanent Token — ${tokenModalPhone?.display_name || 'Line'}`}
        subtitle={`Set a non-expiring System User Token for Meta Phone ID: ${tokenModalPhone?.phone_number_id || ''}`}
        icon={Key}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTokenModalOpen(false)} disabled={savingToken}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveToken} disabled={savingToken}>
              <ShieldCheck size={14} />
              <span>{savingToken ? 'Verifying with Meta...' : 'Verify & Save Token'}</span>
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {tokenModalError && (
            <div style={{
              padding: '10px 12px',
              borderRadius: '6px',
              background: 'var(--status-error-bg)',
              color: 'var(--status-error-text)',
              border: '1px solid var(--status-error-border)',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{tokenModalError}</span>
            </div>
          )}

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                Meta Permanent Access Token (System User Token) *
              </label>
              <a
                href="https://business.facebook.com/settings/system-users"
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: '11.5px', color: 'var(--sarvya-blue)', fontWeight: 600, textDecoration: 'none' }}
              >
                Meta System Users ↗
              </a>
            </div>
            <textarea
              className="sarvya-input font-mono"
              rows={4}
              style={{ width: '100%', resize: 'vertical', fontSize: '12.5px' }}
              placeholder="Paste Bearer token (starts with EAAV... or EAAB...)"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              required
            />
            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
              The system will ping Meta Graph API immediately to test that this token has permission to send messages from <strong>{tokenModalPhone?.phone_number_id}</strong> before saving.
            </div>
          </div>
        </div>
      </Modal>

      {/* =========================================================================
          MODAL: ADD / REGISTER NEW PHONE NUMBER
          ========================================================================= */}
      <AddPhoneNumberModal
        isOpen={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          setAddModalInitialData(null);
        }}
        onSuccess={() => {
          flashSuccess('WhatsApp phone line registered and synchronized successfully!');
          dispatchWhatsAppLinesChanged({ action: 'added' });
          loadPhoneNumbers();
        }}
        initialData={addModalInitialData}
      />

      <ChangeWhatsAppLineModal
        isOpen={Boolean(changeLineTarget)}
        onClose={() => setChangeLineTarget(null)}
        line={changeLineTarget}
        apiPrefix="/api/v1/whatsapp/lines"
        onSuccess={() => {
          flashSuccess('WhatsApp Business line updated successfully.');
          loadPhoneNumbers();
        }}
      />

      <DisconnectWhatsAppLineModal
        isOpen={Boolean(disconnectLineTarget)}
        onClose={() => setDisconnectLineTarget(null)}
        line={disconnectLineTarget}
        apiPrefix="/api/v1/whatsapp/lines"
        onSuccess={() => {
          flashSuccess('WhatsApp Business line disconnected.');
          loadPhoneNumbers();
        }}
      />

      <RemoveWhatsAppLineModal
        isOpen={Boolean(removeLineTarget)}
        onClose={() => setRemoveLineTarget(null)}
        line={removeLineTarget}
        apiPrefix="/api/v1/whatsapp/lines"
        onSuccess={() => {
          flashSuccess('WhatsApp Business line safely unbound and removed.');
          loadPhoneNumbers();
        }}
      />

    </div>
  );
}
