import React, { useState } from 'react';
import { Braces, Plus, Trash2 } from 'lucide-react';

const EMPTY_OBJECT = {};
const EMPTY_ARRAY = [];

const CONDITION_OPERATORS = [
  { value: 'eq', label: 'equals (eq)' },
  { value: 'neq', label: 'not equals (neq)' },
  { value: 'contains', label: 'contains' },
  { value: 'gt', label: 'greater than (gt)' },
  { value: 'lt', label: 'less than (lt)' },
  { value: 'regex', label: 'regex match' },
  { value: 'isEmpty', label: 'is empty (isEmpty)' }
];

function VariablePickerPopover({ variables = EMPTY_ARRAY, onInsert, onClose }) {
  return (
    <div
      style={{
        marginTop: '6px',
        padding: '8px',
        background: '#FFFFFF',
        border: '1px solid #CBD5E1',
        borderRadius: '8px',
        boxShadow: '0 8px 20px rgba(15,23,42,0.12)',
        maxHeight: '190px',
        overflowY: 'auto'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase' }}>
          Click Variable to Insert {'{{ ... }}'}
        </span>
        <button
          type="button"
          onClick={onClose}
          style={{ border: 'none', background: 'transparent', fontSize: '0.70rem', color: '#64748B', cursor: 'pointer' }}
        >
          Close
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
        {variables.map((v) => (
          <button
            key={v.key}
            type="button"
            onClick={() => onInsert(v.key)}
            title={`${v.label || v.key} (${v.source || 'Context'})`}
            style={{
              padding: '3px 7px',
              borderRadius: '5px',
              border: '1px solid #BBF7D0',
              background: '#F0FDF4',
              color: '#166534',
              fontSize: '0.68rem',
              fontFamily: 'monospace',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            {v.key}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Declarative form renderer for node configuration descriptors & Phase 1-3 propertiesSchema fields.
 * Supports text, textarea, select, boolean, number, json, keyValue, ruleList, switchBranches,
 * plus inline clickable Variable Picker ({x}).
 */
export default function SchemaDrivenConfigFields({
  fields = EMPTY_ARRAY,
  config = EMPTY_OBJECT,
  onChange,
  availableVariables = EMPTY_ARRAY
}) {
  const [openPickerKey, setOpenPickerKey] = useState(null);

  if (!Array.isArray(fields) || fields.length === 0) return null;

  const appendExpressionToken = (fieldKey, currentVal, varKey) => {
    const token = `{{ ${varKey} }}`;
    const base = currentVal === undefined || currentVal === null ? '' : String(currentVal);
    onChange(fieldKey, base ? `${base} ${token}` : token);
    setOpenPickerKey(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {fields.map((field) => {
        const value = config?.[field.key] ?? '';
        const showPicker = field.expressionEnabled !== false && availableVariables.length > 0 &&
          ['text', 'textarea', 'json'].includes(field.type);

        if (field.type === 'select') {
          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem' }}>
                {field.label}
              </label>
              <select
                className="form-input"
                value={String(value || field.options?.[0]?.value || '')}
                onChange={(e) => onChange(field.key, e.target.value)}
              >
                {(field.options || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        if (field.type === 'boolean') {
          return (
            <label
              key={field.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: '#334155',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(config?.[field.key])}
                onChange={(e) => onChange(field.key, e.target.checked)}
              />
              <span>{field.label}</span>
            </label>
          );
        }

        if (field.type === 'number') {
          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem' }}>
                {field.label}
              </label>
              <input
                type="number"
                className="form-input"
                value={value}
                onChange={(e) => onChange(field.key, e.target.value === '' ? '' : Number(e.target.value))}
                placeholder={field.placeholder || ''}
              />
            </div>
          );
        }

        if (field.type === 'keyValue') {
          const rows = Array.isArray(value)
            ? value
            : (value && typeof value === 'object'
              ? Object.entries(value).map(([k, v]) => ({ key: k, value: String(v ?? '') }))
              : []);

          const updateRows = (nextRows) => onChange(field.key, nextRows);

          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: 0 }}>
                  {field.label}
                </label>
                <button
                  type="button"
                  onClick={() => updateRows([...rows, { key: '', value: '' }])}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    fontSize: '0.70rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Plus size={11} /> Add Pair
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {rows.map((row, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                    <input
                      type="text"
                      className="form-input"
                      style={{ flex: 1, fontSize: '0.74rem' }}
                      placeholder="Key"
                      value={row.key || ''}
                      onChange={(e) => {
                        const next = rows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r));
                        updateRows(next);
                      }}
                    />
                    <input
                      type="text"
                      className="form-input"
                      style={{ flex: 1.4, fontSize: '0.74rem', fontFamily: 'monospace' }}
                      placeholder="Value or {{ $trigger.body.x }}"
                      value={row.value ?? ''}
                      onChange={(e) => {
                        const next = rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r));
                        updateRows(next);
                      }}
                    />
                    {availableVariables.length > 0 && (
                      <button
                        type="button"
                        title="Insert variable"
                        onClick={() => setOpenPickerKey(openPickerKey === `${field.key}_${idx}` ? null : `${field.key}_${idx}`)}
                        style={{
                          padding: '5px',
                          borderRadius: '4px',
                          border: '1px solid #CBD5E1',
                          background: '#F8FAFC',
                          color: '#2F5219',
                          cursor: 'pointer'
                        }}
                      >
                        <Braces size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateRows(rows.filter((_, i) => i !== idx))}
                      style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', padding: '4px' }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
                {rows.map((row, idx) => (
                  openPickerKey === `${field.key}_${idx}` ? (
                    <VariablePickerPopover
                      key={`pk_${idx}`}
                      variables={availableVariables}
                      onInsert={(varKey) => {
                        const cur = row.value ? `${row.value} ` : '';
                        const next = rows.map((r, i) => (i === idx ? { ...r, value: `${cur}{{ ${varKey} }}` } : r));
                        updateRows(next);
                        setOpenPickerKey(null);
                      }}
                      onClose={() => setOpenPickerKey(null)}
                    />
                  ) : null
                ))}
              </div>
            </div>
          );
        }

        if (field.type === 'ruleList') {
          const rules = Array.isArray(value) ? value : [];
          const updateRules = (next) => onChange(field.key, next);

          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: 0 }}>
                  {field.label}
                </label>
                <button
                  type="button"
                  onClick={() => updateRules([...rules, { left: '{{ $trigger.body.status }}', operator: 'eq', right: 'paid' }])}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    fontSize: '0.70rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Plus size={11} /> Add Condition
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {rules.map((rule, idx) => (
                  <div key={idx} style={{ padding: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="form-input"
                        style={{ flex: 1, fontSize: '0.74rem', fontFamily: 'monospace' }}
                        placeholder="Left expression {{ $node... }}"
                        value={rule.left ?? rule.variable ?? ''}
                        onChange={(e) => updateRules(rules.map((r, i) => (i === idx ? { ...r, left: e.target.value } : r)))}
                      />
                      {availableVariables.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOpenPickerKey(openPickerKey === `${field.key}_l_${idx}` ? null : `${field.key}_l_${idx}`)}
                          style={{ padding: '5px', borderRadius: '4px', border: '1px solid #CBD5E1', background: '#FFF', color: '#2F5219', cursor: 'pointer' }}
                        >
                          <Braces size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => updateRules(rules.filter((_, i) => i !== idx))}
                        style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <select
                        className="form-input"
                        style={{ flex: 1, fontSize: '0.74rem' }}
                        value={rule.operator || 'eq'}
                        onChange={(e) => updateRules(rules.map((r, i) => (i === idx ? { ...r, operator: e.target.value } : r)))}
                      >
                        {CONDITION_OPERATORS.map((op) => (
                          <option key={op.value} value={op.value}>{op.label}</option>
                        ))}
                      </select>
                      {rule.operator !== 'isEmpty' && (
                        <input
                          type="text"
                          className="form-input"
                          style={{ flex: 1, fontSize: '0.74rem' }}
                          placeholder="Compare value"
                          value={rule.right ?? rule.value ?? ''}
                          onChange={(e) => updateRules(rules.map((r, i) => (i === idx ? { ...r, right: e.target.value } : r)))}
                        />
                      )}
                    </div>
                    {openPickerKey === `${field.key}_l_${idx}` && (
                      <VariablePickerPopover
                        variables={availableVariables}
                        onInsert={(varKey) => {
                          updateRules(rules.map((r, i) => (i === idx ? { ...r, left: `{{ ${varKey} }}` } : r)));
                          setOpenPickerKey(null);
                        }}
                        onClose={() => setOpenPickerKey(null)}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (field.type === 'switchBranches') {
          const branches = Array.isArray(value) ? value : [];
          const updateBranches = (next) => onChange(field.key, next);

          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: 0 }}>
                  {field.label}
                </label>
                <button
                  type="button"
                  onClick={() => updateBranches([
                    ...branches,
                    { id: `branch_${branches.length}`, label: `Branch ${branches.length}`, operator: 'eq', right: '' }
                  ])}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    fontSize: '0.70rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Plus size={11} /> Add Branch
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {branches.map((br, idx) => (
                  <div key={br.id || idx} style={{ padding: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="form-input"
                        style={{ flex: 1, fontSize: '0.74rem', fontWeight: 600 }}
                        placeholder={`Branch ${idx}`}
                        value={br.label || ''}
                        onChange={(e) => updateBranches(branches.map((b, i) => (i === idx ? { ...b, label: e.target.value } : b)))}
                      />
                      <span style={{ fontSize: '0.68rem', color: '#64748B', fontFamily: 'monospace' }}>
                        {br.port || br.id || `branch_${idx}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateBranches(branches.filter((_, i) => i !== idx))}
                        style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <select
                        className="form-input"
                        style={{ flex: 1, fontSize: '0.74rem' }}
                        value={br.operator || 'eq'}
                        onChange={(e) => updateBranches(branches.map((b, i) => (i === idx ? { ...b, operator: e.target.value } : b)))}
                      >
                        {CONDITION_OPERATORS.map((op) => (
                          <option key={op.value} value={op.value}>{op.label}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="form-input"
                        style={{ flex: 1, fontSize: '0.74rem' }}
                        placeholder="Match value"
                        value={br.right ?? br.value ?? ''}
                        onChange={(e) => updateBranches(branches.map((b, i) => (i === idx ? { ...b, right: e.target.value } : b)))}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (field.type === 'textarea' || field.type === 'json') {
          const textVal = typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : String(value ?? '');
          return (
            <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: 0 }}>
                  {field.label}
                </label>
                {showPicker && (
                  <button
                    type="button"
                    onClick={() => setOpenPickerKey(openPickerKey === field.key ? null : field.key)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      border: '1px solid #BBF7D0',
                      background: '#F0FDF4',
                      color: '#166534',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <Braces size={11} /> Insert Variable
                  </button>
                )}
              </div>
              <textarea
                className="form-input"
                rows={field.type === 'json' ? 4 : (field.rows || 3)}
                maxLength={field.maxLength}
                value={textVal}
                style={field.type === 'json' ? { fontFamily: 'monospace', fontSize: '0.74rem' } : undefined}
                onChange={(e) => onChange(field.key, e.target.value)}
                placeholder={field.placeholder || ''}
              />
              {openPickerKey === field.key && (
                <VariablePickerPopover
                  variables={availableVariables}
                  onInsert={(varKey) => appendExpressionToken(field.key, textVal, varKey)}
                  onClose={() => setOpenPickerKey(null)}
                />
              )}
            </div>
          );
        }

        return (
          <div className="form-group" key={field.key} style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <label className="form-label" style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: 0 }}>
                {field.label}
              </label>
              {showPicker && (
                <button
                  type="button"
                  onClick={() => setOpenPickerKey(openPickerKey === field.key ? null : field.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    border: '1px solid #BBF7D0',
                    background: '#F0FDF4',
                    color: '#166534',
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Braces size={11} /> Var
                </button>
              )}
            </div>
            <input
              type="text"
              className="form-input"
              maxLength={field.maxLength}
              value={String(value ?? '')}
              onChange={(e) => onChange(field.key, e.target.value)}
              placeholder={field.placeholder || ''}
            />
            {openPickerKey === field.key && (
              <VariablePickerPopover
                variables={availableVariables}
                onInsert={(varKey) => appendExpressionToken(field.key, value, varKey)}
                onClose={() => setOpenPickerKey(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
