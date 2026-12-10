import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { getAuthHeaders } from '../utils/apiAuth';
import PhoneMockup from '../components/PhoneMockup';
import { 
  Send, 
  UploadCloud, 
  CheckCircle2, 
  Calendar,
  Layers,
  ChevronRight,
  ChevronLeft,
  X,
  FileCheck,
  Info,
  Plus,
  Download,
  Table,
  Search,
  RefreshCw,
  Sliders,
  Zap,
  ShieldCheck,
  Clock,
  Pause,
  Play,
  StopCircle,
  AlertTriangle,
  Image as ImageIcon,
  Megaphone,
  Lock
} from 'lucide-react';
import { formatIndianDateTime, formatIndianTime, getIndianCurrentInputString } from '../utils/indianTime';
import AddPhoneNumberModal from '../components/AddPhoneNumberModal';
import { DataTable, HelpTip, uiToast, uiConfirm } from '../components/ui';

export default function BroadcastPage() {
  const { token } = useAuth();
  
  // Stepped Wizard (1: Contacts & Campaign, 2: Template & Mapping, 3: Review & Schedule, 4: Live Progress)
  const [currentStep, setCurrentStep] = useState(1);

  // Campaign Settings
  const [campaignName, setCampaignName] = useState('');
  const [phoneNumbers, setPhoneNumbers] = useState([]);
  const [selectedPhoneId, setSelectedPhoneId] = useState('');
  const [wabaMeta, setWabaMeta] = useState(null);
  const [step1Errors, setStep1Errors] = useState({});
  const [showAddPhoneModal, setShowAddPhoneModal] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [templateSearch, setTemplateSearch] = useState('');
  const [inspectInput, setInspectInput] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectMessage, setInspectMessage] = useState(null);
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');
  const [headerMediaId, setHeaderMediaId] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaUploadSuccess, setMediaUploadSuccess] = useState(false);
  const [mediaSourceTab, setMediaSourceTab] = useState('upload'); // 'upload' | 'default' | 'url'

  // Multi-Template Categories & Meta Sync State
  const [categoriesSummary, setCategoriesSummary] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [syncingMeta, setSyncingMeta] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState(null);
  const [showWabaPromptModal, setShowWabaPromptModal] = useState(false);
  const [wabaModalInput, setWabaModalInput] = useState('');
  const [savingWaba, setSavingWaba] = useState(false);

  // Dispatch Throttle Delay (in milliseconds)
  const [throttleDelay, setThrottleDelay] = useState(250);
  const [liveDelay, setLiveDelay] = useState(250);
  const [campaignPaused, setCampaignPaused] = useState(false);
  const [updatingThrottle, setUpdatingThrottle] = useState(false);

  // CSV/Excel file state
  const [file, setFile] = useState(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [fileColumns, setFileColumns] = useState([]);
  const [fileRows, setFileRows] = useState([]);
  const [filePreviewRows, setFilePreviewRows] = useState([]);
  const [phoneColumn, setPhoneColumn] = useState('');
  const [nameColumn, setNameColumn] = useState('');
  const [variableMappings, setVariableMappings] = useState({});

  // Recipient Validation Diagnostics
  const [validationStats, setValidationStats] = useState({
    total: 0,
    valid: 0,
    invalid: 0,
    duplicates: 0,
    parsedRecords: []
  });

  // Scheduling
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledTime, setScheduledTime] = useState('');
  const [isCampaignScheduled, setIsCampaignScheduled] = useState(false);
  const [scheduledQueue, setScheduledQueue] = useState([]);

  // Execution & Progress state
  const [sending, setSending] = useState(false);
  const [activeCampaign, setActiveCampaign] = useState(null);
  const [progressStats, setProgressStats] = useState({ total: 0, sent: 0, failed: 0, status: 'IDLE' });
  const [streamLogs, setStreamLogs] = useState([]);
  const [showProgressModal, setShowProgressModal] = useState(false);
  const sseRef = useRef(null);

  // Close SSE stream on component unmount
  useEffect(() => {
    return () => {
      if (sseRef.current) {
        try { sseRef.current.close(); } catch (e) {}
        sseRef.current = null;
      }
    };
  }, []);

  // Preset Configurations for Dispatch Throttle Delay
  const THROTTLE_PRESETS = [
    { label: '⚡ Turbo', ms: 100, hint: '~10 msgs/s' },
    { label: '✅ Recommended', ms: 250, hint: '~4 msgs/s' },
    { label: '⚖️ Balanced', ms: 500, hint: '~2 msgs/s' },
    { label: '🛡️ Safe', ms: 1000, hint: '~1 msg/s' },
    { label: '⏳ Relaxed', ms: 2000, hint: '~0.5 msg/s' }
  ];

  // Milestone points positioned along the interactive throttle bar
  const DELAY_MILESTONES = [
    { ms: 50, label: '50ms', tag: 'Ultra Fast', speed: '~20/s', pct: 0 },
    { ms: 100, label: '100ms', tag: 'Turbo', speed: '~10/s', pct: 16.67 },
    { ms: 250, label: '250ms', tag: 'Optimal', speed: '~4/s', pct: 33.33 },
    { ms: 500, label: '500ms', tag: 'Safe', speed: '~2/s', pct: 50.0 },
    { ms: 1000, label: '1000ms', tag: 'Standard', speed: '~1/s', pct: 66.67 },
    { ms: 2000, label: '2000ms', tag: 'Relaxed', speed: '~0.5/s', pct: 83.33 },
    { ms: 3000, label: '3000ms', tag: 'Gentle', speed: '~0.3/s', pct: 100 }
  ];

  function delayToPercent(ms) {
    const val = Number(ms) || 50;
    if (val <= DELAY_MILESTONES[0].ms) return 0;
    if (val >= DELAY_MILESTONES[DELAY_MILESTONES.length - 1].ms) return 100;
    for (let i = 0; i < DELAY_MILESTONES.length - 1; i++) {
      const cur = DELAY_MILESTONES[i];
      const next = DELAY_MILESTONES[i + 1];
      if (val >= cur.ms && val <= next.ms) {
        const ratio = (val - cur.ms) / (next.ms - cur.ms);
        return cur.pct + ratio * (next.pct - cur.pct);
      }
    }
    return 50;
  }

  function percentToDelay(pct) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    for (const m of DELAY_MILESTONES) {
      if (Math.abs(p - m.pct) <= 2.2) {
        return m.ms;
      }
    }
    for (let i = 0; i < DELAY_MILESTONES.length - 1; i++) {
      const cur = DELAY_MILESTONES[i];
      const next = DELAY_MILESTONES[i + 1];
      if (p >= cur.pct && p <= next.pct) {
        const ratio = (p - cur.pct) / (next.pct - cur.pct);
        const rawMs = cur.ms + ratio * (next.ms - cur.ms);
        return Math.round(rawMs / 25) * 25;
      }
    }
    return 250;
  }

  function formatDuration(totalMs) {
    if (!totalMs || totalMs <= 0) return '0s';
    const totalSecs = Math.ceil(totalMs / 1000);
    if (totalSecs < 60) return `${totalSecs}s`;
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}h ${remMins}m`;
  }

  function getSafetyTier(ms) {
    const num = Number(ms) || 0;
    if (num < 150) {
      return {
        level: 'turbo',
        label: '⚡ Turbo Speed',
        color: '#D97706',
        badgeBg: '#FEF3C7',
        badgeColor: '#92400E',
        badgeBorder: '#FDE68A',
        desc: `High-speed dispatch (~${(1000 / (num || 1)).toFixed(0)} msgs/sec). Recommended for verified Tier 2/3 Meta accounts.`
      };
    } else if (num <= 350) {
      return {
        level: 'optimal',
        label: '✅ Meta Recommended',
        color: '#2876B8',
        badgeBg: '#EDF4E6',
        badgeColor: '#2F5219',
        badgeBorder: '#C3D1AC',
        desc: `Optimal throughput (~${(1000 / (num || 1)).toFixed(1)} msgs/sec). Best balance of speed and 100% rate-limit safety.`
      };
    } else if (num <= 800) {
      return {
        level: 'safe',
        label: '🛡️ Safe / Warm-up',
        color: '#2563EB',
        badgeBg: '#DBEAFE',
        badgeColor: '#1E40AF',
        badgeBorder: '#BFDBFE',
        desc: `Conservative pace (~${(1000 / (num || 1)).toFixed(1)} msgs/sec). Ideal for newly registered phone numbers and cold lists.`
      };
    } else {
      return {
        level: 'gentle',
        label: '⏳ Relaxed Pacing',
        color: '#7A2E83',
        badgeBg: '#F3E8FF',
        badgeColor: '#6B21A8',
        badgeBorder: '#EFB0F6',
        desc: `Extended delay (~${(1000 / (num || 1)).toFixed(1)} msgs/sec). Gentle trickle dispatch to preserve account quality.`
      };
    }
  }

  const msgsPerSecond = throttleDelay > 0 ? (1000 / throttleDelay).toFixed(1) : '∞';
  const totalTargetRecipients = validationStats.valid || fileRows.length || 0;
  const estimatedBroadcastDuration = formatDuration(totalTargetRecipients * throttleDelay);
  const currentSafetyTier = getSafetyTier(throttleDelay);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const headers = getAuthHeaders(token);
      
      // Load templates
      const tmplRes = await fetch('/api/broadcast/templates', { headers });
      const tmplData = await tmplRes.json();
      const list = tmplData.templates || tmplData.data || [];
      if (list.length > 0) {
        setTemplates(list);
        if (!selectedTemplate) {
          handleSelectTemplate(list[0]);
        }
      }

      // Load registered sender phones (scoped to active workspace)
      let phonesData = null;
      try {
        let phonesRes = await fetch('/api/phone-numbers?activeOnly=true', { headers });
        if (!phonesRes.ok) phonesRes = await fetch('/api/admin/phone-numbers?activeOnly=true', { headers });
        if (phonesRes.ok) phonesData = await phonesRes.json();
      } catch (pErr) {
        console.warn('Phone fetch error:', pErr);
      }
      if (phonesData?.success && Array.isArray(phonesData?.data)) {
        const activeList = phonesData.data.filter((p) => Number(p.is_active ?? 1) === 1);
        setPhoneNumbers(activeList);
        setWabaMeta(phonesData.meta || null);
        const def = activeList.find(p => p.is_default) || activeList[0];
        if (def && !selectedPhoneId) setSelectedPhoneId(def.phone_number_id || def.id);
      }

      // Load template categories summary breakdown
      try {
        const catRes = await fetch('/api/broadcast/templates/categories', { headers });
        const catData = await catRes.json();
        if (catData?.categories) {
          setCategoriesSummary(catData.categories);
        }
      } catch (catErr) {
        console.warn('Failed to load template categories summary:', catErr.message);
      }

      // Load default throttle delay from settings
      try {
        const setRes = await fetch('/api/settings', { headers });
        const setData = await setRes.json();
        const s = setData.settings || setData.data;
        if (s && s.BROADCAST_DELAY_MS) {
          const d = parseInt(s.BROADCAST_DELAY_MS, 10);
          if (!isNaN(d) && d >= 0) {
            setThrottleDelay(d);
            setLiveDelay(d);
          }
        }
      } catch (e) {
        // Fallback default 250ms
      }

      // Load active scheduled campaigns
      await loadScheduledQueue();
    } catch (err) {
      console.error('Failed to load broadcast pre-requisites:', err);
    }
  }

  async function loadScheduledQueue() {
    try {
      const headers = getAuthHeaders(token);
      const res = await fetch('/api/campaigns', { headers });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setScheduledQueue(data.data.filter(c => c.status === 'SCHEDULED'));
      }
    } catch (e) {
      console.warn('Scheduled queue fetch note:', e.message);
    }
  }

  async function handlePhoneAdded(newPhone) {
    try {
      const headers = getAuthHeaders(token);
      let phonesRes = await fetch('/api/phone-numbers?activeOnly=true', { headers });
      if (!phonesRes.ok) phonesRes = await fetch('/api/admin/phone-numbers?activeOnly=true', { headers });
      const phonesData = await phonesRes.json();
      if (phonesData?.success && Array.isArray(phonesData?.data)) {
        const activeList = phonesData.data.filter((p) => Number(p.is_active ?? 1) === 1);
        setPhoneNumbers(activeList);
        setWabaMeta(phonesData.meta || null);
        if (newPhone?.phone_number_id || newPhone?.id) {
          setSelectedPhoneId(newPhone.phone_number_id || newPhone.id);
        } else if (activeList.length > 0) {
          const def = activeList.find(p => p.is_default) || activeList[0];
          setSelectedPhoneId(def.phone_number_id || def.id);
        }
      }
    } catch (err) {
      console.error('Failed to refresh phones:', err);
    }
  }

  function handleSelectTemplate(tmpl) {
    if (!tmpl) return;
    setSelectedTemplate(tmpl);

    // Auto-detect header media from template example if available
    const headerComp = tmpl.components?.find(c => c.type === 'HEADER' && c.format !== 'TEXT');
    if (headerComp) {
      const exampleUrl = headerComp.example?.header_handle?.[0] || '';
      if (exampleUrl) {
        setHeaderMediaUrl(exampleUrl);
        setMediaSourceTab('default');
      } else {
        setHeaderMediaUrl('');
        setMediaSourceTab('upload');
      }
      setHeaderMediaId('');
      setMediaUploadSuccess(false);
    } else {
      setHeaderMediaUrl('');
      setHeaderMediaId('');
      setMediaUploadSuccess(false);
    }

    // Extract body text from components or bodyText property
    const bodyComp = tmpl.components?.find(c => c.type === 'BODY');
    const textToScan = bodyComp?.text || tmpl.bodyText || tmpl.body_text || '';

    const initMap = {};
    if (tmpl.variables && Array.isArray(tmpl.variables) && tmpl.variables.length > 0) {
      tmpl.variables.forEach(v => {
        const key = v.key || String(v.index || '');
        if (key) initMap[key] = '';
      });
    } else if (textToScan) {
      const matches = textToScan.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || [];
      matches.forEach(m => {
        const num = m.replace(/[{}]/g, '');
        initMap[num] = '';
      });
    }

    // Auto-map {{1}} or {{name}} if contact column was already selected
    if (nameColumn) {
      if (initMap['1'] !== undefined) initMap['1'] = nameColumn;
      if (initMap['name'] !== undefined) initMap['name'] = nameColumn;
    }
    setVariableMappings(initMap);
  }

  async function handleMediaFileUpload(e) {
    const mediaFile = e.target.files?.[0];
    if (!mediaFile) return;

    setUploadingMedia(true);
    setMediaUploadSuccess(false);

    try {
      const formData = new FormData();
      formData.append('file', mediaFile);

      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: getAuthHeaders(token),
        body: formData
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Media upload failed');
      }

      setHeaderMediaUrl(data.url);
      if (data.mediaId) {
        setHeaderMediaId(data.mediaId);
      }
      setMediaUploadSuccess(true);
    } catch (err) {
      uiToast(`Media upload failed: ${err.message}`, 'error');
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleInspectTemplate(e) {
    if (e) e.preventDefault();
    const inputVal = inspectInput.trim();
    if (!inputVal) return;

    setInspecting(true);
    setInspectMessage(null);
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(inputVal)}`, {
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || `Template '${inputVal}' not found.`);
      }
      const fetchedTmpl = data.data || data.template;
      setTemplates(prev => {
        const existingIdx = prev.findIndex(t => t.name === fetchedTmpl.name || t.id === fetchedTmpl.id || t.meta_id === fetchedTmpl.meta_id);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = fetchedTmpl;
          return updated;
        }
        return [fetchedTmpl, ...prev];
      });
      handleSelectTemplate(fetchedTmpl);
      setInspectMessage({ type: 'success', text: `✓ Loaded template "${fetchedTmpl.name}" (Language: ${fetchedTmpl.language || 'en'})` });
    } catch (err) {
      setInspectMessage({ type: 'error', text: `✗ ${err.message}` });
    } finally {
      setInspecting(false);
    }
  }

  async function handleSyncMetaTemplates(wabaOverride = null) {
    setSyncingMeta(true);
    setSyncFeedback(null);
    try {
      const headers = getAuthHeaders(token, { 'Content-Type': 'application/json' });
      const bodyPayload = {};
      if (selectedCategory && selectedCategory !== 'ALL') {
        bodyPayload.category = selectedCategory;
      }
      if (wabaOverride && String(wabaOverride).trim()) {
        bodyPayload.wabaId = String(wabaOverride).trim();
      }

      const res = await fetch('/api/broadcast/templates/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload)
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.code === 'MISSING_WABA_ID') {
          setShowWabaPromptModal(true);
          return;
        }
        throw new Error(data.message || 'Failed to sync templates from Meta');
      }

      if (Array.isArray(data.templates) && data.templates.length > 0) {
        setTemplates(data.templates);
        if (!selectedTemplate || !data.templates.some(t => t.name === selectedTemplate.name)) {
          handleSelectTemplate(data.templates[0]);
        }
      }

      // Reload category breakdown
      try {
        const catRes = await fetch('/api/broadcast/templates/categories', { headers });
        const catData = await catRes.json();
        if (catData?.categories) setCategoriesSummary(catData.categories);
      } catch (e) {}

      setSyncFeedback({
        type: 'success',
        text: data.message || `✓ Synced ${data.syncedCount || 0} templates successfully from Meta.`
      });
      setTimeout(() => setSyncFeedback(null), 6000);
    } catch (err) {
      setSyncFeedback({
        type: 'error',
        text: `✗ ${err.message}`
      });
    } finally {
      setSyncingMeta(false);
    }
  }

  async function handleSaveWabaAndSync(e) {
    if (e) e.preventDefault();
    const cleanWaba = wabaModalInput.trim();
    if (!cleanWaba) return;

    setSavingWaba(true);
    try {
      const headers = getAuthHeaders(token, { 'Content-Type': 'application/json' });
      await fetch('/api/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          WHATSAPP_BUSINESS_ACCOUNT_ID: cleanWaba,
          WHATSAPP_WABA_ID: cleanWaba
        })
      });

      setShowWabaPromptModal(false);
      setWabaModalInput('');
      await handleSyncMetaTemplates(cleanWaba);
    } catch (err) {
      uiToast('Failed to save WABA ID: ' + err.message, 'error');
    } finally {
      setSavingWaba(false);
    }
  }

  // Robust Excel (.xlsx, .xls) and CSV parser powered by SheetJS /api/upload
  async function handleFileUpload(e) {
    const uploadedFile = e.target.files?.[0];
    if (!uploadedFile) return;

    setFile(uploadedFile);
    setStep1Errors(prev => ({ ...prev, file: null }));
    setParsingFile(true);

    try {
      const formData = new FormData();
      formData.append('file', uploadedFile);

      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: getAuthHeaders(token),
        body: formData
      });

      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.message || 'Failed to parse file');
      }

      const d = result.data;
      setFileColumns(d.columns || []);
      setPhoneColumn(d.detectedPhoneCol || (d.columns?.[0] || ''));
      setNameColumn(d.detectedNameCol || '');
      setFileRows(d.allRows || []);
      setFilePreviewRows(d.preview || []);

      setValidationStats({
        total: d.totalRows || 0,
        valid: d.validRows || 0,
        invalid: d.invalidRows || 0,
        duplicates: d.duplicateRows || 0,
        parsedRecords: d.preview || []
      });

      // Auto-set campaign name if empty or generic
      const rawBase = (d.filename || uploadedFile.name).replace(/\.[^/.]+$/, '');
      if (!campaignName || campaignName.includes('Broadcast')) {
        setCampaignName(`${rawBase} Broadcast - ${new Date().toLocaleDateString()}`);
      }

      // Auto-map template variable {{1}} to detected name column
      if (d.detectedNameCol) {
        setVariableMappings(prev => {
          if (prev['1'] !== undefined) {
            return { ...prev, '1': d.detectedNameCol };
          }
          return prev;
        });
      }
    } catch (err) {
      console.error('File parse error:', err);
      uiToast('Failed to parse file: ' + err.message, 'error');
    } finally {
      setParsingFile(false);
    }
  }

  // Prepare sample data for smartphone mockup from uploaded records or backend template variables
  const sampleDataForMockup = {};
  if (validationStats.parsedRecords.length > 0) {
    const firstRow = validationStats.parsedRecords[0];
    const rowData = firstRow.data || firstRow;
    Object.keys(variableMappings).forEach(varNum => {
      const col = variableMappings[varNum];
      sampleDataForMockup[varNum] = col && rowData[col] ? rowData[col] : `[${varNum}]`;
    });
  } else if (selectedTemplate && Array.isArray(selectedTemplate.variables) && selectedTemplate.variables.length > 0) {
    selectedTemplate.variables.forEach((v, idx) => {
      const k = String(v.key || v.index || idx + 1);
      sampleDataForMockup[k] = v.example || `[${k}]`;
    });
  } else if (selectedTemplate) {
    const bodyComp = selectedTemplate.components?.find(c => c.type === 'BODY');
    const textToScan = bodyComp?.text || selectedTemplate.bodyText || selectedTemplate.body_text || '';
    const matches = textToScan.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || [];
    matches.forEach(m => {
      const num = m.replace(/[{}]/g, '');
      sampleDataForMockup[num] = `[${num}]`;
    });
  }

  // Execute or schedule campaign
  async function handleLaunchBroadcast(e) {
    if (e) e.preventDefault();
    if (!file) {
      uiToast('Please upload a recipient contact file (CSV/Excel).', 'warning');
      return;
    }
    if (!selectedTemplate) {
      uiToast('Please select an approved WhatsApp template.', 'warning');
      return;
    }
    if (isScheduled && !scheduledTime) {
      uiToast('Please specify a future date and time for the scheduled dispatch.', 'warning');
      return;
    }

    setSending(true);
    setShowProgressModal(true);
    setProgressStats({ total: validationStats.valid || fileRows.length || 1, sent: 0, failed: 0, status: 'STARTING' });
    setStreamLogs([{ time: new Date().toLocaleTimeString(), text: 'Validating payload, Meta template & consent parameters...' }]);

    const formData = new FormData();
    formData.append('campaignName', campaignName || `Broadcast_${new Date().toLocaleDateString()}`);
    formData.append('file', file);
    formData.append('templateName', selectedTemplate.name);
    formData.append('templateLang', selectedTemplate.language || 'en');
    formData.append('phoneColumn', phoneColumn);
    if (nameColumn) formData.append('nameColumn', nameColumn);
    formData.append('variableMappings', JSON.stringify(variableMappings));
    if (selectedPhoneId) formData.append('phoneId', selectedPhoneId);
    if (headerMediaUrl) formData.append('headerMediaUrl', headerMediaUrl);
    if (headerMediaId) formData.append('headerMediaId', headerMediaId);
    if (isScheduled && scheduledTime) formData.append('scheduledTime', scheduledTime);
    formData.append('delayMs', String(throttleDelay));

    setLiveDelay(throttleDelay);
    setCampaignPaused(false);

    try {
      const res = await fetch('/api/broadcast/send', {
        method: 'POST',
        headers: getAuthHeaders(token),
        body: formData
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Broadcast launch failed');
      }

      const isSched = Boolean(isScheduled && scheduledTime);
      setActiveCampaign(data.campaignId);
      setIsCampaignScheduled(isSched);

      if (isSched) {
        setProgressStats({
          total: data.totalRecipients || validationStats.valid || fileRows.length || 0,
          sent: 0,
          failed: 0,
          status: 'SCHEDULED'
        });
        setStreamLogs([
          { time: formatIndianTime(new Date(), true), text: `⏰ Campaign '${campaignName || data.campaignId}' scheduled for ${formatIndianDateTime(scheduledTime)} (IST)!` },
          { time: formatIndianTime(new Date(), true), text: `Status: SCHEDULED. Target contacts: ${data.totalRecipients || validationStats.valid || fileRows.length || 0}. The scheduler will auto-launch this at the specified time.` },
          { time: formatIndianTime(new Date(), true), text: `ℹ️ You can trigger "Run Now" below to dispatch immediately or "Cancel Schedule" if you change your mind.` }
        ]);
        loadScheduledQueue();
      } else {
        setProgressStats(prev => ({ ...prev, status: 'IN_PROGRESS', total: data.totalRecipients || prev.total }));
        setStreamLogs(prev => [
          ...prev,
          { time: new Date().toLocaleTimeString(), text: `Campaign #${data.campaignId} created with ${throttleDelay}ms pacing! Initializing real-time SSE telemetry...` }
        ]);

        // Connect to SSE stream for live progress
        connectSSEStream(data.campaignId);
      }
    } catch (err) {
      setProgressStats(prev => ({ ...prev, status: 'FAILED' }));
      setStreamLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), text: `Error: ${err.message}` }]);
    } finally {
      setSending(false);
    }
  }

  async function connectSSEStream(campaignId) {
    try {
      // Cleanly terminate any prior SSE stream before opening a new one
      if (sseRef.current) {
        try { sseRef.current.close(); } catch (e) {}
        sseRef.current = null;
      }

      let streamToken = token;
      try {
        const tokenRes = await fetch('/api/broadcast/stream-token', {
          method: 'POST',
          headers: getAuthHeaders(token, { 'Content-Type': 'application/json' })
        });
        if (tokenRes.ok) {
          const tokenData = await tokenRes.json();
          if (tokenData?.streamToken) {
            streamToken = tokenData.streamToken;
          }
        }
      } catch (err) {
        console.warn('Could not fetch dedicated stream token, using fallback', err);
      }

      const eventSource = new EventSource(`/api/broadcast/stream?campaignId=${campaignId}&streamToken=${encodeURIComponent(streamToken)}`);
      sseRef.current = eventSource;
      
      eventSource.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const type = (payload.type || payload.TYPE || '').toUpperCase();
          
          if (type === 'PROGRESS') {
            const isSent = (payload.status || '').toUpperCase() === 'SENT';
            const isFailed = (payload.status || '').toUpperCase() === 'FAILED';
            setProgressStats(prev => ({
              ...prev,
              sent: payload.sent !== undefined ? payload.sent : (isSent ? prev.sent + 1 : prev.sent),
              failed: payload.failed !== undefined ? payload.failed : (isFailed ? prev.failed + 1 : prev.failed),
              total: payload.total !== undefined ? payload.total : prev.total,
              status: payload.status || prev.status
            }));
            if (payload.delayMs !== undefined) {
              setLiveDelay(payload.delayMs);
            }
            const recipientLabel = payload.lastRecipient || payload.name || payload.phone;
            if (recipientLabel) {
              const isCooldown = payload.errorCode === '131049_COOLDOWN' || payload.errorCode === '131049';
              setStreamLogs(prev => [
                {
                  time: new Date().toLocaleTimeString(),
                  isCooldown,
                  text: isSent
                    ? `✅ Sent to ${recipientLabel} (${payload.metaMessageId || 'Meta Accepted'})`
                    : isCooldown
                      ? `⚠️ Skipped ${recipientLabel}: 24h Meta Marketing Cap Active (Not Charged)`
                      : `❌ Failed to ${recipientLabel}: ${payload.error || 'Dispatch error'}`
                },
                ...prev.slice(0, 50)
              ]);
            }
          } else if (type === 'THROTTLE') {
            if (payload.delayMs !== undefined) {
              setLiveDelay(payload.delayMs);
              setStreamLogs(prev => [
                { time: new Date().toLocaleTimeString(), text: `⚡ Dispatch throttle adjusted to ${payload.delayMs}ms` },
                ...prev.slice(0, 50)
              ]);
            }
          } else if (type === 'STATUS') {
            if (payload.status) {
              const statusUpper = String(payload.status).toUpperCase();
              setProgressStats(prev => ({
                ...prev,
                status: payload.status,
                sent: payload.sent !== undefined ? payload.sent : prev.sent,
                failed: payload.failed !== undefined ? payload.failed : prev.failed,
                total: payload.total !== undefined ? payload.total : prev.total
              }));
              setCampaignPaused(statusUpper === 'PAUSED');
              setStreamLogs(prev => [
                { time: new Date().toLocaleTimeString(), text: `Status update: ${payload.status} - ${payload.message || ''}` },
                ...prev.slice(0, 50)
              ]);

              // Gracefully close stream when campaign reaches terminal status
              if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(statusUpper)) {
                if (statusUpper === 'COMPLETED') {
                  setStreamLogs(prev => [
                    { time: new Date().toLocaleTimeString(), text: '🎉 All messages dispatched to Meta Cloud API successfully!' },
                    ...prev
                  ]);
                }
                try { eventSource.close(); } catch (e) {}
                if (sseRef.current === eventSource) {
                  sseRef.current = null;
                }
              }
            }
          } else if (type === 'COMPLETED') {
            setProgressStats(prev => ({
              ...prev,
              status: 'COMPLETED',
              sent: payload.sent !== undefined ? payload.sent : prev.sent,
              failed: payload.failed !== undefined ? payload.failed : prev.failed
            }));
            setStreamLogs(prev => [
              { time: new Date().toLocaleTimeString(), text: '🎉 All messages dispatched to Meta Cloud API successfully!' },
              ...prev
            ]);
            try { eventSource.close(); } catch (e) {}
            if (sseRef.current === eventSource) {
              sseRef.current = null;
            }
          }
        } catch (e) {}
      };

      eventSource.onerror = () => {
        try { eventSource.close(); } catch (e) {}
        if (sseRef.current === eventSource) {
          sseRef.current = null;
        }
      };
    } catch (e) {
      console.warn('SSE stream fallback:', e);
    }
  }

  // Live adjustments during active broadcast
  async function handleLiveThrottleChange(newMs) {
    const val = Math.max(0, parseInt(newMs, 10) || 0);
    setLiveDelay(val);
    if (!activeCampaign) return;
    try {
      setUpdatingThrottle(true);
      await fetch(`/api/campaigns/${activeCampaign}/throttle`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ delayMs: val })
      });
    } catch (e) {
      console.warn('Failed to update live throttle:', e);
    } finally {
      setUpdatingThrottle(false);
    }
  }

  async function handleTogglePauseCampaign() {
    if (!activeCampaign) return;
    try {
      const endpoint = campaignPaused
        ? `/api/campaigns/${activeCampaign}/resume`
        : `/api/campaigns/${activeCampaign}/pause`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ delayMs: liveDelay })
      });
      const data = await res.json();
      if (data.success) {
        const nextState = !campaignPaused;
        setCampaignPaused(nextState);
        setProgressStats(prev => ({ ...prev, status: nextState ? 'PAUSED' : 'RUNNING' }));
        setStreamLogs(prev => [
          { time: new Date().toLocaleTimeString(), text: nextState ? '⏸️ Campaign paused by operator.' : '▶️ Campaign resumed.' },
          ...prev.slice(0, 50)
        ]);
      } else {
        uiToast(data.message || 'Operation failed', 'error');
      }
    } catch (e) {
      uiToast(e.message || 'Operation failed', 'error');
    }
  }

  async function handleCancelCampaign(campaignId) {
    const targetId = campaignId || activeCampaign;
    if (!targetId) return;
    const confirmed = await uiConfirm({
      title: 'Cancel Broadcast Campaign?',
      message: 'Are you sure you want to stop and cancel this broadcast campaign?',
      confirmLabel: 'Stop & Cancel',
      tone: 'error'
    });
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/campaigns/${targetId}/cancel`, {
        method: 'POST',
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (data.success) {
        setProgressStats(prev => ({ ...prev, status: 'CANCELLED' }));
        setStreamLogs(prev => [
          { time: new Date().toLocaleTimeString(), text: '🛑 Campaign cancelled by operator.' },
          ...prev
        ]);
        loadScheduledQueue();
        uiToast('Broadcast campaign has been cancelled.', 'success');
      } else {
        uiToast(data.message || 'Failed to cancel campaign', 'error');
      }
    } catch (e) {
      uiToast(e.message || 'Failed to cancel campaign', 'error');
    }
  }

  async function handleRunScheduledNow(campaignId) {
    const targetId = campaignId || activeCampaign;
    if (!targetId) return;
    const confirmed = await uiConfirm({
      title: 'Launch Scheduled Campaign Now?',
      message: 'Do you want to launch this scheduled campaign immediately right now?',
      confirmLabel: 'Launch Now'
    });
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/campaigns/${targetId}/run-now`, {
        method: 'POST',
        headers: getAuthHeaders(token)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to trigger scheduled campaign');
      }
      setIsCampaignScheduled(false);
      setShowProgressModal(true);
      setActiveCampaign(targetId);
      setProgressStats(prev => ({ ...prev, status: 'IN_PROGRESS' }));
      setStreamLogs(prev => [
        { time: new Date().toLocaleTimeString(), text: '🚀 Operator triggered scheduled broadcast immediately! Initializing live SSE telemetry...' },
        ...prev
      ]);
      connectSSEStream(targetId);
      loadScheduledQueue();
    } catch (e) {
      uiToast(e.message || 'Failed to launch scheduled campaign', 'error');
    }
  }

  const steps = [
    { number: 1, title: 'Audience & Campaign' },
    { number: 2, title: 'Template & Mapping' },
    { number: 3, title: 'Preview & Schedule' },
  ];

  const scheduledQueueColumns = [
    {
      header: 'Campaign Name',
      accessor: 'name',
      cell: (item) => <span style={{ fontWeight: 700, color: '#171719' }}>{item.name}</span>
    },
    {
      header: 'Template',
      accessor: 'template_name',
      cell: (item) => <span>{item.template_name}</span>
    },
    {
      header: 'Targets',
      numeric: true,
      cell: (item) => <span className="tabular-nums">{item.valid_contacts || item.total_contacts || 0}</span>
    },
    {
      header: 'Scheduled For (IST)',
      cell: (item) => <span style={{ color: '#7A2E83', fontWeight: 600 }}>{formatIndianDateTime(item.scheduled_at)}</span>
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (item) => (
        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => handleRunScheduledNow(item.id)}
            className="btn btn-secondary"
            style={{
              padding: '4px 10px',
              fontSize: '0.74rem',
              background: '#EDF4E6',
              color: '#2F5219',
              borderColor: '#C3D1AC',
              fontWeight: 700,
              gap: '4px'
            }}
            title="Launch this campaign immediately right now"
          >
            <Play size={12} />
            <span>Run Now</span>
          </button>
          <button
            type="button"
            onClick={() => handleCancelCampaign(item.id)}
            className="btn btn-danger"
            style={{ padding: '4px 8px', fontSize: '0.74rem' }}
            title="Cancel this scheduled broadcast"
          >
            <StopCircle size={12} />
          </button>
        </div>
      )
    }
  ];

  const contactPreviewColumns = [
    {
      header: '#',
      width: '45px',
      cell: (_, idx) => <span style={{ color: '#96969C' }}>{idx + 1}</span>
    },
    {
      header: 'Contact Name',
      cell: (row) => {
        const nameVal = nameColumn && row.data ? row.data[nameColumn] : (row.contactName || '—');
        return <span style={{ fontWeight: 600, color: '#171719' }}>{nameVal || '—'}</span>;
      }
    },
    {
      header: 'Raw Phone',
      cell: (row) => {
        const rawP = phoneColumn && row.data ? row.data[phoneColumn] : (row.rawPhone || '—');
        return <span style={{ fontFamily: 'monospace', color: '#67676B' }}>{rawP || '—'}</span>;
      }
    },
    {
      header: 'Cleaned Phone (+Country)',
      cell: (row) => (
        <span style={{ fontFamily: 'monospace', color: '#171719', fontWeight: 600 }}>
          {row.cleanPhone || '—'}
        </span>
      )
    },
    {
      header: 'Validation Status',
      cell: (row) => {
        if (row.isValid) {
          return (
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: '#EDF4E6',
              color: '#2F5219',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}>
              ✓ Valid
            </span>
          );
        }
        if (row.isDuplicate) {
          return (
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: '#FEF3C7',
              color: '#B45309',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}>
              🔁 Duplicate
            </span>
          );
        }
        return (
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            background: '#FDF0F0',
            color: '#9B2C2C',
            padding: '2px 8px',
            borderRadius: '4px',
            fontSize: '0.72rem',
            fontWeight: 600
          }}>
            ✗ {row.validationNote || 'Invalid'}
          </span>
        );
      }
    }
  ];

  return (
    <div className="app-content-container">
      {/* Page Header */}
      <header className="workspace-page-title">
        <div>
          <h1>WhatsApp campaigns</h1>
          <p>Prepare your audience, choose a template, and review before sending.</p>
        </div>
        <HelpTip text="Use an approved template and an opted-in audience. Preview the mapped fields before scheduling." />
      </header>

      {/* Upcoming Scheduled Broadcasts Queue Banner */}
      {scheduledQueue.length > 0 && (
        <div style={{
          background: '#FCF2FE',
          border: '1px solid #EFB0F6',
          borderRadius: '10px',
          padding: '14px 18px',
          marginBottom: '20px',
          boxShadow: 'var(--shadow-xs)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={18} color="#7A2E83" />
              <span style={{ fontWeight: 700, color: '#7A2E83', fontSize: '0.9rem' }}>
                Upcoming Scheduled Broadcasts ({scheduledQueue.length})
              </span>
            </div>
          </div>

          <DataTable
            density="compact"
            columns={scheduledQueueColumns}
            data={scheduledQueue}
            rows={scheduledQueue}
            pagination={false}
          />
        </div>
      )}

      <nav className="campaign-steps" aria-label="Campaign setup steps">
        {steps.map((st) => {
          const isActive = currentStep === st.number;
          const isDone = currentStep > st.number;
          const available = st.number === 1 || (st.number === 2 && file) || (st.number === 3 && file && selectedTemplate);
          return (
            <button
              key={st.number}
              type="button"
              disabled={!available}
              aria-current={isActive ? 'step' : undefined}
              className={isDone ? 'campaign-step is-done' : 'campaign-step'}
              onClick={() => setCurrentStep(st.number)}
            >
              <span className="campaign-step-index" aria-hidden="true">
                {isDone ? <CheckCircle2 size={15} /> : st.number}
              </span>
              <span>{st.title}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Form Body & Right Preview Grid */}
      <div className="broadcast-studio-grid">
        {/* Left Wizard Cards */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* STEP 1: Audience & Campaign Details */}
          {currentStep === 1 && (
            <div className="saas-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                  <Layers size={18} color="var(--brand-wa)" /> Campaign Details & Recipient Contact File
                </h2>
                <a
                  href="/Sample_WhatsApp_Contacts.xlsx"
                  download="Sample_WhatsApp_Contacts.xlsx"
                  className="btn btn-secondary"
                  style={{
                    fontSize: '0.78rem',
                    padding: '6px 12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    textDecoration: 'none',
                    color: '#3A3A3E'
                  }}
                  title="Download verified sample Excel file template"
                >
                  <Download size={14} color="var(--brand-wa)" />
                  <span>Download Demo Excel</span>
                </a>
              </div>

              <div className="grid-responsive-2col" style={{ marginBottom: '20px' }}>
                <div>
                  <label htmlFor="broadcast-campaign-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#3A3A3E', marginBottom: '6px' }}>
                    Campaign Name <span style={{ color: 'var(--error)' }}>*</span>
                  </label>
                  <input
                    id="broadcast-campaign-name"
                    type="text"
                    className="saas-input"
                    placeholder="e.g. Diwali Weekend Promo 2026"
                    value={campaignName}
                    aria-invalid={Boolean(step1Errors.campaignName)}
                    style={step1Errors.campaignName ? { borderColor: '#DC2626', background: '#FEF2F2' } : undefined}
                    onChange={e => {
                      setCampaignName(e.target.value);
                      if (step1Errors.campaignName && e.target.value.trim()) {
                        setStep1Errors(prev => ({ ...prev, campaignName: null }));
                      }
                    }}
                  />
                  {step1Errors.campaignName && (
                    <div role="alert" style={{ fontSize: '0.72rem', color: '#DC2626', fontWeight: 600, marginTop: '4px' }}>
                      {step1Errors.campaignName}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label htmlFor="broadcast-sender-line" style={{ fontSize: '0.8rem', fontWeight: 600, color: '#3A3A3E' }}>
                      WhatsApp Sender Line <span style={{ color: 'var(--error)' }}>*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAddPhoneModal(true)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--brand-wa)',
                        cursor: 'pointer',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: 0
                      }}
                    >
                      <Plus size={13} />
                      <span>Add Line</span>
                    </button>
                  </div>
                  {phoneNumbers.length === 0 ? (
                    wabaMeta?.connected && wabaMeta?.mode === 'ENV_FALLBACK' ? (
                      <div style={{
                        background: '#ECFDF5',
                        border: '1px solid #A7F3D0',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}>
                        <span style={{ fontSize: '0.78rem', color: '#065F46', fontWeight: 600 }}>
                          Platform fallback WhatsApp line active (.env).
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAddPhoneModal(true)}
                          className="btn btn-action-green"
                          style={{ padding: '4px 10px', fontSize: '0.72rem', whiteSpace: 'nowrap' }}
                        >
                          + Connect Dedicated Line
                        </button>
                      </div>
                    ) : (
                      <div style={{
                        background: '#F3F6EE',
                        border: '1px solid #C3D1AC',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}>
                        <span style={{ fontSize: '0.78rem', color: '#2F5219', fontWeight: 500 }}>
                          No active WhatsApp line connected yet.
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAddPhoneModal(true)}
                          className="btn btn-action-green"
                          style={{ padding: '4px 10px', fontSize: '0.72rem', whiteSpace: 'nowrap' }}
                        >
                          + Connect Line
                        </button>
                      </div>
                    )
                  ) : (
                    <select
                      id="broadcast-sender-line"
                      className="saas-input"
                      value={selectedPhoneId}
                      aria-invalid={Boolean(step1Errors.selectedPhoneId)}
                      style={step1Errors.selectedPhoneId ? { borderColor: '#DC2626', background: '#FEF2F2' } : undefined}
                      onChange={e => {
                        setSelectedPhoneId(e.target.value);
                        if (step1Errors.selectedPhoneId && e.target.value) {
                          setStep1Errors(prev => ({ ...prev, selectedPhoneId: null }));
                        }
                      }}
                    >
                      {phoneNumbers.map(p => {
                        const val = p.phone_number_id || p.id;
                        return (
                          <option key={p.id} value={val}>
                            {p.display_name} ({p.phone_number}) {p.is_default ? '★ Primary' : ''}
                          </option>
                        );
                      })}
                    </select>
                  )}
                  {step1Errors.selectedPhoneId && (
                    <div role="alert" style={{ fontSize: '0.72rem', color: '#DC2626', fontWeight: 600, marginTop: '4px' }}>
                      {step1Errors.selectedPhoneId}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Dispatch Throttle Selector in Step 1 */}
              <div style={{
                background: '#F5F5F6',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '12px 16px',
                marginBottom: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: '#F3F6EE',
                    border: '1px solid #C3D1AC',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-wa)'
                  }}>
                    <Zap size={16} />
                  </div>
                  <div>
                    <div style={{ fontSize: '0.825rem', fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>Dispatch Throttle Delay:</span>
                      <span style={{ color: 'var(--brand-wa)', fontWeight: 800 }}>{throttleDelay} ms</span>
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        background: currentSafetyTier.badgeBg,
                        color: currentSafetyTier.badgeColor,
                        border: `1px solid ${currentSafetyTier.badgeBorder}`
                      }}>
                        {currentSafetyTier.label}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.725rem', color: '#67676B' }}>
                      Rate: ~{msgsPerSecond} msgs/sec • Fully adjustable with live estimator in Step 3 before starting
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {THROTTLE_PRESETS.map(p => (
                    <button
                      key={p.ms}
                      type="button"
                      onClick={() => setThrottleDelay(p.ms)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        border: throttleDelay === p.ms ? '1.5px solid var(--brand-wa)' : '1px solid #D4D4D9',
                        background: throttleDelay === p.ms ? '#F3F6EE' : '#FFFFFF',
                        color: throttleDelay === p.ms ? '#2F5219' : '#67676B',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Recipient File Upload Area */}
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#3A3A3E', marginBottom: '6px' }}>
                  Upload Contact Audience (Excel / CSV) <span style={{ color: 'var(--error)' }}>*</span>
                </label>
                <div style={{
                  border: '2px dashed var(--border-color)',
                  borderRadius: '10px',
                  padding: '24px',
                  textAlign: 'center',
                  background: parsingFile ? '#F3F6EE' : '#F5F5F6',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'background 0.2s ease'
                }}>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    disabled={parsingFile}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      opacity: 0,
                      cursor: 'pointer'
                    }}
                  />
                  <UploadCloud size={32} color="var(--brand-wa)" style={{ margin: '0 auto 8px auto' }} />
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#171719' }}>
                    {parsingFile ? 'Parsing Excel/CSV with SheetJS...' : (file ? file.name : 'Drag & drop Excel or CSV file here, or click to browse')}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#67676B', marginTop: '4px' }}>
                    Supports official .xlsx, .xls, and .csv up to 25MB (e.g., Name, Phone, City, Offer columns)
                  </div>
                </div>
              </div>

              {/* Validation Summary Box */}
              {validationStats.total > 0 && (
                <div style={{
                  background: '#FFFFFF',
                  border: '1px solid var(--border-color)',
                  borderRadius: '10px',
                  padding: '16px',
                  marginBottom: '20px'
                }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#171719', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <FileCheck size={16} color="#2876B8" /> Import Validation Summary
                  </div>

                  <div className="grid-responsive-4col" style={{ marginBottom: '14px' }}>
                    <div style={{ background: '#F5F5F6', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#171719' }}>{validationStats.total}</div>
                      <div style={{ fontSize: '0.7rem', color: '#67676B' }}>Total Contacts</div>
                    </div>
                    <div style={{ background: '#EDF4E6', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#2F5219' }}>{validationStats.valid}</div>
                      <div style={{ fontSize: '0.7rem', color: '#2F5219' }}>Valid Phone Numbers</div>
                    </div>
                    <div style={{ background: '#FEF3C7', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#B45309' }}>{validationStats.duplicates}</div>
                      <div style={{ fontSize: '0.7rem', color: '#B45309' }}>Duplicates Suppressed</div>
                    </div>
                    <div style={{ background: '#FDF0F0', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#9B2C2C' }}>{validationStats.invalid}</div>
                      <div style={{ fontSize: '0.7rem', color: '#9B2C2C' }}>Invalid Numbers</div>
                    </div>
                  </div>

                  {/* Column Selectors */}
                  <div className="grid-responsive-2col" style={{ marginBottom: '16px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <label style={{ fontSize: '0.775rem', fontWeight: 600, color: '#3A3A3E' }}>
                          WhatsApp Phone Number Column
                        </label>
                        <span style={{ fontSize: '0.65rem', background: '#EDF4E6', color: '#2F5219', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                          Auto-Detected
                        </span>
                      </div>
                      <select
                        className="saas-input"
                        value={phoneColumn}
                        onChange={e => setPhoneColumn(e.target.value)}
                      >
                        {fileColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <label style={{ fontSize: '0.775rem', fontWeight: 600, color: '#3A3A3E' }}>
                          Contact / Customer Name Column
                        </label>
                        <span style={{ fontSize: '0.65rem', background: '#EDF4E6', color: '#2F5219', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                          Auto-Detected
                        </span>
                      </div>
                      <select
                        className="saas-input"
                        value={nameColumn}
                        onChange={e => {
                          setNameColumn(e.target.value);
                          if (variableMappings['1'] !== undefined) {
                            setVariableMappings(prev => ({ ...prev, '1': e.target.value }));
                          }
                        }}
                      >
                        <option value="">-- No Name Column --</option>
                        {fileColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* First 10 Contacts Preview Table */}
                  {filePreviewRows.length > 0 && (
                    <div style={{ marginTop: '16px' }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '8px'
                      }}>
                        <div style={{ fontSize: '0.825rem', fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Table size={15} color="var(--brand-wa)" />
                          <span>First 10 Contacts Preview</span>
                        </div>
                        <span style={{ fontSize: '0.75rem', color: '#67676B' }}>
                          {file?.name}
                        </span>
                      </div>

                      <DataTable
                        density="compact"
                        columns={contactPreviewColumns}
                        data={filePreviewRows.slice(0, 10)}
                        rows={filePreviewRows.slice(0, 10)}
                        pagination={false}
                        emptyTitle="No Preview Contacts"
                        emptyMessage="Upload a CSV or Excel file to preview validated phone numbers."
                      />
                    </div>
                  )}
                </div>
              )}

              {step1Errors.file && (
                <div role="alert" style={{ marginTop: '10px', padding: '8px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: '0.78rem', fontWeight: 600 }}>
                  {step1Errors.file}
                </div>
              )}

              {/* Next Step Button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px' }}>
                <button
                  type="button"
                  disabled={phoneNumbers.length === 0 && !wabaMeta?.connected}
                  title={phoneNumbers.length === 0 && !wabaMeta?.connected ? 'Connect an active WhatsApp line first' : undefined}
                  onClick={() => {
                    const nextErrors = {};
                    if (!String(campaignName || '').trim()) {
                      nextErrors.campaignName = 'Please enter a Campaign Name.';
                    }
                    if (!selectedPhoneId && !(phoneNumbers.length === 0 && wabaMeta?.connected)) {
                      nextErrors.selectedPhoneId = 'Please select or connect a WhatsApp Sender Line.';
                    }
                    if (!file) {
                      nextErrors.file = 'Please upload a recipient contact file (.xlsx, .xls, or .csv) first.';
                    }
                    if (Object.keys(nextErrors).length > 0) {
                      setStep1Errors(nextErrors);
                      const firstId = nextErrors.campaignName
                        ? 'broadcast-campaign-name'
                        : nextErrors.selectedPhoneId
                          ? 'broadcast-sender-line'
                          : null;
                      if (firstId && typeof document !== 'undefined') {
                        document.getElementById(firstId)?.focus();
                      }
                      return;
                    }
                    setStep1Errors({});
                    setCurrentStep(2);
                  }}
                  className="btn btn-primary"
                >
                  <span>Continue to Template Selection</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Template Selection & Variable Mapping */}
          {currentStep === 2 && (
            <div className="saas-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                    <Layers size={19} color="var(--brand-wa)" /> Select Official Meta Template
                  </h2>
                  <p style={{ fontSize: '0.8rem', color: '#67676B', margin: '4px 0 0 0' }}>
                    Choose pre-approved WhatsApp templates categorized by Marketing, Utility, and Authentication.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => handleSyncMetaTemplates()}
                    disabled={syncingMeta}
                    className="btn btn-action-green"
                    style={{ padding: '6px 14px', fontSize: '0.78rem', gap: '6px' }}
                    title="Fetch and synchronize approved templates directly from Meta WhatsApp Cloud API"
                  >
                    <RefreshCw size={13} className={syncingMeta ? 'pulse-glow spin' : ''} />
                    <span>{syncingMeta ? 'Syncing from Meta...' : 'Sync from Meta'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={loadData}
                    className="btn btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '0.78rem', gap: '4px' }}
                    title="Reload templates from database"
                  >
                    <RefreshCw size={13} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Multi-Template Category Tabs Bar */}
              {(() => {
                const totalCount = templates.length;
                const mktCount = templates.filter(t => (t.category || 'MARKETING').toUpperCase() === 'MARKETING').length;
                const utlCount = templates.filter(t => (t.category || '').toUpperCase() === 'UTILITY').length;
                const authCount = templates.filter(t => (t.category || '').toUpperCase() === 'AUTHENTICATION').length;

                const tabs = [
                  { key: 'ALL', label: 'All Templates', count: totalCount, icon: Layers, activeColor: '#171719', activeBg: '#EEEEF0', activeBorder: '#D4D4D9' },
                  { key: 'MARKETING', label: 'Marketing', count: mktCount, icon: Megaphone, activeColor: '#7A2E83', activeBg: '#F3E8FF', activeBorder: '#EFB0F6' },
                  { key: 'UTILITY', label: 'Utility', count: utlCount, icon: Zap, activeColor: '#2876B8', activeBg: '#EDF4E6', activeBorder: '#C3D1AC' },
                  { key: 'AUTHENTICATION', label: 'Authentication', count: authCount, icon: Lock, activeColor: '#D97706', activeBg: '#FEF3C7', activeBorder: '#FDE68A' }
                ];

                return (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '16px',
                    overflowX: 'auto',
                    paddingBottom: '4px'
                  }}>
                    {tabs.map(tab => {
                      const isSel = selectedCategory === tab.key;
                      const IconComp = tab.icon;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setSelectedCategory(tab.key)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '7px',
                            padding: '8px 14px',
                            borderRadius: '8px',
                            border: isSel ? `1.5px solid ${tab.activeColor}` : '1px solid var(--border-color)',
                            background: isSel ? tab.activeBg : '#FFFFFF',
                            color: isSel ? tab.activeColor : '#67676B',
                            fontWeight: isSel ? 700 : 600,
                            fontSize: '0.825rem',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s ease',
                            boxShadow: isSel ? '0 1px 3px rgba(0,0,0,0.06)' : 'none'
                          }}
                        >
                          <IconComp size={15} color={isSel ? tab.activeColor : '#96969C'} />
                          <span>{tab.label}</span>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            background: isSel ? '#FFFFFF' : '#EEEEF0',
                            color: isSel ? tab.activeColor : '#67676B',
                            border: `1px solid ${isSel ? tab.activeBorder : '#E5E5E8'}`
                          }}>
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Template Search & Live Meta Inspector */}
              <div style={{ display: 'flex', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '12px', color: '#96969C' }} />
                  <input
                    type="text"
                    placeholder={`Filter ${selectedCategory === 'ALL' ? 'all' : selectedCategory.toLowerCase()} templates by name or text...`}
                    className="saas-input"
                    style={{ paddingLeft: '32px', paddingRight: templateSearch ? '28px' : '10px' }}
                    value={templateSearch}
                    onChange={e => setTemplateSearch(e.target.value)}
                  />
                  {templateSearch && (
                    <button
                      type="button"
                      onClick={() => setTemplateSearch('')}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        top: '10px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: '#96969C',
                        padding: '2px'
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '6px', flex: 1.2, minWidth: '280px' }}>
                  <input
                    type="text"
                    placeholder="Paste Meta Template ID or Name..."
                    className="saas-input"
                    value={inspectInput}
                    onChange={e => setInspectInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleInspectTemplate(e); }}
                  />
                  <button
                    type="button"
                    onClick={handleInspectTemplate}
                    disabled={inspecting || !inspectInput.trim()}
                    className="btn btn-secondary"
                    style={{ whiteSpace: 'nowrap', fontSize: '0.78rem' }}
                  >
                    <Search size={14} className={inspecting ? 'pulse-glow' : ''} />
                    <span>{inspecting ? 'Inspecting...' : 'Inspect & Add'}</span>
                  </button>
                </div>
              </div>

              {/* Sync and Inspect Feedback Banners */}
              {syncFeedback && (
                <div style={{
                  padding: '9px 14px',
                  borderRadius: '8px',
                  marginBottom: '14px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: syncFeedback.type === 'success' ? '#EDF4E6' : '#FDF0F0',
                  color: syncFeedback.type === 'success' ? '#2F5219' : '#9B2C2C',
                  border: `1px solid ${syncFeedback.type === 'success' ? '#C3D1AC' : '#FDB1AF'}`
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {syncFeedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>{syncFeedback.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSyncFeedback(null)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {inspectMessage && (
                <div style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  marginBottom: '14px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  background: inspectMessage.type === 'success' ? '#EDF4E6' : '#FDF0F0',
                  color: inspectMessage.type === 'success' ? '#2F5219' : '#9B2C2C',
                  border: `1px solid ${inspectMessage.type === 'success' ? '#C3D1AC' : '#FDB1AF'}`
                }}>
                  {inspectMessage.text}
                </div>
              )}

              {/* Template Picker Grid */}
              {(() => {
                const filtered = templates.filter(tmpl => {
                  // Category Filter
                  if (selectedCategory !== 'ALL') {
                    const cat = (tmpl.category || 'MARKETING').toUpperCase();
                    if (cat !== selectedCategory) return false;
                  }
                  // Search query filter
                  if (templateSearch.trim()) {
                    const q = templateSearch.toLowerCase().trim();
                    const matchName = tmpl.name?.toLowerCase().includes(q);
                    const matchCat = tmpl.category?.toLowerCase().includes(q);
                    const matchId = String(tmpl.meta_id || tmpl.id || '').toLowerCase().includes(q);
                    const matchBody = String(tmpl.bodyText || tmpl.body_text || '').toLowerCase().includes(q);
                    if (!matchName && !matchCat && !matchId && !matchBody) return false;
                  }
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div style={{
                      padding: '36px 20px',
                      textAlign: 'center',
                      background: '#F5F5F6',
                      border: '1px dashed #D4D4D9',
                      borderRadius: '10px',
                      marginBottom: '16px'
                    }}>
                      <Layers size={32} color="#96969C" style={{ margin: '0 auto 8px auto' }} />
                      <div style={{ fontSize: '0.925rem', fontWeight: 700, color: '#3A3A3E' }}>
                        No {selectedCategory === 'ALL' ? '' : selectedCategory.toLowerCase()} templates found
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#67676B', maxWidth: '380px', margin: '4px auto 14px auto' }}>
                        {templateSearch ? `No templates matched "${templateSearch}".` : `There are no approved templates saved in the ${selectedCategory} category yet.`}
                      </div>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                        <button
                          type="button"
                          onClick={() => handleSyncMetaTemplates()}
                          disabled={syncingMeta}
                          className="btn btn-action-green"
                          style={{ fontSize: '0.78rem', padding: '6px 14px' }}
                        >
                          <RefreshCw size={13} className={syncingMeta ? 'pulse-glow spin' : ''} />
                          <span>Sync {selectedCategory === 'ALL' ? 'All' : selectedCategory} from Meta</span>
                        </button>
                        {selectedCategory !== 'ALL' && (
                          <button
                            type="button"
                            onClick={() => { setSelectedCategory('ALL'); setTemplateSearch(''); }}
                            className="btn btn-secondary"
                            style={{ fontSize: '0.78rem', padding: '6px 14px' }}
                          >
                            <span>View All Templates</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: '12px',
                    maxHeight: '320px',
                    overflowY: 'auto',
                    padding: '4px',
                    marginBottom: '16px'
                  }}>
                    {filtered.map(tmpl => {
                      const isSelected = selectedTemplate?.name === tmpl.name;
                      const catUpper = (tmpl.category || 'MARKETING').toUpperCase();
                      const varCount = Array.isArray(tmpl.variables) ? tmpl.variables.length : 0;

                      // Category specific colors
                      const catStyle = catUpper === 'UTILITY'
                        ? { bg: '#EDF4E6', color: '#2F5219', border: '#C3D1AC', label: '⚡ Utility' }
                        : catUpper === 'AUTHENTICATION'
                          ? { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A', label: '🔐 Auth' }
                          : { bg: '#F3E8FF', color: '#6B21A8', border: '#EFB0F6', label: '📢 Marketing' };

                      return (
                        <div
                          key={tmpl.name}
                          onClick={() => handleSelectTemplate(tmpl)}
                          style={{
                            padding: '14px',
                            borderRadius: '10px',
                            border: isSelected ? '2px solid var(--brand-wa)' : '1px solid var(--border-color)',
                            background: isSelected ? '#F3F6EE' : '#FFFFFF',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            boxShadow: isSelected ? '0 0 0 2px rgba(18, 140, 126, 0.18)' : 'var(--shadow-xs)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between'
                          }}
                        >
                          <div>
                            {/* Card Top: Name & Language */}
                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '8px', gap: '6px' }}>
                              <span style={{
                                fontWeight: 700,
                                fontSize: '0.875rem',
                                color: isSelected ? '#1F629C' : '#171719',
                                wordBreak: 'break-word',
                                lineHeight: 1.3
                              }}>
                                {tmpl.name}
                              </span>
                              <span className="badge badge-neutral" style={{ fontSize: '0.65rem', padding: '1px 6px', flexShrink: 0 }}>
                                {tmpl.language || 'en'}
                              </span>
                            </div>

                            {/* Card Middle Badges: Category, Status, Variables */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                              {/* Category Badge */}
                              <span style={{
                                fontSize: '0.65rem',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '4px',
                                background: catStyle.bg,
                                color: catStyle.color,
                                border: `1px solid ${catStyle.border}`
                              }}>
                                {catStyle.label}
                              </span>

                              {/* Status Badge */}
                              <span style={{
                                fontSize: '0.65rem',
                                fontWeight: 600,
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: tmpl.status === 'APPROVED' ? '#EDF4E6' : '#FEF3C7',
                                color: tmpl.status === 'APPROVED' ? '#2F5219' : '#B45309'
                              }}>
                                {tmpl.status || 'APPROVED'}
                              </span>

                              {/* Variable Count */}
                              <span style={{
                                fontSize: '0.65rem',
                                color: '#67676B',
                                background: '#EEEEF0',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontWeight: 600
                              }}>
                                {varCount > 0 ? `${varCount} vars` : 'No vars'}
                              </span>

                              {/* Flow Enabled Badge */}
                              {tmpl.hasFlowButton && (
                                <span style={{
                                  fontSize: '0.65rem',
                                  color: '#4F46E5',
                                  background: '#EEF2FF',
                                  border: '1px solid #C7D2FE',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}>
                                  ⚡ Flow
                                </span>
                              )}
                            </div>

                            {/* Body snippet */}
                            {tmpl.bodyText && (
                              <div style={{
                                fontSize: '0.73rem',
                                color: '#67676B',
                                lineHeight: 1.35,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                background: isSelected ? '#FFFFFF' : '#F5F5F6',
                                padding: '6px 8px',
                                borderRadius: '6px',
                                border: '1px solid #E5E5E8'
                              }}>
                                {tmpl.bodyText}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Selected Template Details Card */}
              {selectedTemplate && (
                <div style={{
                  background: '#F3F6EE',
                  border: '1px solid #C3D1AC',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  marginBottom: '18px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <CheckCircle2 size={16} color="#2F5219" />
                      <span style={{ fontWeight: 700, fontSize: '0.875rem', color: '#2F5219' }}>
                        {selectedTemplate.name}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#67676B' }}>
                        (Meta ID: <code>{selectedTemplate.meta_id || selectedTemplate.id || 'N/A'}</code>)
                      </span>
                      {selectedTemplate.hasFlowButton && (
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          background: '#EEF2FF',
                          color: '#4F46E5',
                          border: '1px solid #C7D2FE',
                          padding: '1px 8px',
                          borderRadius: '999px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}>
                          ⚡ WhatsApp Flow Enabled
                        </span>
                      )}
                    </div>
                    <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>
                      {selectedTemplate.status || 'APPROVED'} • {selectedTemplate.language || 'en'}
                    </span>
                  </div>
                  {selectedTemplate.bodyText && (
                    <div style={{
                      fontSize: '0.78rem',
                      color: '#3A3A3E',
                      whiteSpace: 'pre-wrap',
                      background: '#FFFFFF',
                      padding: '10px',
                      borderRadius: '6px',
                      border: '1px solid #E5E5E8',
                      maxHeight: '120px',
                      overflowY: 'auto'
                    }}>
                      {selectedTemplate.bodyText}
                    </div>
                  )}

                  {selectedTemplate.hasFlowButton && (
                    <div style={{
                      background: '#EEF2FF',
                      border: '1px solid #C7D2FE',
                      borderRadius: '6px',
                      padding: '8px 12px',
                      marginTop: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <span style={{ fontSize: '1rem' }}>⚡</span>
                      <div style={{ fontSize: '0.74rem', color: '#3730A3', lineHeight: 1.35 }}>
                        <strong>Interactive WhatsApp Flow:</strong> When delivered, our broadcast engine will automatically generate a cryptographically unique <code>flow_token</code> for each recipient. All completed form submissions will be tracked in <strong>Flows &gt; Responses</strong>.
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Dynamic Variable Mappings */}
              {selectedTemplate && Object.keys(variableMappings).length > 0 && (
                <div style={{
                  background: '#F5F5F6',
                  border: '1px solid var(--border-color)',
                  borderRadius: '10px',
                  padding: '18px',
                  marginBottom: '20px'
                }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#171719', marginBottom: '6px' }}>
                    Map Dynamic Personalization Variables
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#67676B', marginBottom: '14px' }}>
                    Match each template variable tag with a column from your uploaded contact sheet.
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                    {Object.keys(variableMappings).map(varNum => (
                      <div key={varNum}>
                        <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#3A3A3E', marginBottom: '4px' }}>
                          Variable &#123;&#123;{varNum}&#125;&#125;
                        </label>
                        <select
                          className="saas-input"
                          value={variableMappings[varNum] || ''}
                          onChange={e => setVariableMappings(prev => ({ ...prev, [varNum]: e.target.value }))}
                        >
                          <option value="">-- Choose Sheet Column --</option>
                          {fileColumns.map(col => (
                            <option key={col} value={col}>{col}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Header Media URL (Image / Document / Video) */}
              {selectedTemplate?.components?.some(c => c.type === 'HEADER' && c.format !== 'TEXT') && (() => {
                const headerComp = selectedTemplate.components.find(c => c.type === 'HEADER');
                const mediaFormat = (headerComp?.format || 'IMAGE').toUpperCase();
                const templateExampleUrl = headerComp?.example?.header_handle?.[0] || '';

                return (
                  <div style={{ marginBottom: '20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#3A3A3E', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <ImageIcon size={15} color="var(--brand-wa)" />
                        <span>Header Media URL ({mediaFormat})</span>
                        <span className="badge badge-success" style={{ fontSize: '0.65rem' }}>Meta Required</span>
                      </label>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {templateExampleUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMediaUrl(templateExampleUrl);
                              setHeaderMediaId('');
                            }}
                            className="btn btn-secondary"
                            style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                          >
                            Use Template Default
                          </button>
                        )}
                        <label className="btn btn-secondary" style={{ padding: '2px 8px', fontSize: '0.72rem', cursor: 'pointer', margin: 0 }}>
                          <span>{uploadingMedia ? 'Uploading...' : '📁 Upload File'}</span>
                          <input
                            type="file"
                            accept="image/*,application/pdf,video/mp4"
                            onChange={handleMediaFileUpload}
                            disabled={uploadingMedia}
                            style={{ display: 'none' }}
                          />
                        </label>
                      </div>
                    </div>

                    <input
                      type="url"
                      className="saas-input"
                      placeholder="https://example.com/banner.jpg or click Upload File"
                      value={headerMediaUrl}
                      onChange={e => {
                        setHeaderMediaUrl(e.target.value);
                        setHeaderMediaId('');
                      }}
                      style={{ fontSize: '0.85rem' }}
                    />

                    {headerMediaUrl && (
                      <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '10px', background: '#F5F5F6', padding: '6px 10px', borderRadius: '6px', border: '1px solid #E5E5E8' }}>
                        <img
                          src={headerMediaUrl}
                          alt="Header preview"
                          onError={e => { e.target.style.display = 'none'; }}
                          style={{ width: '40px', height: '30px', objectFit: 'cover', borderRadius: '4px' }}
                        />
                        <span style={{ fontSize: '0.75rem', color: '#67676B', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {headerMediaId ? `Meta Media ID: ${headerMediaId}` : headerMediaUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMediaUrl('');
                            setHeaderMediaId('');
                          }}
                          style={{ border: 'none', background: 'transparent', color: '#96969C', cursor: 'pointer', fontSize: '0.8rem' }}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Navigation Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '16px' }}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="btn btn-secondary"
                >
                  <ChevronLeft size={16} />
                  <span>Back to Contacts</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentStep(3)}
                  className="btn btn-primary"
                >
                  <span>Review & Schedule</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Review, Consent & Scheduling */}
          {currentStep === 3 && (
            <div className="saas-card" style={{ padding: '24px' }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#171719', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={18} color="var(--brand-wa)" /> Review, Consent & Scheduling
              </h2>

              {/* Campaign Summary Card */}
              <div style={{
                background: '#F5F5F6',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '18px',
                marginBottom: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '0.85rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E5E5E8', paddingBottom: '8px' }}>
                  <span style={{ color: '#67676B' }}>Campaign Name:</span>
                  <span style={{ fontWeight: 700, color: '#171719' }}>{campaignName || 'Unnamed Broadcast'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E5E5E8', paddingBottom: '8px' }}>
                  <span style={{ color: '#67676B' }}>Sender Line:</span>
                  <span style={{ fontWeight: 700, color: '#171719' }}>
                    {(() => {
                      const activePhone = phoneNumbers.find(p => (p.phone_number_id === selectedPhoneId || p.id === selectedPhoneId));
                      return activePhone ? `${activePhone.display_name} (${activePhone.phone_number})` : (selectedPhoneId || 'Default WhatsApp Line');
                    })()}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E5E5E8', paddingBottom: '8px' }}>
                  <span style={{ color: '#67676B' }}>Template:</span>
                  <span style={{ fontWeight: 700, color: '#2876B8' }}>{selectedTemplate?.name}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E5E5E8', paddingBottom: '8px' }}>
                  <span style={{ color: '#67676B' }}>Valid Recipients:</span>
                  <span style={{ fontWeight: 700, color: '#2F5219' }}>{validationStats.valid || fileRows.length} Contacts</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E5E5E8', paddingBottom: '8px' }}>
                  <span style={{ color: '#67676B' }}>Dispatch Throttle:</span>
                  <span style={{ fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ color: 'var(--brand-wa)' }}>{throttleDelay} ms</span>
                    <span style={{ fontSize: '0.75rem', color: '#2876B8', fontWeight: 600 }}>({msgsPerSecond} msg/s • Est. ~{estimatedBroadcastDuration})</span>
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#67676B' }}>Duplicates Suppressed:</span>
                  <span style={{ fontWeight: 600, color: '#B45309' }}>{validationStats.duplicates} Contacts</span>
                </div>
              </div>

              {/* Dedicated Dispatch Throttle Delay Control Card */}
              <div style={{
                background: '#FFFFFF',
                border: '1px solid var(--border-color)',
                borderRadius: '12px',
                padding: '20px',
                marginBottom: '20px',
                boxShadow: 'var(--shadow-xs)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      background: '#F3F6EE',
                      border: '1px solid #C3D1AC',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--brand-wa)'
                    }}>
                      <Sliders size={18} />
                    </div>
                    <div>
                      <h3 style={{ fontSize: '0.975rem', fontWeight: 700, color: '#171719', margin: 0 }}>
                        Dispatch Throttle Delay & Pacing Control
                      </h3>
                      <div style={{ fontSize: '0.75rem', color: '#67676B', marginTop: '2px' }}>
                        Set the spacing in milliseconds between each message before starting the broadcast
                      </div>
                    </div>
                  </div>

                  <div style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: currentSafetyTier.badgeBg,
                    color: currentSafetyTier.badgeColor,
                    border: `1px solid ${currentSafetyTier.badgeBorder}`
                  }}>
                    {currentSafetyTier.label}
                  </div>
                </div>

                {/* Preset Speed Buttons */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#67676B', marginBottom: '8px' }}>
                    Recommended Delay Presets:
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
                    {THROTTLE_PRESETS.map(p => {
                      const isSel = throttleDelay === p.ms;
                      return (
                        <button
                          key={p.ms}
                          type="button"
                          onClick={() => setThrottleDelay(p.ms)}
                          style={{
                            padding: '10px 8px',
                            borderRadius: '8px',
                            border: isSel ? '2px solid var(--brand-wa)' : '1px solid #D4D4D9',
                            background: isSel ? '#F3F6EE' : '#F5F5F6',
                            color: isSel ? '#2F5219' : '#3A3A3E',
                            cursor: 'pointer',
                            textAlign: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>{p.label}</div>
                          <div style={{ fontSize: '0.675rem', color: isSel ? '#2F5219' : '#67676B', marginTop: '2px' }}>
                            {p.ms} ms ({p.hint})
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Dispatch Delay Slider with Clickable Milestone Points */}
                <div style={{
                  background: '#F5F5F6',
                  border: '1px solid #E5E5E8',
                  borderRadius: '12px',
                  padding: '16px 18px',
                  marginBottom: '16px'
                }}>
                  {/* Top Row: Label, Safety Tier Badge, Manual Number Input */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <label htmlFor="step3ThrottleSlider" style={{ fontSize: '0.85rem', fontWeight: 700, color: '#171719', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>Adjust Dispatch Delay:</span>
                      </label>
                      <div style={{ fontSize: '0.72rem', color: '#67676B', marginTop: '2px' }}>
                        Click any point on the bar or drag to fine-tune pacing
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '3px 9px',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: currentSafetyTier.badgeBg,
                        color: currentSafetyTier.badgeColor,
                        border: `1px solid ${currentSafetyTier.badgeBorder}`
                      }}>
                        {currentSafetyTier.label}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input
                          type="number"
                          min="0"
                          max="10000"
                          step="25"
                          value={throttleDelay}
                          onChange={e => setThrottleDelay(Math.max(0, parseInt(e.target.value, 10) || 0))}
                          className="saas-input"
                          style={{
                            width: '95px',
                            padding: '5px 8px',
                            fontSize: '0.9rem',
                            fontWeight: 800,
                            color: '#171719',
                            textAlign: 'right'
                          }}
                        />
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#67676B' }}>ms</span>
                      </div>
                    </div>
                  </div>

                  {/* Slider Track with Clickable Milestone Points on the Bar */}
                  <div className="throttle-bar-container" style={{ padding: '14px 6px 6px 6px' }}>
                    <div className="throttle-bar-track">
                      {/* Gradient Fill Track */}
                      <div
                        className="throttle-bar-fill"
                        style={{ width: `${Math.min(100, Math.max(0, delayToPercent(throttleDelay)))}%` }}
                      />

                      {/* Interactive Clickable Milestone Points along the bar */}
                      {DELAY_MILESTONES.map(m => {
                        const isCurrent = Math.abs(throttleDelay - m.ms) < 15;
                        const isPassed = throttleDelay >= m.ms;
                        return (
                          <div
                            key={m.ms}
                            className="throttle-milestone-node"
                            onClick={(e) => {
                              e.stopPropagation();
                              setThrottleDelay(m.ms);
                            }}
                            title={`${m.label} (${m.tag}) • ${m.speed}`}
                            style={{ left: `${m.pct}%` }}
                          >
                            <div
                              className={`throttle-milestone-dot ${isPassed ? 'passed' : 'unpassed'} ${isCurrent ? 'active' : ''}`}
                              style={{
                                width: isCurrent ? '16px' : '12px',
                                height: isCurrent ? '16px' : '12px',
                                background: isCurrent ? '#2876B8' : (isPassed ? '#2876B8' : '#FFFFFF'),
                                border: isCurrent ? '3px solid #FFFFFF' : (isPassed ? '2px solid #FFFFFF' : '2px solid #96969C'),
                                boxShadow: isCurrent 
                                  ? '0 0 0 3px #2876B8, 0 2px 8px rgba(18, 140, 126, 0.45)' 
                                  : (isPassed ? '0 1px 3px rgba(0,0,0,0.2)' : '0 1px 3px rgba(0,0,0,0.1)')
                              }}
                            >
                              {isCurrent && (
                                <div style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#FFFFFF' }} />
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Native Range Slider Overlaid for smooth dragging */}
                      <input
                        id="step3ThrottleSlider"
                        className="throttle-native-slider"
                        type="range"
                        min="0"
                        max="100"
                        step="0.5"
                        value={Math.min(100, Math.max(0, delayToPercent(throttleDelay)))}
                        onChange={e => setThrottleDelay(percentToDelay(parseFloat(e.target.value)))}
                      />
                    </div>

                    {/* Milestone Labels Directly Under Each Point */}
                    <div style={{
                      position: 'relative',
                      height: '38px',
                      marginTop: '16px',
                      userSelect: 'none'
                    }}>
                      {DELAY_MILESTONES.map((m, idx) => {
                        const isCurrent = Math.abs(throttleDelay - m.ms) < 15;
                        let transformAlign = 'translateX(-50%)';
                        if (idx === 0) transformAlign = 'translateX(0)';
                        else if (idx === DELAY_MILESTONES.length - 1) transformAlign = 'translateX(-100%)';

                        return (
                          <button
                            key={m.ms}
                            type="button"
                            className={`throttle-milestone-btn ${isCurrent ? 'active' : ''}`}
                            onClick={() => setThrottleDelay(m.ms)}
                            style={{
                              position: 'absolute',
                              left: `${m.pct}%`,
                              transform: transformAlign
                            }}
                          >
                            <div style={{
                              fontSize: '0.725rem',
                              fontWeight: isCurrent ? 800 : 700,
                              color: isCurrent ? '#2F5219' : '#3A3A3E'
                            }}>
                              {m.label}
                            </div>
                            <div style={{
                              fontSize: '0.625rem',
                              fontWeight: 600,
                              color: isCurrent ? '#2F5219' : '#96969C'
                            }}>
                              {m.tag}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Calculated Metrics Grid */}
                <div className="grid-responsive-3col" style={{ marginBottom: '14px' }}>
                  <div style={{ background: '#F5F5F6', border: '1px solid #E5E5E8', padding: '10px 12px', borderRadius: '8px' }}>
                    <div style={{ fontSize: '0.7rem', color: '#67676B', fontWeight: 600, textTransform: 'uppercase' }}>Dispatch Speed</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#171719', marginTop: '2px' }}>
                      ~{msgsPerSecond} <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#67676B' }}>msgs/sec</span>
                    </div>
                  </div>

                  <div style={{ background: '#F5F5F6', border: '1px solid #E5E5E8', padding: '10px 12px', borderRadius: '8px' }}>
                    <div style={{ fontSize: '0.7rem', color: '#67676B', fontWeight: 600, textTransform: 'uppercase' }}>Est. Total Duration</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--brand-wa)', marginTop: '2px' }}>
                      ~{estimatedBroadcastDuration}
                    </div>
                  </div>

                  <div style={{ background: '#F5F5F6', border: '1px solid #E5E5E8', padding: '10px 12px', borderRadius: '8px' }}>
                    <div style={{ fontSize: '0.7rem', color: '#67676B', fontWeight: 600, textTransform: 'uppercase' }}>Target Recipients</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#171719', marginTop: '2px' }}>
                      {totalTargetRecipients} <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#67676B' }}>contacts</span>
                    </div>
                  </div>
                </div>

                {/* Safety Recommendation Notice */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '0.775rem',
                  color: currentSafetyTier.badgeColor,
                  background: currentSafetyTier.badgeBg,
                  border: `1px solid ${currentSafetyTier.badgeBorder}`,
                  padding: '10px 14px',
                  borderRadius: '8px'
                }}>
                  <ShieldCheck size={16} style={{ flexShrink: 0 }} />
                  <div>{currentSafetyTier.desc}</div>
                </div>
              </div>

              {/* Cost Estimate with 18% GST Breakdown (Oct 2026 Tariffs) */}
              {(() => {
                const category = String(selectedTemplate?.category || 'MARKETING').toUpperCase();
                const unitRate = (category === 'UTILITY' || category === 'AUTHENTICATION' || category === 'AUTH') ? 0.1150 : 0.8631;
                const subtotal = totalTargetRecipients * unitRate;
                const gst = (subtotal * 18.0) / 100;
                const total = subtotal + gst;
                return (
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '10px',
                    padding: '16px 18px',
                    marginBottom: '20px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#171719', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Meta Tariff & Spend Estimate (India INR)
                      </span>
                      <span className="badge" style={{ background: '#EDE9FE', color: '#6D28D9', fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px' }}>
                        {category} • ₹{unitRate.toFixed(4)} / msg
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', textAlign: 'center' }}>
                      <div style={{ background: '#F9FAFB', padding: '10px', borderRadius: '8px', border: '1px solid #E5E7EB' }}>
                        <div style={{ fontSize: '0.68rem', color: '#6B7280', fontWeight: 600 }}>Subtotal ({totalTargetRecipients} msgs)</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#111827', marginTop: '2px' }}>₹{subtotal.toFixed(2)}</div>
                      </div>
                      <div style={{ background: '#F9FAFB', padding: '10px', borderRadius: '8px', border: '1px solid #E5E7EB' }}>
                        <div style={{ fontSize: '0.68rem', color: '#6B7280', fontWeight: 600 }}>GST (18.0%)</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#B45309', marginTop: '2px' }}>₹{gst.toFixed(2)}</div>
                      </div>
                      <div style={{ background: '#ECFDF5', padding: '10px', borderRadius: '8px', border: '1px solid #A7F3D0' }}>
                        <div style={{ fontSize: '0.68rem', color: '#047857', fontWeight: 700 }}>Total Estimated</div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#065F46', marginTop: '2px' }}>₹{total.toFixed(2)}</div>
                      </div>
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#9CA3AF', marginTop: '8px', textAlign: 'right' }}>
                      * Billed only upon successful Meta delivery. Undelivered messages or Meta 131049 marketing caps are automatically waived (₹0).
                    </div>
                  </div>
                );
              })()}

              {/* Scheduling Options */}
              <div style={{
                background: '#FFFFFF',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '18px',
                marginBottom: '20px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <input
                    type="checkbox"
                    id="scheduleToggle"
                    checked={isScheduled}
                    onChange={e => setIsScheduled(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: 'var(--brand-wa)', cursor: 'pointer' }}
                  />
                  <label htmlFor="scheduleToggle" style={{ fontSize: '0.9rem', fontWeight: 700, color: '#171719', cursor: 'pointer' }}>
                    Schedule for Future Dispatch
                  </label>
                </div>

                {isScheduled && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label style={{ fontSize: '0.8rem', fontWeight: 600, color: '#3A3A3E' }}>
                        Dispatch Date & Time (Indian Standard Time - IST)
                      </label>
                      <span className="badge" style={{ background: '#EDE9FE', color: '#7A2E83', fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px' }}>
                        🇮🇳 UTC+05:30 (Asia/Kolkata)
                      </span>
                    </div>
                    <input
                      type="datetime-local"
                      className="saas-input"
                      value={scheduledTime}
                      min={getIndianCurrentInputString(2)}
                      onChange={e => setScheduledTime(e.target.value)}
                    />
                    <div style={{ fontSize: '0.72rem', color: '#67676B', marginTop: '6px' }}>
                      Campaign will auto-launch when clock reaches this exact Indian Standard Time.
                    </div>
                  </div>
                )}
              </div>

              {/* Platform Consent Disclaimer */}
              <div style={{
                background: '#EFF6FF',
                border: '1px solid #BFDBFE',
                borderRadius: '8px',
                padding: '14px',
                fontSize: '0.78rem',
                color: '#1E40AF',
                lineHeight: 1.5,
                marginBottom: '24px',
                display: 'flex',
                gap: '10px'
              }}>
                <Info size={18} style={{ flexShrink: 0 }} />
                <div>
                  <strong>Meta WhatsApp Cloud API Compliance:</strong> Outbound messages require recipient opt-in consent. Unsolicited spam violates Meta policies and will lead to WhatsApp Business Account tier downgrades.
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="btn btn-secondary"
                >
                  <ChevronLeft size={16} />
                  <span>Back to Template</span>
                </button>

                <button
                  type="button"
                  onClick={handleLaunchBroadcast}
                  disabled={sending}
                  className="btn btn-action-green"
                  style={{ padding: '10px 24px', fontSize: '0.925rem' }}
                >
                  <Send size={16} />
                  <span>{isScheduled ? 'Confirm & Schedule Campaign' : 'Confirm & Launch Broadcast Now'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Live WhatsApp Smartphone Handset */}
        <div style={{ position: 'sticky', top: '90px' }}>
          <div style={{ marginBottom: '12px', textAlign: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#67676B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Live WhatsApp Handset Preview
            </span>
          </div>

          <PhoneMockup
            template={selectedTemplate}
            sampleData={sampleDataForMockup}
            mediaUrl={headerMediaUrl}
          />
        </div>
      </div>

      {/* Real-time SSE Progress & Execution Modal */}
      {showProgressModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            maxWidth: '640px',
            width: '100%',
            padding: '28px',
            boxShadow: 'var(--shadow-xl)',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: (isCampaignScheduled || progressStats.status === 'SCHEDULED') ? '#F3E8FF' : (progressStats.status === 'COMPLETED' ? '#EDF4E6' : '#F3F6EE'),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  {(isCampaignScheduled || progressStats.status === 'SCHEDULED') ? (
                    <Clock size={18} color="#7A2E83" />
                  ) : (
                    <Send size={18} color={progressStats.status === 'COMPLETED' ? '#2F5219' : '#2876B8'} />
                  )}
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#171719' }}>
                    {(isCampaignScheduled || progressStats.status === 'SCHEDULED')
                      ? 'Campaign Scheduled in Queue'
                      : progressStats.status === 'COMPLETED'
                      ? 'Broadcast Dispatched!'
                      : 'Broadcasting in Progress...'}
                  </h3>
                  <div style={{ fontSize: '0.75rem', color: '#67676B' }}>
                    Campaign #{activeCampaign} • {(isCampaignScheduled || progressStats.status === 'SCHEDULED') ? 'Scheduled Dispatch' : 'Live SSE Stream'}
                  </div>
                </div>
              </div>

              <button
                onClick={() => setShowProgressModal(false)}
                style={{ background: 'none', border: 'none', color: '#67676B', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Counters */}
            <div className="grid-responsive-3col" style={{ marginBottom: '20px' }}>
              <div style={{ background: '#F5F5F6', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#171719' }}>{progressStats.total}</div>
                <div style={{ fontSize: '0.72rem', color: '#67676B' }}>Total Targets</div>
              </div>
              <div style={{ background: '#EDF4E6', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#2F5219' }}>{progressStats.sent}</div>
                <div style={{ fontSize: '0.72rem', color: '#2F5219' }}>Dispatched</div>
              </div>
              <div style={{ background: '#FDF0F0', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#9B2C2C' }}>{progressStats.failed}</div>
                <div style={{ fontSize: '0.72rem', color: '#9B2C2C' }}>Failed</div>
              </div>
            </div>

            {/* Progress Bar */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{
                width: '100%',
                height: '8px',
                borderRadius: '999px',
                background: '#EEEEF0',
                overflow: 'hidden'
              }}>
                <div style={{
                  width: `${progressStats.total > 0 ? (progressStats.sent / progressStats.total) * 100 : 0}%`,
                  height: '100%',
                  background: 'var(--brand-wa)',
                  borderRadius: '999px',
                  transition: 'width 0.3s ease'
                }} />
              </div>
            </div>

            {/* Scheduled Information Card inside modal */}
            {(isCampaignScheduled || progressStats.status === 'SCHEDULED') && progressStats.status !== 'CANCELLED' && progressStats.status !== 'IN_PROGRESS' && (
              <div style={{
                background: '#FCF2FE',
                border: '1px solid #EFB0F6',
                borderRadius: '10px',
                padding: '14px 16px',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Clock size={22} color="#7A2E83" />
                  <div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#7A2E83' }}>
                      Scheduled for {scheduledTime ? `${formatIndianDateTime(scheduledTime)} (IST)` : 'Future Date/Time'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#7A2E83' }}>
                      Waiting in queue. You can run it immediately or cancel this schedule.
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => handleRunScheduledNow(activeCampaign)}
                    className="btn btn-primary"
                    style={{ fontSize: '0.78rem', padding: '6px 12px', background: '#2876B8', border: 'none', gap: '6px' }}
                  >
                    <Play size={13} />
                    <span>Run Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelCampaign(activeCampaign)}
                    className="btn btn-danger"
                    style={{ fontSize: '0.78rem', padding: '6px 12px', gap: '6px' }}
                  >
                    <StopCircle size={13} />
                    <span>Cancel Schedule</span>
                  </button>
                </div>
              </div>
            )}

            {/* Live Throttle & Pacing Adjuster */}
            <div style={{
              background: '#F5F5F6',
              border: '1px solid var(--border-color)',
              borderRadius: '10px',
              padding: '12px 14px',
              marginBottom: '16px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Zap size={15} color="var(--brand-wa)" />
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#171719' }}>
                    Active Dispatch Throttle:
                  </span>
                  <span style={{ fontSize: '0.825rem', fontWeight: 800, color: 'var(--brand-wa)' }}>
                    {liveDelay} ms
                  </span>
                  <span style={{ fontSize: '0.72rem', color: '#67676B' }}>
                    (~{(1000 / (liveDelay || 1)).toFixed(1)} msgs/sec)
                  </span>
                  {updatingThrottle && (
                    <span style={{ fontSize: '0.675rem', color: '#D97706', fontWeight: 600 }}>Syncing...</span>
                  )}
                </div>

                {/* Quick Presets during run */}
                <div style={{ display: 'flex', gap: '4px' }}>
                  {[100, 250, 500, 1000].map(ms => (
                    <button
                      key={ms}
                      type="button"
                      disabled={progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED'}
                      onClick={() => handleLiveThrottleChange(ms)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '4px',
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        border: liveDelay === ms ? '1px solid var(--brand-wa)' : '1px solid #D4D4D9',
                        background: liveDelay === ms ? '#F3F6EE' : '#FFFFFF',
                        color: liveDelay === ms ? '#2F5219' : '#67676B',
                        cursor: 'pointer'
                      }}
                    >
                      {ms}ms
                    </button>
                  ))}
                </div>
              </div>

              {/* Slider for on-the-fly adjustment with interactive milestone points */}
              <div className="throttle-bar-container" style={{ padding: '12px 6px 4px 6px' }}>
                <div className="throttle-bar-track" style={{ height: '6px' }}>
                  <div
                    className="throttle-bar-fill"
                    style={{ width: `${Math.min(100, Math.max(0, delayToPercent(liveDelay)))}%` }}
                  />

                  {/* Interactive milestone points on the live bar */}
                  {DELAY_MILESTONES.map(m => {
                    const isCurrent = Math.abs(liveDelay - m.ms) < 15;
                    const isPassed = liveDelay >= m.ms;
                    return (
                      <div
                        key={m.ms}
                        className="throttle-milestone-node"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (progressStats.status !== 'COMPLETED' && progressStats.status !== 'CANCELLED') {
                            handleLiveThrottleChange(m.ms);
                          }
                        }}
                        title={`${m.label} (${m.tag}) • ${m.speed}`}
                        style={{
                          left: `${m.pct}%`,
                          cursor: (progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED') ? 'not-allowed' : 'pointer'
                        }}
                      >
                        <div
                          className={`throttle-milestone-dot ${isPassed ? 'passed' : 'unpassed'} ${isCurrent ? 'active' : ''}`}
                          style={{
                            width: isCurrent ? '14px' : '10px',
                            height: isCurrent ? '14px' : '10px',
                            background: isCurrent ? '#2876B8' : (isPassed ? '#2876B8' : '#FFFFFF'),
                            border: isCurrent ? '2.5px solid #FFFFFF' : (isPassed ? '1.5px solid #FFFFFF' : '1.5px solid #96969C'),
                            boxShadow: isCurrent ? '0 0 0 2.5px #2876B8' : '0 1px 2px rgba(0,0,0,0.1)'
                          }}
                        />
                      </div>
                    );
                  })}

                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="0.5"
                    disabled={progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED'}
                    value={Math.min(100, Math.max(0, delayToPercent(liveDelay)))}
                    onChange={e => handleLiveThrottleChange(percentToDelay(parseFloat(e.target.value)))}
                    className="throttle-native-slider"
                    style={{
                      cursor: (progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED') ? 'not-allowed' : 'pointer'
                    }}
                  />
                </div>

                {/* Milestone mini labels */}
                <div style={{ position: 'relative', height: '22px', marginTop: '10px' }}>
                  {DELAY_MILESTONES.map((m, idx) => {
                    const isCurrent = Math.abs(liveDelay - m.ms) < 15;
                    let transformAlign = 'translateX(-50%)';
                    if (idx === 0) transformAlign = 'translateX(0)';
                    else if (idx === DELAY_MILESTONES.length - 1) transformAlign = 'translateX(-100%)';

                    return (
                      <button
                        key={m.ms}
                        type="button"
                        disabled={progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED'}
                        onClick={() => handleLiveThrottleChange(m.ms)}
                        style={{
                          position: 'absolute',
                          left: `${m.pct}%`,
                          transform: transformAlign,
                          background: isCurrent ? '#F3F6EE' : 'transparent',
                          border: isCurrent ? '1px solid #C3D1AC' : '1px solid transparent',
                          borderRadius: '4px',
                          padding: '1px 4px',
                          cursor: (progressStats.status === 'COMPLETED' || progressStats.status === 'CANCELLED') ? 'not-allowed' : 'pointer',
                          fontSize: '0.675rem',
                          fontWeight: isCurrent ? 800 : 600,
                          color: isCurrent ? '#2F5219' : '#67676B'
                        }}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Real-time Log Box */}
            <div style={{
              background: '#171719',
              color: '#F5F5F6',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.75rem',
              padding: '14px',
              borderRadius: '8px',
              height: '180px',
              overflowY: 'auto',
              marginBottom: '20px'
            }}>
              {streamLogs.map((log, idx) => (
                <div key={idx} style={{ marginBottom: '4px', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ color: '#67676B' }}>[{log.time}]</span>
                  {log.isCooldown && (
                    <span style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FCD34D', fontSize: '0.65rem', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                      Meta Marketing Cap (Not Charged)
                    </span>
                  )}
                  <span>{log.text}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                {(isCampaignScheduled || progressStats.status === 'SCHEDULED') && progressStats.status !== 'CANCELLED' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleRunScheduledNow(activeCampaign)}
                      className="btn btn-secondary"
                      style={{
                        padding: '7px 14px',
                        fontSize: '0.78rem',
                        gap: '6px',
                        background: '#EDF4E6',
                        color: '#2F5219',
                        border: '1px solid #C3D1AC',
                        fontWeight: 700
                      }}
                    >
                      <Play size={13} />
                      <span>Run Now Immediately</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCancelCampaign(activeCampaign)}
                      className="btn btn-danger"
                      style={{ padding: '7px 14px', fontSize: '0.78rem', gap: '6px' }}
                    >
                      <StopCircle size={13} />
                      <span>Cancel Schedule</span>
                    </button>
                  </>
                ) : progressStats.status !== 'COMPLETED' && progressStats.status !== 'CANCELLED' && (
                  <>
                    <button
                      type="button"
                      onClick={handleTogglePauseCampaign}
                      className="btn btn-secondary"
                      style={{ padding: '7px 12px', fontSize: '0.78rem', gap: '6px' }}
                    >
                      {campaignPaused ? <Play size={13} color="#2876B8" /> : <Pause size={13} color="#D97706" />}
                      <span>{campaignPaused ? 'Resume Broadcast' : 'Pause Broadcast'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCancelCampaign(activeCampaign)}
                      className="btn btn-danger"
                      style={{ padding: '7px 12px', fontSize: '0.78rem', gap: '6px' }}
                    >
                      <StopCircle size={13} />
                      <span>Stop Broadcast</span>
                    </button>
                  </>
                )}
              </div>

              <button
                onClick={() => setShowProgressModal(false)}
                className="btn btn-secondary"
                style={{ padding: '8px 16px' }}
              >
                Close Monitor
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add WhatsApp Number Modal */}
      <AddPhoneNumberModal
        isOpen={showAddPhoneModal}
        onClose={() => setShowAddPhoneModal(false)}
        onPhoneAdded={handlePhoneAdded}
        onSuccess={handlePhoneAdded}
        onAdded={handlePhoneAdded}
      />

      {/* WABA ID Prompt Modal for Syncing Templates */}
      {showWabaPromptModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            boxShadow: 'var(--shadow-xl)',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: '#F3F6EE',
                  color: 'var(--brand-wa)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <RefreshCw size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#171719', margin: 0 }}>
                    Enter WhatsApp Business Account ID
                  </h3>
                  <div style={{ fontSize: '0.75rem', color: '#67676B' }}>
                    Required by Meta to fetch message templates
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWabaPromptModal(false)}
                style={{ background: 'none', border: 'none', color: '#67676B', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.8rem', color: '#67676B', lineHeight: 1.45, marginBottom: '16px' }}>
              To sync all approved templates from Meta directly into your workspace, please enter your <strong>WABA ID</strong> (WhatsApp Business Account ID). You can find this in your <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" style={{ color: 'var(--brand-wa)', fontWeight: 600 }}>Meta App Dashboard</a> under <em>WhatsApp &gt; API Setup</em>.
            </p>

            <form onSubmit={handleSaveWabaAndSync}>
              <div style={{ marginBottom: '18px' }}>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#3A3A3E', marginBottom: '6px' }}>
                  WhatsApp Business Account ID (WABA ID) <span style={{ color: 'var(--error)' }}>*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. 104829375820491"
                  className="saas-input"
                  required
                  value={wabaModalInput}
                  onChange={e => setWabaModalInput(e.target.value)}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowWabaPromptModal(false)}
                  className="btn btn-secondary"
                  disabled={savingWaba}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWaba || !wabaModalInput.trim()}
                  className="btn btn-action-green"
                  style={{ gap: '6px' }}
                >
                  <RefreshCw size={14} className={savingWaba ? 'pulse-glow spin' : ''} />
                  <span>{savingWaba ? 'Saving & Syncing...' : 'Save & Sync Templates'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
