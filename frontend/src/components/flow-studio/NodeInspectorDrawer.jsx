import React, { useState, useMemo } from 'react';
import {
  X,
  Plus,
  Trash2,
  AlertTriangle,
  AlertCircle,
  Tag,
  Copy,
  Check,
  Link2,
  Key,
  ShieldCheck,
  Image,
  Upload,
  FileText,
  Video,
  Play,
  Pin,
  Shield,
  Clock
} from 'lucide-react';
import { validateFlowGraph } from './flowGraphValidator';
import { getNodeDefinition } from './nodeDefinitions';
import SchemaDrivenConfigFields from './SchemaDrivenConfigFields';
import { automationApi } from '../../features/automation/api/automationApi';
import { uiToast } from '../ui';

const APPROVED_ACTIONS = [
  { id: 'HOSPITALITY_CHECK_AVAILABILITY', label: '🏨 Check Room Inventory Availability', desc: 'Validates sellable room counts between check-in and check-out dates' },
  { id: 'HOSPITALITY_CALCULATE_QUOTE', label: '💵 Calculate Stay Quotation & Taxes', desc: 'Authoritative dynamic pricing with seasonal slabs, extra adult/child rates & GST' },
  { id: 'HOSPITALITY_CREATE_ENQUIRY', label: '📋 Create CRM Booking Enquiry', desc: 'Records verified booking enquiry, links quote and assigns front-desk staff' },
  { id: 'HOSPITALITY_LOOKUP_FAQ', label: '📖 Lookup Concierge Property FAQ', desc: 'Retrieves answers on timings, dining, pool, policies or travel routes' },
  { id: 'FETCH_PROPERTY_INFO', label: '🏷️ Fetch Property Details', desc: 'Loads property name, address, contact numbers, and amenities' },
  { id: 'ASSIGN_STAFF', label: '👤 Assign Staff Member', desc: 'Routes conversation to on-duty reservations officer' },
  { id: 'B2B_CALCULATE_SALES_QUOTE', label: '💼 Calculate B2B Software Quote & GST', desc: 'Dynamic software tier calculation based on seats and monthly volume' },
  { id: 'B2B_CREATE_SALES_DEAL', label: '🚀 Create CRM B2B Sales Deal', desc: 'Initializes deal record with stage QUALIFIED_PROSPECT and assigns account exec' },
  { id: 'GENERATE_PAYMENT_LINK', label: '💳 Generate Secure Payment Deposit Link', desc: 'Generates Razorpay / SARVYA Pay checkout link with payment ID' }
];

const EMPTY_OBJECT = Object.freeze({});
const EMPTY_ARRAY = Object.freeze([]);

function safeFormatNodeJson(val) {
  if (!val) return '{}';
  try {
    const seen = new WeakSet();
    return JSON.stringify(val, (key, value) => {
      if (typeof value === 'object' && value !== null) {
        if (typeof Node !== 'undefined' && value instanceof Node) return '[DOM Node]';
        if (typeof Element !== 'undefined' && value instanceof Element) return '[DOM Element]';
        if ('__reactFiber' in value || 'stateNode' in value) return '[React Fiber]';
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    }, 2);
  } catch (err) {
    return `// Note: Failed to preview raw node: ${err.message}`;
  }
}

export default function NodeInspectorDrawer({
  flowId = null,
  node,
  nodes = EMPTY_ARRAY,
  transitions = EMPTY_ARRAY,
  variables = EMPTY_OBJECT,
  onUpdateNode,
  onClose
}) {
  // Call hooks unconditionally at top level (preserves React Rules of Hooks)
  const [activeTab, setActiveTab] = useState('config'); // 'config' | 'variables' | 'json'
  const [variablePickerField, setVariablePickerField] = useState(null); // field key targeted for variable insertion
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [compilingMetaFlow, setCompilingMetaFlow] = useState(false);
  const [compiledFlowJson, setCompiledFlowJson] = useState(null);
  const [compileFlowError, setCompileFlowError] = useState('');
  const [testInputJson, setTestInputJson] = useState('');
  const [testingNode, setTestingNode] = useState(false);
  const [nodeTestResult, setNodeTestResult] = useState(null);

  // Collect structured DAG envelope variables ($trigger, $node.<UpstreamKey>, $vars, $tenant)
  const availableVariables = useMemo(() => {
    const list = [
      { key: '$trigger.body', label: 'Webhook / Event JSON Body', source: '$trigger' },
      { key: '$trigger.phone', label: 'Inbound Customer Phone', source: '$trigger' },
      { key: '$trigger.text', label: 'Inbound WhatsApp Message Text', source: '$trigger' },
      { key: '$trigger.query', label: 'Webhook Query Params', source: '$trigger' },
      { key: '$tenant.name', label: 'Tenant Workspace Name', source: '$tenant' },
      { key: '$tenant.timezone', label: 'Tenant Timezone', source: '$tenant' },
      { key: '$tenant.currency', label: 'Tenant Currency', source: '$tenant' },
      { key: 'contact.name', label: 'Guest / Customer Name', source: 'System' },
      { key: 'contact.phone', label: 'Guest WhatsApp Number', source: 'System' }
    ];

    Object.entries(variables || {}).forEach(([k, v]) => {
      const exprKey = `$vars.${k}`;
      if (!list.some(item => item.key === exprKey)) {
        list.push({ key: exprKey, label: v?.label || k, source: '$vars' });
      }
    });

    (nodes || []).forEach(n => {
      if (!n || (node && n.id === node.id)) return;
      const c = n.config || {};
      const alias = (c.nodeKey || n.title || n.type || n.id)
        .toString()
        .trim()
        .replace(/[^a-zA-Z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || n.id;

      // Add pinned or last test output fields automatically under $node.<Alias>
      if (c.pinnedOutput && typeof c.pinnedOutput === 'object' && !Array.isArray(c.pinnedOutput)) {
        Object.keys(c.pinnedOutput).slice(0, 10).forEach((k) => {
          const exprKey = `$node.${alias}.${k}`;
          if (!list.some(item => item.key === exprKey)) {
            list.push({ key: exprKey, label: `Pinned from "${n.title || n.id}"`, source: `$node.${alias}` });
          }
        });
      }

      if (n.type === 'UNIFIED_QUOTE') {
        ['totalAmount', 'subtotal', 'taxTotal', 'currency'].forEach((qk) => {
          const exprKey = `$node.${alias}.${qk}`;
          if (!list.some(item => item.key === exprKey)) {
            list.push({ key: exprKey, label: `Quote ${qk} from "${n.title || n.id}"`, source: `$node.${alias}` });
          }
        });
      }
      if (n.type === 'HTTP_REQUEST') {
        ['status', 'body'].forEach((hk) => {
          const exprKey = `$node.${alias}.${hk}`;
          if (!list.some(item => item.key === exprKey)) {
            list.push({ key: exprKey, label: `HTTP ${hk} from "${n.title || n.id}"`, source: `$node.${alias}` });
          }
        });
      }
      if (n.type === 'SET_TRANSFORM' && Array.isArray(c.assignments)) {
        c.assignments.forEach((a) => {
          if (a?.key) {
            const exprKey = `$node.${alias}.${a.key}`;
            if (!list.some(item => item.key === exprKey)) {
              list.push({ key: exprKey, label: `Transform key from "${n.title || n.id}"`, source: `$node.${alias}` });
            }
          }
        });
      }
      if ((n.type === 'COLLECT_INPUT' || n.type === 'INPUT_COLLECTION' || n.type === 'QUESTION' || n.type === 'SCHEMA_INPUT') && (c.saveAs || c.variable)) {
        const varName = c.saveAs || c.variable;
        if (!list.some(item => item.key === `$vars.${varName}`)) {
          list.push({ key: `$vars.${varName}`, label: `Collected from "${n.title || n.id}"`, source: '$vars' });
        }
      }
      if (n.type === 'SET_VARIABLE' && c.targetVar) {
        if (!list.some(item => item.key === `$vars.${c.targetVar}`)) {
          list.push({ key: `$vars.${c.targetVar}`, label: `Set by "${n.title || n.id}"`, source: '$vars' });
        }
      }
    });

    return list;
  }, [nodes, variables, node]);

  // Validation diagnostics for this specific node (using real graph edges)
  const nodeIssues = useMemo(() => {
    if (!node) return [];
    const report = validateFlowGraph(nodes, transitions);
    return report.allIssues.filter(i => i.nodeId === node.id);
  }, [node, nodes, transitions]);

  if (!node) return null;
  const configFields = getNodeDefinition(node.type)?.configFields || [];

  const handleTitleChange = (val) => {
    onUpdateNode({ ...node, title: val });
  };

  const handleConfigPatch = (patch) => {
    if (!patch || typeof patch !== 'object') return;
    onUpdateNode((prevNode) => {
      const base = prevNode && prevNode.id === node.id ? prevNode : node;
      return {
        ...base,
        config: {
          ...(base.config || {}),
          ...patch
        }
      };
    });
  };

  const handleConfigChange = (key, val) => {
    handleConfigPatch({ [key]: val });
  };

  // Helper to insert a variable chip into a specific string config field
  const handleInsertVariable = (fieldKey, varKey) => {
    const currentVal = node.config?.[fieldKey] || '';
    const token = `{{${varKey}}}`;
    const newVal = currentVal ? `${currentVal} ${token}` : token;
    if (fieldKey === 'text') {
      handleConfigPatch({ text: newVal, prompt: newVal });
    } else {
      handleConfigChange(fieldKey, newVal);
    }
    setVariablePickerField(null);
  };

  const handleUploadMedia = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const token = localStorage.getItem('token');
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: {
          Authorization: token ? `Bearer ${token}` : ''
        },
        body: formData
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Upload failed');
      }
      const mediaPatch = { mediaUrl: data.url || data.relativeUrl };
      if (file.type.startsWith('image/')) {
        mediaPatch.mediaType = 'IMAGE';
      } else if (file.type === 'application/pdf') {
        mediaPatch.mediaType = 'DOCUMENT';
      } else if (file.type.startsWith('video/')) {
        mediaPatch.mediaType = 'VIDEO';
      }
      handleConfigPatch(mediaPatch);
    } catch (err) {
      uiToast(`Media upload failed: ${err.message}`, 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  // Button Options helpers
  const options = node.config?.options || [];

  const handleAddOption = () => {
    const newOpt = {
      id: `opt_${Date.now()}`,
      title: 'New Option',
      value: `OPTION_${options.length + 1}`
    };
    handleConfigChange('options', [...options, newOpt]);
  };

  const handleUpdateOption = (index, field, val) => {
    const next = [...options];
    next[index] = { ...next[index], [field]: val };
    handleConfigChange('options', next);
  };

  const handleRemoveOption = (index) => {
    const next = options.filter((_, i) => i !== index);
    handleConfigChange('options', next);
  };

  // Condition Rules helpers
  const conditionRules = node.config?.rules || [];

  const handleAddConditionRule = () => {
    const newRule = {
      variable: 'lead_score',
      operator: 'gte',
      value: '50'
    };
    handleConfigChange('rules', [...conditionRules, newRule]);
  };

  const handleUpdateConditionRule = (index, field, val) => {
    const next = [...conditionRules];
    next[index] = { ...next[index], [field]: val };
    handleConfigChange('rules', next);
  };

  const handleRemoveConditionRule = (index) => {
    const next = conditionRules.filter((_, i) => i !== index);
    handleConfigChange('rules', next);
  };

  const isTrigger = ['START', 'TRIGGER_WHATSAPP', 'TRIGGER_EVENT', 'FORM_SUBMITTED'].includes(node.type);
  const isCtaUrlNode = ['CTA_URL', 'SEND_CTA_URL'].includes(node.type);
  const isMessage = ['SEND_MESSAGE', 'MESSAGE', 'BUTTON_MENU', 'CONFIRMATION'].includes(node.type);
  const isCtaMode = isCtaUrlNode || (isMessage && String(node.config?.messageType || '').toUpperCase() === 'CTA_URL');
  const isIntake = ['COLLECT_INPUT', 'INPUT_COLLECTION', 'QUESTION'].includes(node.type);
  const isCondition = node.type === 'CONDITION';
  const isSetVar = node.type === 'SET_VARIABLE';
  const isSubflow = ['CALL_SUBFLOW', 'SUBFLOW'].includes(node.type);
  const isWaitDelay = node.type === 'WAIT_DELAY';
  const isCrm = node.type === 'CRM_UPSERT';
  const isBooking = ['CATALOG_BOOKING', 'BUSINESS_ACTION', 'QUOTATION', 'BOOKING', 'TRANSACTION'].includes(node.type);
  const isWebhook = ['HTTP_WEBHOOK', 'API_INTEGRATION'].includes(node.type);
  const isTemplate = node.type === 'SEND_TEMPLATE';
  const isMetaFlow = node.type === 'SEND_WHATSAPP_FLOW';
  const isHandoff = ['HUMAN_HANDOFF', 'HANDOFF'].includes(node.type);
  const isEnd = node.type === 'END';

  return (
    <div
      style={{
        width: '420px',
        background: '#FFFFFF',
        borderLeft: '1px solid #E5E5E8',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        boxShadow: '-4px 0 16px rgba(0,0,0,0.06)',
        zIndex: 20
      }}
    >
      {/* Drawer Header */}
      <div
        style={{
          padding: '14px 18px',
          borderBottom: '1px solid #E5E5E8',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FAFAFB'
        }}
      >
        <div style={{ flex: 1, minWidth: 0, marginRight: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                padding: '2px 8px',
                borderRadius: '6px',
                background: '#EAEAEF',
                color: '#343438'
              }}
            >
              {node.type}
            </span>
            <span style={{ fontSize: '0.74rem', color: '#8E8E93', fontFamily: 'monospace' }}>
              #{node.id}
            </span>
          </div>
          <input
            type="text"
            value={node.title || ''}
            onChange={(e) => handleTitleChange(e.target.value)}
            style={{
              fontSize: '0.96rem',
              fontWeight: 700,
              color: '#1C1C1E',
              border: 'none',
              background: 'transparent',
              outline: 'none',
              marginTop: '4px',
              width: '100%',
              borderBottom: '1px dashed #CBD5E1',
              paddingBottom: '2px'
            }}
            placeholder="Step Title..."
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close Inspector"
          style={{
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            padding: '6px',
            color: '#8E8E93',
            display: 'flex',
            alignItems: 'center'
          }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Node Validation Diagnostics Banner */}
      {nodeIssues.length > 0 && (
        <div
          style={{
            background: nodeIssues.some(i => i.severity === 'error') ? '#FEF2F2' : '#FFFBEB',
            borderBottom: `1px solid ${nodeIssues.some(i => i.severity === 'error') ? '#FCA5A5' : '#FDE68A'}`,
            padding: '10px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px'
          }}
        >
          {nodeIssues.map((issue, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontSize: '0.73rem' }}>
              {issue.severity === 'error' ? (
                <AlertCircle size={13} color="#EF4444" style={{ marginTop: '2px', flexShrink: 0 }} />
              ) : (
                <AlertTriangle size={13} color="#F59E0B" style={{ marginTop: '2px', flexShrink: 0 }} />
              )}
              <span style={{ color: issue.severity === 'error' ? '#991B1B' : '#92400E' }}>
                {issue.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid #E5E5E8',
          padding: '0 16px',
          background: '#FFFFFF'
        }}
      >
        {['config', 'variables', 'json'].map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            style={{
              padding: '10px 14px',
              fontSize: '0.80rem',
              fontWeight: activeTab === tab ? 600 : 500,
              color: activeTab === tab ? '#2F5219' : '#67676B',
              border: 'none',
              background: 'transparent',
              borderBottom: activeTab === tab ? '2px solid #2F5219' : '2px solid transparent',
              cursor: 'pointer',
              textTransform: 'capitalize'
            }}
          >
            {tab === 'config' ? 'Step Setup' : tab === 'variables' ? 'Variables' : 'Raw JSON'}
          </button>
        ))}
      </div>

      {/* Tab 1: Config */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px' }}>
        {activeTab === 'config' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* Tenant Webhook Endpoint Copy Box for Universal TRIGGER_WEBHOOK */}
            {node.type === 'TRIGGER_WEBHOOK' && (
              <div style={{ padding: '10px 12px', background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '8px' }}>
                <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#065F46', marginBottom: '4px' }}>
                  Tenant Webhook Endpoint URL
                </div>
                <code style={{ display: 'block', fontSize: '0.71rem', color: '#047857', wordBreak: 'break-all', background: '#FFFFFF', padding: '6px 8px', borderRadius: '5px', border: '1px solid #A7F3D0' }}>
                  {`${window.location.origin}/api/v1/hooks/<your-tenant-slug>/${node.config?.hookKey || 'incoming-webhook'}`}
                </code>
                <div style={{ fontSize: '0.68rem', color: '#047857', marginTop: '4px' }}>
                  Accepts any JSON body (`POST`). Supports HMAC-SHA256 (`X-Hub-Signature-256`) or Bearer verification without requiring a phone number.
                </div>
              </div>
            )}

            {/* Schema-driven no-code node config + Clickable Variable Picker */}
            {configFields.length > 0 && (
              <SchemaDrivenConfigFields
                fields={configFields}
                config={node.config || {}}
                onChange={handleConfigChange}
                availableVariables={availableVariables}
              />
            )}

            {/* Execution Reliability & Expression Alias */}
            <div style={{ padding: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '8px' }}>
                <Shield size={13} color="#475569" />
                <span>Execution, Retries &amp; Expression Key</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ fontSize: '0.70rem', fontWeight: 600, color: '#475569' }}>Node Key ($node.&lt;key&gt;)</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontSize: '0.74rem', fontFamily: 'monospace' }}
                    value={node.config?.nodeKey || ''}
                    onChange={(e) => handleConfigChange('nodeKey', e.target.value)}
                    placeholder={(node.title || node.id).replace(/[^a-zA-Z0-9_]+/g, '_')}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.70rem', fontWeight: 600, color: '#475569' }}>Retry Count (0–5)</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    className="form-input"
                    style={{ fontSize: '0.74rem' }}
                    value={node.config?.retryCount ?? 0}
                    onChange={(e) => handleConfigChange('retryCount', Math.max(0, Math.min(5, Number(e.target.value) || 0)))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.70rem', fontWeight: 600, color: '#475569' }}>Backoff Delay (ms)</label>
                  <input
                    type="number"
                    min={0}
                    max={30000}
                    className="form-input"
                    style={{ fontSize: '0.74rem' }}
                    value={node.config?.backoffMs ?? 200}
                    onChange={(e) => handleConfigChange('backoffMs', Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 600, color: '#334155', marginTop: '14px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(node.config?.continueOnFail)}
                    onChange={(e) => handleConfigChange('continueOnFail', e.target.checked)}
                  />
                  <span>Continue on Fail</span>
                </label>
              </div>
            </div>

            {/* Phase 4: Test This Node & Pin Data Sandbox */}
            <div style={{ padding: '12px', background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#0F172A' }}>
                  Test This Node &amp; Pin Data
                </span>
                {node.config?.pinnedOutput && (
                  <button
                    type="button"
                    onClick={() => handleConfigChange('pinnedOutput', null)}
                    style={{
                      padding: '2px 7px',
                      borderRadius: '4px',
                      border: '1px solid #C7D2FE',
                      background: '#EEF2FF',
                      color: '#4338CA',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Unpin Saved Output
                  </button>
                )}
              </div>
              <label style={{ fontSize: '0.70rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>
                Sample / Trigger Input JSON (Upstream Pinned Outputs Auto-Injected)
              </label>
              <textarea
                className="form-input"
                rows={3}
                style={{ fontFamily: 'monospace', fontSize: '0.72rem', marginBottom: '8px' }}
                value={testInputJson}
                onChange={(e) => setTestInputJson(e.target.value)}
                placeholder='{"name": "Shivam", "amount": 4500, "phone": "919876543210"}'
              />
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={testingNode}
                  onClick={async () => {
                    setTestingNode(true);
                    setNodeTestResult(null);
                    try {
                      let parsedInput = {};
                      if (testInputJson.trim()) {
                        parsedInput = JSON.parse(testInputJson);
                      }
                      const pinnedOutputs = {};
                      const nodeKeyAliases = {};
                      (nodes || []).forEach((n) => {
                        if (!n?.id) return;
                        const c = n.config || {};
                        const alias = (c.nodeKey || n.title || n.type || n.id).toString().trim().replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || n.id;
                        nodeKeyAliases[n.id] = alias;
                        if (n.id !== node.id && c.pinnedOutput !== undefined && c.pinnedOutput !== null) {
                          pinnedOutputs[n.id] = c.pinnedOutput;
                          pinnedOutputs[alias] = c.pinnedOutput;
                        }
                      });
                      const res = await automationApi.testWorkflowNode(flowId, {
                        node,
                        inputData: parsedInput,
                        pinnedOutputs,
                        trigger: { body: parsedInput, payload: parsedInput, phone: parsedInput.phone || '' }
                      });
                      setNodeTestResult(res);
                    } catch (err) {
                      setNodeTestResult({ success: false, outputPort: 'error', error: err.message, data: { error: err.message } });
                    } finally {
                      setTestingNode(false);
                    }
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    background: '#2F5219',
                    color: '#FFFFFF',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    cursor: testingNode ? 'wait' : 'pointer'
                  }}
                >
                  <Play size={12} />
                  <span>{testingNode ? 'Running...' : 'Test This Node'}</span>
                </button>

                {nodeTestResult && nodeTestResult.success && (
                  <button
                    type="button"
                    onClick={() => handleConfigChange('pinnedOutput', nodeTestResult.data)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #C7D2FE',
                      background: '#EEF2FF',
                      color: '#4338CA',
                      fontSize: '0.73rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <Pin size={12} />
                    <span>Pin Output Data</span>
                  </button>
                )}
              </div>

              {nodeTestResult && (
                <div style={{ marginTop: '10px', background: '#0F172A', color: '#E2E8F0', padding: '8px 10px', borderRadius: '6px', fontSize: '0.71rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontWeight: 700, color: nodeTestResult.success ? '#4ADE80' : '#F87171' }}>
                      {nodeTestResult.success ? 'SUCCESS' : 'ERROR'} · port: {nodeTestResult.outputPort}
                    </span>
                    <span style={{ color: '#94A3B8', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Clock size={10} /> {nodeTestResult.durationMs ?? 0}ms
                    </span>
                  </div>
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '170px', overflowY: 'auto', color: nodeTestResult.success ? '#34D399' : '#FCA5A5' }}>
                    {JSON.stringify(nodeTestResult.data ?? { error: nodeTestResult.error }, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {/* 1. TRIGGER NODES */}
            {isTrigger && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Trigger Kind (Switchable)</label>
                  <select
                    className="form-input"
                    value={node.type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      onUpdateNode(node.id, {
                        ...node,
                        type: nextType,
                        title: nextType === 'FORM_SUBMITTED' ? 'Form Submitted Trigger' : nextType === 'TRIGGER_EVENT' ? 'Lifecycle Event Trigger' : 'WhatsApp Keyword Trigger',
                        config: nextType === 'FORM_SUBMITTED'
                          ? { formId: '*' }
                          : nextType === 'TRIGGER_EVENT'
                            ? { eventType: 'WEBHOOK', triggerKey: `hook_${node.id}` }
                            : { triggerType: 'KEYWORD_MATCH', keywords: ['hi', 'hello'] }
                      });
                    }}
                  >
                    <option value="TRIGGER_WHATSAPP">WhatsApp Trigger</option>
                    <option value="FORM_SUBMITTED">Form Submitted Trigger</option>
                    <option value="TRIGGER_EVENT">Lifecycle Event / Webhook Trigger</option>
                  </select>
                </div>

                {node.type === 'FORM_SUBMITTED' ? (
                  <div style={{ fontSize: '0.78rem', color: '#475569', background: '#F0FDFA', padding: '10px', borderRadius: '8px', border: '1px solid #99F6E4' }}>
                    Configure target Form ID, Slug, or <code>*</code> in the Form ID field above to trigger this workflow on hosted or embedded form submission.
                  </div>
                ) : node.type === 'TRIGGER_EVENT' ? (
                  <>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Event Trigger Type</label>
                      <select
                        className="form-input"
                        value={node.config?.eventType || 'WEBHOOK'}
                        onChange={(e) => handleConfigChange('eventType', e.target.value)}
                      >
                        <option value="WEBHOOK">Inbound Webhook (External API / Lead Form)</option>
                        <option value="CRM_STATUS_CHANGE">CRM Stage Changed</option>
                        <option value="PAYMENT_SUCCESS">Payment Completed</option>
                        <option value="META_FLOW_SUBMITTED">Meta Flow Submitted</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Unique Trigger Key</label>
                      <input
                        type="text"
                        className="form-input"
                        value={node.config?.triggerKey || `hook_${node.id}`}
                        onChange={(e) => handleConfigChange('triggerKey', e.target.value)}
                        placeholder="e.g. hook_lead_gen_drip"
                      />
                    </div>

                    {/* Copyable Webhook URL and Secret Token */}
                    <div style={{
                      background: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 700, color: '#1E293B' }}>
                        <Link2 size={14} color="#2F5219" />
                        <span>Public Webhook Endpoint URL</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input
                          type="text"
                          readOnly
                          className="form-input"
                          value={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/workflows/hooks/${node.config?.triggerKey || `hook_${node.id}`}`}
                          style={{ fontSize: '0.74rem', background: '#FFFFFF', fontFamily: 'monospace' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/api/v1/workflows/hooks/${node.config?.triggerKey || `hook_${node.id}`}`;
                            navigator.clipboard?.writeText(url);
                            setCopiedUrl(true);
                            setTimeout(() => setCopiedUrl(false), 2000);
                          }}
                          style={{
                            padding: '6px 10px',
                            background: copiedUrl ? '#DCFCE7' : '#FFFFFF',
                            border: '1px solid #CBD5E1',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: copiedUrl ? '#166534' : '#475569'
                          }}
                        >
                          {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 700, color: '#1E293B', marginTop: '4px' }}>
                        <Key size={14} color="#D97706" />
                        <span>Webhook Secret Token (Optional Authorization)</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input
                          type="text"
                          className="form-input"
                          value={node.config?.secretToken || node.data?.secretToken || 'sec_survya_token'}
                          onChange={(e) => handleConfigChange('secretToken', e.target.value)}
                          placeholder="Pass in header: x-webhook-secret"
                          style={{ fontSize: '0.74rem', background: '#FFFFFF', fontFamily: 'monospace' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const sec = node.config?.secretToken || node.data?.secretToken || 'sec_survya_token';
                            navigator.clipboard?.writeText(sec);
                            setCopiedSecret(true);
                            setTimeout(() => setCopiedSecret(false), 2000);
                          }}
                          style={{
                            padding: '6px 10px',
                            background: copiedSecret ? '#DCFCE7' : '#FFFFFF',
                            border: '1px solid #CBD5E1',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: copiedSecret ? '#166534' : '#475569'
                          }}
                        >
                          {copiedSecret ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>

                      <div style={{ fontSize: '0.70rem', color: '#64748B', lineHeight: '1.4' }}>
                        💡 Send a <code>POST</code> request with JSON body containing <code>{`{ "phone": "91...", ... }`}</code> to launch this journey.
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Trigger Mode</label>
                      <select
                        className="form-input"
                        value={node.config?.triggerType || 'KEYWORD_MATCH'}
                        onChange={(e) => handleConfigChange('triggerType', e.target.value)}
                      >
                        <option value="KEYWORD_MATCH">Keyword Match (Contains any specified keyword)</option>
                        <option value="EXACT_MATCH">Exact Match (Customer message matches exactly)</option>
                        <option value="FIRST_MESSAGE">First Inbound Contact (New Guest / Contact)</option>
                        <option value="INBOUND_ANY">Inbound Any Message (Default Flow Entry)</option>
                        <option value="REGEX">Regular Expression Pattern</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>
                        Trigger Keywords (Comma-separated)
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={(() => {
                          const kw = node.config?.keywords || node.config?.triggerKeywords;
                          return Array.isArray(kw) ? kw.join(', ') : (kw || '');
                        })()}
                        onChange={(e) => {
                          const list = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                          handleConfigPatch({ keywords: list, triggerKeywords: list });
                        }}
                        placeholder="hi, hello, book, rates, room, enquiry"
                      />
                      <div style={{ fontSize: '0.73rem', color: '#8E8E93', marginTop: '4px' }}>
                        Inbound WhatsApp messages matching these keywords will trigger this customer journey.
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {/* 2. MESSAGING NODES (SEND_MESSAGE, MESSAGE, BUTTON_MENU, CONFIRMATION, CTA_URL) */}
            {(isMessage || isCtaUrlNode) && (
              <>
                {node.type === 'SEND_MESSAGE' && (
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>WhatsApp Message Mode</label>
                    <select
                      className="form-input"
                      value={isCtaMode ? 'CTA_URL' : (node.config?.messageType || ((options.length > 3) ? 'LIST' : (options.length > 0 ? 'BUTTONS' : 'TEXT')))}
                      onChange={(e) => {
                        const mode = e.target.value;
                        if (mode === 'CTA_URL') {
                          handleConfigPatch({
                            messageType: 'CTA_URL',
                            bodyText: node.config?.bodyText || node.config?.text || '',
                            buttonLabel: node.config?.buttonLabel || 'Open Link',
                            url: node.config?.url || 'https://'
                          });
                        } else {
                          handleConfigChange('messageType', mode);
                        }
                      }}
                    >
                      <option value="BUTTONS">Standard / Interactive Buttons (up to 3)</option>
                      <option value="LIST">Interactive List Menu (up to 10)</option>
                      <option value="TEXT">Plain Text / Media</option>
                      <option value="CTA_URL">Native CTA URL Button (Opens in WhatsApp WebView)</option>
                    </select>
                  </div>
                )}

                {isCtaMode && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', background: '#F0FDFA', border: '1px solid #99F6E4', borderRadius: '8px' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0F766E' }}>
                      Native Meta Interactive CTA URL Card (`cta_url`)
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem' }}>Header Image URL (Optional)</label>
                      <input
                        type="text"
                        className="form-input"
                        value={node.config?.headerImageUrl || node.config?.headerMediaUrl || node.config?.mediaUrl || ''}
                        onChange={(e) => handleConfigPatch({ headerImageUrl: e.target.value.trim(), mediaUrl: e.target.value.trim() })}
                        placeholder="https://cdn.example/gallery-cover.jpg"
                      />
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', margin: 0 }}>Body Message *</label>
                        <span style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: (node.config?.bodyText || node.config?.text || '').length > 1024 ? '#EF4444' : '#64748B' }}>
                          {(node.config?.bodyText || node.config?.text || '').length}/1024
                        </span>
                      </div>
                      <textarea
                        className="form-input"
                        rows={3}
                        maxLength={1024}
                        value={node.config?.bodyText ?? node.config?.text ?? ''}
                        onChange={(e) => handleConfigPatch({ bodyText: e.target.value, text: e.target.value })}
                        placeholder="Tap below to open rooms & gallery directly inside WhatsApp:"
                      />
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', margin: 0 }}>Footer Text (Optional)</label>
                        <span style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: (node.config?.footerText || '').length > 60 ? '#EF4444' : '#64748B' }}>
                          {(node.config?.footerText || '').length}/60
                        </span>
                      </div>
                      <input
                        type="text"
                        className="form-input"
                        maxLength={60}
                        value={node.config?.footerText || ''}
                        onChange={(e) => handleConfigChange('footerText', e.target.value)}
                        placeholder="KonkanTrip Beach Resort"
                      />
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', margin: 0 }}>Button Label (`display_text`) *</label>
                        <span style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: (node.config?.buttonLabel || '').length > 20 ? '#EF4444' : '#64748B' }}>
                          {(node.config?.buttonLabel || '').length}/20
                        </span>
                      </div>
                      <input
                        type="text"
                        className="form-input"
                        maxLength={20}
                        value={node.config?.buttonLabel || ''}
                        onChange={(e) => handleConfigChange('buttonLabel', e.target.value)}
                        placeholder="View Rooms"
                      />
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem' }}>Destination URL (`https://` required) *</label>
                      <input
                        type="url"
                        className="form-input"
                        value={node.config?.url || ''}
                        onChange={(e) => handleConfigChange('url', e.target.value.trim())}
                        placeholder="https://konkantripbeachresort.com/visitors-gallery/"
                      />
                      {node.config?.url && !/^https:\/\//i.test(String(node.config.url).trim()) && (
                        <div style={{ fontSize: '0.70rem', color: '#DC2626', marginTop: '4px' }}>
                          URL must begin with https:// to open in WhatsApp WebView.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {!isCtaMode && isMessage && (
                <>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Message Content</label>
                    <button
                      type="button"
                      onClick={() => setVariablePickerField(variablePickerField === 'text' ? null : 'text')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        border: '1px solid #E2E8F0',
                        background: '#F8FAFC',
                        borderRadius: '4px',
                        padding: '2px 6px',
                        fontSize: '0.70rem',
                        color: '#2F5219',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <Tag size={11} />
                      <span>Insert Variable</span>
                    </button>
                  </div>

                  {/* Variable Picker Popover */}
                  {variablePickerField === 'text' && (
                    <div
                      style={{
                        margin: '6px 0',
                        padding: '8px 10px',
                        background: '#F8FAFC',
                        borderRadius: '6px',
                        border: '1px solid #CBD5E1',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '6px',
                        maxHeight: '120px',
                        overflowY: 'auto'
                      }}
                    >
                      {availableVariables.map((v) => (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() => handleInsertVariable('text', v.key)}
                          style={{
                            fontSize: '0.72rem',
                            padding: '3px 7px',
                            borderRadius: '4px',
                            background: '#FFFFFF',
                            border: '1px solid #E2E8F0',
                            color: '#166534',
                            cursor: 'pointer',
                            fontWeight: 600
                          }}
                        >
                          {`{{${v.key}}}`}
                        </button>
                      ))}
                    </div>
                  )}

                  <textarea
                    className="form-input"
                    rows={4}
                    value={node.config?.text ?? node.config?.prompt ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      handleConfigPatch({ text: val, prompt: val });
                    }}
                    placeholder="Hello {{contact.name}}! Welcome to our resort..."
                  />
                  <div style={{ fontSize: '0.73rem', color: '#8E8E93', marginTop: '4px' }}>
                    Supports *bold*, _italics_, ~strike~ and dynamic {`{{variables}}`}.
                  </div>
                </div>

                {/* Photo / Media Attachment */}
                <div style={{
                  padding: '12px',
                  background: '#F8FAFC',
                  borderRadius: '6px',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Image size={13} color="#2F5219" />
                      <span>Photo / Media Attachment (Optional)</span>
                    </label>
                    {node.config?.mediaUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          handleConfigPatch({ mediaUrl: '', caption: '' });
                        }}
                        style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '2px' }}
                      >
                        <Trash2 size={11} /> Remove
                      </button>
                    )}
                  </div>

                  {node.config?.mediaUrl && (
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <div style={{ width: '64px', height: '48px', borderRadius: '4px', overflow: 'hidden', border: '1px solid #CBD5E1', flexShrink: 0, background: '#FFFFFF' }}>
                        <img
                          src={node.config.mediaUrl}
                          alt="Attachment preview"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => { e.target.style.display = 'none'; }}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 0, fontSize: '0.73rem', color: '#64748B', wordBreak: 'break-all' }}>
                        {node.config.mediaUrl}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      className="form-input"
                      style={{ flex: 1, fontSize: '0.76rem', padding: '5px 8px' }}
                      value={node.config?.mediaUrl || ''}
                      onChange={(e) => handleConfigChange('mediaUrl', e.target.value.trim())}
                      placeholder="Photo URL (https://... or /uploads/...)"
                    />
                    <label style={{
                      padding: '5px 10px',
                      background: uploadingMedia ? '#94A3B8' : '#2F5219',
                      color: '#FFFFFF',
                      borderRadius: '4px',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: uploadingMedia ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      flexShrink: 0
                    }}>
                      <Upload size={12} />
                      <span>{uploadingMedia ? 'Uploading...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4"
                        style={{ display: 'none' }}
                        disabled={uploadingMedia}
                        onChange={handleUploadMedia}
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '6px' }}>
                    <div>
                      <select
                        className="form-input"
                        style={{ fontSize: '0.74rem', padding: '4px 6px' }}
                        value={node.config?.mediaType || 'IMAGE'}
                        onChange={(e) => handleConfigChange('mediaType', e.target.value)}
                      >
                        <option value="IMAGE">📷 Image</option>
                        <option value="DOCUMENT">📄 Document (PDF)</option>
                        <option value="VIDEO">🎥 Video</option>
                      </select>
                    </div>
                    <div>
                      <input
                        type="text"
                        className="form-input"
                        style={{ fontSize: '0.74rem', padding: '4px 6px' }}
                        value={node.config?.caption || ''}
                        onChange={(e) => handleConfigChange('caption', e.target.value)}
                        placeholder="Caption (optional)"
                      />
                    </div>
                  </div>
                </div>

                {/* Interactive Buttons / Options */}
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem', margin: 0 }}>
                      Interactive Options ({options.length}/10)
                    </label>
                    {options.length < 10 && (
                      <button
                        type="button"
                        onClick={handleAddOption}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          border: 'none',
                          background: '#E8F5E9',
                          color: '#2F5219',
                          borderRadius: '4px',
                          padding: '3px 8px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        <Plus size={12} />
                        <span>Add Option</span>
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {options.map((opt, i) => {
                      const currentTitle = opt.title || '';
                      const maxChars = node.config?.messageType === 'LIST' ? 24 : 20;
                      const isOver = currentTitle.length > maxChars;
                      return (
                        <div
                          key={opt.id || i}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 10px',
                            background: '#F8FAFC',
                            borderRadius: '6px',
                            border: isOver ? '1px solid #EF4444' : '1px solid #E2E8F0'
                          }}
                        >
                          <span style={{ fontSize: '0.72rem', color: '#94A3B8', fontWeight: 600 }}>#{i + 1}</span>
                          <input
                            type="text"
                            className="form-input"
                            style={{ flex: 1, padding: '4px 8px', fontSize: '0.76rem' }}
                            value={currentTitle}
                            onChange={(e) => handleUpdateOption(i, 'title', e.target.value)}
                            placeholder={node.config?.messageType === 'LIST' ? "List Row Title" : "Button Label"}
                            maxLength={maxChars}
                          />
                          <span style={{
                            fontSize: '0.68rem',
                            fontFamily: 'monospace',
                            fontWeight: 600,
                            color: isOver ? '#EF4444' : (currentTitle.length >= maxChars - 2 ? '#D97706' : '#64748B'),
                            minWidth: '38px',
                            textAlign: 'right'
                          }}>
                            {currentTitle.length}/{maxChars}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveOption(i)}
                            title="Delete option"
                            style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', padding: '2px' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                    {options.length === 0 && (
                      <div style={{ fontSize: '0.74rem', color: '#94A3B8', fontStyle: 'italic' }}>
                        No buttons added. Message will send as plain text.
                      </div>
                    )}
                  </div>
                </div>
                </>
                )}
              </>
            )}

            {/* 3. SEND TEMPLATE */}
            {isTemplate && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Meta Approved Template Name</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.templateName || ''}
                    onChange={(e) => handleConfigChange('templateName', e.target.value)}
                    placeholder="booking_confirmation_v1"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Language Code</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.templateLanguage || 'en_US'}
                    onChange={(e) => handleConfigChange('templateLanguage', e.target.value)}
                    placeholder="en_US"
                  />
                </div>
              </>
            )}

            {/* 4. META FLOW SCREEN */}
            {isMetaFlow && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Meta Flow ID</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.metaFlowId || ''}
                    onChange={(e) => handleConfigChange('metaFlowId', e.target.value)}
                    placeholder="1064803546265989"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Flow Button CTA Label</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.flowCta || 'Open Booking Form'}
                    onChange={(e) => handleConfigChange('flowCta', e.target.value)}
                    placeholder="Open Form"
                  />
                </div>
                <div className="form-group" style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '10px' }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: '6px' }}>
                    Dynamic Flow Compiler (v4.0 Data API)
                  </label>
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                    <select
                      className="form-input"
                      style={{ flex: 1, fontSize: '0.76rem', padding: '5px 8px' }}
                      value={node.config?.dynamicPricingMode || ''}
                      onChange={(e) => handleConfigChange('dynamicPricingMode', e.target.value)}
                    >
                      <option value="">Auto-detect Pricing Mode</option>
                      <option value="PER_NIGHT">PER_NIGHT (Stays / Dates)</option>
                      <option value="PER_SEAT">PER_SEAT (Classes / Batches)</option>
                      <option value="PER_SLOT">PER_SLOT (Appointments)</option>
                      <option value="PER_UNIT_MOQ">PER_UNIT_MOQ (Wholesale / B2B)</option>
                      <option value="CUSTOM_QUOTE">CUSTOM_QUOTE (Events / Services)</option>
                    </select>
                    <button
                      type="button"
                      disabled={compilingMetaFlow}
                      onClick={async () => {
                        setCompilingMetaFlow(true);
                        setCompileFlowError('');
                        try {
                          const token = localStorage.getItem('token') || '';
                          const res = await fetch('/api/flows/compile-dynamic', {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              ...(token ? { Authorization: `Bearer ${token}` } : {})
                            },
                            credentials: 'include',
                            body: JSON.stringify({
                              pricingMode: node.config?.dynamicPricingMode || undefined,
                              ctaLabel: node.config?.flowCta || undefined,
                              saveDraft: true
                            })
                          });
                          const data = await res.json();
                          if (!res.ok || !data.success) throw new Error(data.message || 'Compile failed');
                          setCompiledFlowJson(data.flowJson);
                          handleConfigChange('compiledFlowSchema', data.flowJson);
                        } catch (err) {
                          setCompileFlowError(err.message);
                        } finally {
                          setCompilingMetaFlow(false);
                        }
                      }}
                      style={{
                        background: '#0F766E',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: compilingMetaFlow ? 'not-allowed' : 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {compilingMetaFlow ? 'Compiling...' : 'Compile Dynamic Meta Flow'}
                    </button>
                  </div>
                  {compileFlowError && (
                    <div style={{ fontSize: '0.72rem', color: '#DC2626', marginBottom: '4px' }}>
                      {compileFlowError}
                    </div>
                  )}
                  {(compiledFlowJson || node.config?.compiledFlowSchema) && (
                    <pre style={{ margin: 0, maxHeight: '120px', overflow: 'auto', fontSize: '0.68rem', background: '#0F172A', color: '#E2E8F0', padding: '8px', borderRadius: '6px' }}>
                      {JSON.stringify(compiledFlowJson || node.config?.compiledFlowSchema, null, 2)}
                    </pre>
                  )}
                </div>
              </>
            )}

            {/* 5. DATA INTAKE (COLLECT_INPUT, INPUT_COLLECTION) */}
            {isIntake && (
              <>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Question Prompt</label>
                    <button
                      type="button"
                      onClick={() => setVariablePickerField(variablePickerField === 'prompt' ? null : 'prompt')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        border: '1px solid #E2E8F0',
                        background: '#F8FAFC',
                        borderRadius: '4px',
                        padding: '2px 6px',
                        fontSize: '0.70rem',
                        color: '#2F5219',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <Tag size={11} />
                      <span>Insert Variable</span>
                    </button>
                  </div>

                  {variablePickerField === 'prompt' && (
                    <div style={{ margin: '6px 0', padding: '8px 10px', background: '#F8FAFC', borderRadius: '6px', border: '1px solid #CBD5E1', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {availableVariables.map((v) => (
                        <button key={v.key} type="button" onClick={() => handleInsertVariable('prompt', v.key)} style={{ fontSize: '0.72rem', padding: '3px 7px', borderRadius: '4px', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#166534', cursor: 'pointer', fontWeight: 600 }}>
                          {`{{${v.key}}}`}
                        </button>
                      ))}
                    </div>
                  )}

                  <textarea
                    className="form-input"
                    rows={3}
                    value={node.config?.prompt || ''}
                    onChange={(e) => handleConfigChange('prompt', e.target.value)}
                    placeholder="Please enter your check-in date (e.g. tomorrow or YYYY-MM-DD):"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Input Validation Type</label>
                  <select
                    className="form-input"
                    value={node.config?.inputType || node.config?.validation?.type || 'TEXT'}
                    onChange={(e) => {
                      handleConfigPatch({
                        inputType: e.target.value,
                        validation: { ...(node.config?.validation || {}), type: e.target.value }
                      });
                    }}
                  >
                    <option value="DATE">📅 Date (Today or future YYYY-MM-DD or "tomorrow")</option>
                    <option value="GUEST_PARSER">👥 Guest Count (e.g. "2 adults", "family of 4")</option>
                    <option value="NUMBER">🔢 Numeric Value (1 to 100)</option>
                    <option value="PHONE">📱 Phone Number</option>
                    <option value="EMAIL">✉️ Email Address</option>
                    <option value="TEXT">📝 Freeform Text</option>
                    <option value="REGEX">🔣 Custom Regex Pattern</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Save Answer As Variable Name</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.saveAs || node.config?.variable || ''}
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      handleConfigPatch({ saveAs: v, variable: v });
                    }}
                    placeholder="check_in_date"
                  />
                  <div style={{ fontSize: '0.73rem', color: '#8E8E93', marginTop: '4px' }}>
                    Available in downstream messages via {`{{${node.config?.saveAs || node.config?.variable || 'variable'}}}`}.
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Validation Retry Error Message</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.retryMessage || node.config?.validation?.errorMessage || ''}
                    onChange={(e) => {
                      handleConfigPatch({
                        retryMessage: e.target.value,
                        validation: { ...(node.config?.validation || {}), errorMessage: e.target.value }
                      });
                    }}
                    placeholder="⚠️ Please enter a valid date in YYYY-MM-DD format (e.g. 2026-12-01):"
                  />
                </div>
              </>
            )}

            {/* 6. CONDITION & BRANCHING */}
            {isCondition && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem', margin: 0 }}>
                    Evaluation Rules ({conditionRules.length})
                  </label>
                  <button
                    type="button"
                    onClick={handleAddConditionRule}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      border: 'none',
                      background: '#E8F5E9',
                      color: '#2F5219',
                      borderRadius: '4px',
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <Plus size={12} />
                    <span>Add Rule</span>
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {conditionRules.map((rule, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '10px',
                        background: '#F8FAFC',
                        borderRadius: '6px',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="text"
                          className="form-input"
                          style={{ flex: 1, padding: '4px 6px', fontSize: '0.75rem' }}
                          value={rule.variable || ''}
                          onChange={(e) => handleUpdateConditionRule(idx, 'variable', e.target.value)}
                          placeholder="Variable (e.g. lead_score)"
                        />
                        <select
                          className="form-input"
                          style={{ width: '100px', padding: '4px 6px', fontSize: '0.75rem' }}
                          value={rule.operator || 'eq'}
                          onChange={(e) => handleUpdateConditionRule(idx, 'operator', e.target.value)}
                        >
                          <option value="eq">== (Equals)</option>
                          <option value="neq">!= (Not Equal)</option>
                          <option value="gt">&gt; (Greater)</option>
                          <option value="gte">&gt;= (Greater/Equal)</option>
                          <option value="lt">&lt; (Less)</option>
                          <option value="contains">Contains</option>
                          <option value="is_empty">Is Empty</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveConditionRule(idx)}
                          style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', padding: '2px' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <input
                        type="text"
                        className="form-input"
                        style={{ padding: '4px 6px', fontSize: '0.75rem' }}
                        value={rule.value || ''}
                        onChange={(e) => handleUpdateConditionRule(idx, 'value', e.target.value)}
                        placeholder="Value to compare (e.g. 50 or BOOKING)"
                      />
                    </div>
                  ))}
                  {conditionRules.length === 0 && (
                    <div style={{ fontSize: '0.74rem', color: '#94A3B8', fontStyle: 'italic' }}>
                      No rules configured. Add a rule to enable True/False branching.
                    </div>
                  )}
                </div>
              </>
            )}

            {/* 7. SET VARIABLE */}
            {isSetVar && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Target Variable</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.targetVar || ''}
                    onChange={(e) => handleConfigChange('targetVar', e.target.value)}
                    placeholder="lead_score"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Operation</label>
                  <select
                    className="form-input"
                    value={node.config?.operation || 'SET'}
                    onChange={(e) => handleConfigChange('operation', e.target.value)}
                  >
                    <option value="SET">Set / Assign Value</option>
                    <option value="INCREMENT">Increment (+)</option>
                    <option value="DECREMENT">Decrement (-)</option>
                    <option value="CLEAR">Clear / Reset</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Value</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.value || ''}
                    onChange={(e) => handleConfigChange('value', e.target.value)}
                    placeholder="10"
                  />
                </div>
              </>
            )}

            {/* 7b. CALL SUBFLOW */}
            {isSubflow && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Target Sub-Flow ID / Name</label>
                  <input
                    type="text"
                    className="form-input"
                    value={node.config?.targetFlowId || ''}
                    onChange={(e) => handleConfigChange('targetFlowId', e.target.value)}
                    placeholder="e.g. 431 or Flow ID"
                  />
                  <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '4px' }}>
                    The published modular conversation flow to execute.
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Return Handle</label>
                  <select
                    className="form-input"
                    value={node.config?.returnHandle || 'completed'}
                    onChange={(e) => handleConfigChange('returnHandle', e.target.value)}
                  >
                    <option value="completed">completed (Normal Return)</option>
                    <option value="default">default</option>
                  </select>
                </div>
              </>
            )}

            {/* 8. WAIT / DELAY */}
            {isWaitDelay && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Wait Duration</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="number"
                      className="form-input"
                      style={{ width: '90px' }}
                      value={node.config?.durationValue || 2}
                      onChange={(e) => handleConfigChange('durationValue', parseInt(e.target.value, 10) || 1)}
                    />
                    <select
                      className="form-input"
                      style={{ flex: 1 }}
                      value={node.config?.durationUnit || 'HOURS'}
                      onChange={(e) => handleConfigChange('durationUnit', e.target.value)}
                    >
                      <option value="MINUTES">Minutes</option>
                      <option value="HOURS">Hours</option>
                      <option value="DAYS">Days</option>
                    </select>
                  </div>
                </div>
                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="cancelOnReply"
                    checked={node.config?.cancelOnUserReply !== false}
                    onChange={(e) => handleConfigChange('cancelOnUserReply', e.target.checked)}
                  />
                  <label htmlFor="cancelOnReply" style={{ fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                    Cancel timer and route to "If Replied Early" if customer sends message
                  </label>
                </div>
              </>
            )}

            {/* 9. CRM UPSERT */}
            {isCrm && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Pipeline</label>
                  <select
                    className="form-input"
                    value={node.config?.pipeline || 'HOSPITALITY_ENQUIRIES'}
                    onChange={(e) => handleConfigChange('pipeline', e.target.value)}
                  >
                    <option value="HOSPITALITY_ENQUIRIES">Hospitality Booking Enquiries</option>
                    <option value="B2B_SALES">B2B SaaS Sales Deals</option>
                    <option value="LEAD_GENERATION">General Lead Inbound</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Stage</label>
                  <select
                    className="form-input"
                    value={node.config?.stage || 'QUALIFIED'}
                    onChange={(e) => handleConfigChange('stage', e.target.value)}
                  >
                    <option value="NEW_LEAD">New Inbound Lead</option>
                    <option value="QUALIFIED">Qualified Prospect</option>
                    <option value="IN_DISCUSSION">In Discussion / Follow-Up</option>
                    <option value="WON">Deal Closed / Won</option>
                  </select>
                </div>
              </>
            )}

            {/* 10. CATALOG & BOOKING */}
            {isBooking && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Business Action</label>
                  <select
                    className="form-input"
                    value={node.config?.action || 'HOSPITALITY_CHECK_AVAILABILITY'}
                    onChange={(e) => handleConfigChange('action', e.target.value)}
                  >
                    {APPROVED_ACTIONS.map(a => (
                      <option key={a.id} value={a.id}>{a.label}</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* 11. HTTP WEBHOOK */}
            {isWebhook && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Method &amp; Endpoint URL</label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <select
                      className="form-input"
                      style={{ width: '90px' }}
                      value={node.config?.method || 'POST'}
                      onChange={(e) => handleConfigChange('method', e.target.value)}
                    >
                      <option value="POST">POST</option>
                      <option value="GET">GET</option>
                      <option value="PUT">PUT</option>
                    </select>
                    <input
                      type="text"
                      className="form-input"
                      style={{ flex: 1 }}
                      value={node.config?.url || ''}
                      onChange={(e) => handleConfigChange('url', e.target.value)}
                      placeholder="https://api.example.com/v1/webhook"
                    />
                  </div>
                </div>
              </>
            )}

            {/* 12. STAFF HANDOFF */}
            {isHandoff && (
              <>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Destination Team</label>
                  <select
                    className="form-input"
                    value={node.config?.team || 'FRONT_DESK'}
                    onChange={(e) => handleConfigChange('team', e.target.value)}
                  >
                    <option value="FRONT_DESK">Front Desk Concierge</option>
                    <option value="RESERVATIONS">Reservations &amp; Sales Desk</option>
                    <option value="SUPPORT">Guest Experience / Duty Manager</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Customer Handoff Notice</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    value={node.config?.handoffMessage || ''}
                    onChange={(e) => handleConfigChange('handoffMessage', e.target.value)}
                    placeholder="🔔 You are now connected with our Front Desk team..."
                  />
                </div>
              </>
            )}

            {/* 13. END JOURNEY */}
            {isEnd && (
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.80rem' }}>Farewell Message (Optional)</label>
                <textarea
                  className="form-input"
                  rows={3}
                  value={node.config?.farewellMessage || ''}
                  onChange={(e) => handleConfigChange('farewellMessage', e.target.value)}
                  placeholder="Thank you for contacting us. Have a wonderful day!"
                />
              </div>
            )}

          </div>
        )}

        {/* Tab 2: Variables */}
        {activeTab === 'variables' && (
          <div>
            <div style={{ fontSize: '0.80rem', fontWeight: 600, marginBottom: '10px', color: '#1C1C1E' }}>
              Available Session Variables ({availableVariables.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {availableVariables.map((v) => (
                <div
                  key={v.key}
                  style={{
                    padding: '8px 10px',
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: '6px',
                    fontSize: '0.76rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontFamily: 'monospace', color: '#166534' }}>
                      {`{{${v.key}}}`}
                    </span>
                    <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: '#E2E8F0', color: '#475569' }}>
                      {v.source}
                    </span>
                  </div>
                  <div style={{ color: '#64748B', fontSize: '0.72rem', marginTop: '2px' }}>
                    {v.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: Raw JSON */}
        {activeTab === 'json' && (
          <div>
            <pre
              style={{
                background: '#1C1C1E',
                color: '#34D399',
                padding: '12px',
                borderRadius: '8px',
                fontSize: '0.74rem',
                overflowX: 'auto',
                maxHeight: '450px'
              }}
            >
              {safeFormatNodeJson(node)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
