import React, { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Inbox, ArrowUpRight } from 'lucide-react';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * High-density, accessible, sortable, paginated responsive data table following SARVYA & Stripe/Linear rules.
 */
export default function DataTable({
  columns,
  data,
  rows,
  rowKey,
  keyField,
  onRowClick,
  selectedKey,
  loading = false,
  emptyTitle = 'No matching records',
  emptyDescription = '',
  emptyMessage = '',
  emptyAction,
  error,
  onRetry,
  pagination = true,
  skeletonRows = 5,
  rowActionLabel,
  pageSize: initialPageSize = 10,
  pageSizeOptions = [10, 25, 50],
  density = 'compact', // 'compact' | 'comfortable'
  stickyHeader = true,
  toolbar = null,
  ariaLabel = 'Data table',
  responsive = true,
  containerStyle = {}
}) {
  const scrollId = useId();
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  // Support both `data` and `rows` props seamlessly
  const resolvedData = useMemo(() => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(rows)) return rows;
    return [];
  }, [data, rows]);

  // Support function rowKey, string rowKey, or keyField prop
  const getRowKey = useMemo(() => {
    if (typeof rowKey === 'function') return rowKey;
    if (typeof rowKey === 'string') return (row, idx) => row[rowKey] ?? idx;
    if (keyField) return (row, idx) => row[keyField] ?? idx;
    return (row, idx) => row.id ?? row.key ?? idx;
  }, [rowKey, keyField]);

  const getColSortKey = (col) => col?.key || (typeof col?.accessor === 'string' ? col.accessor : (col?.header || col?.label));

  const sortedData = useMemo(() => {
    if (!sortKey) return resolvedData;
    const col = columns.find((c) => (c.key || (typeof c.accessor === 'string' ? c.accessor : (c.header || c.label))) === sortKey || c.key === sortKey);
    const getValue = col?.sortValue || (typeof col?.accessor === 'function' ? col.accessor : (row) => row?.[col?.accessor || sortKey]);
    const factor = sortDir === 'asc' ? 1 : -1;

    return [...resolvedData].sort((a, b) => {
      const av = getValue(a);
      const bv = getValue(b);
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;

      if (typeof av === 'number' && typeof bv === 'number') {
        return factor * (av - bv);
      }
      return factor * collator.compare(String(av), String(bv));
    });
  }, [resolvedData, columns, sortKey, sortDir]);

  const hasPagination = pagination && pageSize > 0;
  const totalPages = hasPagination ? Math.max(1, Math.ceil(sortedData.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const paginatedRows = hasPagination
    ? sortedData.slice((safePage - 1) * pageSize, safePage * pageSize)
    : sortedData;

  function toggleSort(col) {
    if (!col.sortable) return;
    const key = getColSortKey(col);
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }

  const resolvedEmptyDesc = emptyDescription || emptyMessage;
  const tableDensityClass = density === 'compact' ? 'sarvya-table-compact' : '';
  const hasRows = paginatedRows.length > 0;
  const totalColumns = columns.length + (onRowClick ? 1 : 0);
  const pageStart = hasPagination ? (safePage - 1) * pageSize : 0;
  const selectableSizes = [...new Set([pageSize, ...pageSizeOptions])].filter(n => n > 0).sort((a,b) => a - b);

  return (
    <section className="sarvya-table-container enterprise-table" style={containerStyle} aria-label={ariaLabel}
      aria-busy={loading} data-sticky={stickyHeader} data-loading={loading}>
      {toolbar && <div className="sarvya-table-toolbar enterprise-table-toolbar">{toolbar}</div>}
      <div className="table-wrapper enterprise-table-scroll" tabIndex={0} role="region"
        aria-label={ariaLabel + ' scroll area'} aria-describedby={responsive ? scrollId : undefined}
        style={{ maxHeight: stickyHeader ? 'min(640px, 75dvh)' : undefined }}>
        <table className={`sarvya-table ${tableDensityClass} ${responsive ? 'enterprise-table-responsive' : ''}`}>
          <caption className="workspace-visually-hidden">{ariaLabel}</caption>
          <thead>
            <tr>
              {columns.map((col, colIdx) => {
                const colSortKey = getColSortKey(col);
                const isSorted = sortKey === colSortKey;
                const columnLabel = col.label || col.header || '';
                const isNumeric = col.numeric || col.align === 'right' || col.align === 'end';
                const textAlign = col.align || (isNumeric ? 'right' : 'start');

                return (
                  <th
                    key={col.key || (typeof col.accessor === 'string' ? col.accessor : null) || col.header || col.label || `col_${colIdx}`}
                    scope="col"
                    aria-sort={col.sortable ? (isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined) : undefined}
                    style={{ textAlign, width: col.width }}
                    className={isNumeric ? 'tabular-nums' : ''}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        disabled={loading}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer',
                          color: isSorted ? 'var(--sarvya-blue)' : 'inherit',
                          fontWeight: 'inherit',
                          fontSize: 'inherit',
                          textTransform: 'inherit',
                          letterSpacing: 'inherit',
                          width: textAlign === 'right' ? '100%' : 'auto',
                          justifyContent: textAlign === 'right' ? 'flex-end' : 'flex-start'
                        }}
                      >
                        <span>{columnLabel}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                        ) : (
                          <ArrowUpDown size={12} style={{ opacity: 0.4 }} />
                        )}
                      </button>
                    ) : (
                      columnLabel
                    )}
                  </th>
                );
              })}
              {onRowClick && <th scope="col" className="enterprise-table-action">Details</th>}
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({length: Math.max(1, Math.min(skeletonRows, 8))}, (_, row) => (
              <tr key={row} className="enterprise-skeleton-row" aria-hidden="true">
                {columns.map((col, idx) => (
                  <td key={idx} style={{textAlign: col.align || (col.numeric ? 'end' : 'start')}}>
                    <span className="enterprise-skeleton-cell" style={{'--bar-width': `${44 + ((idx * 17 + row * 11) % 42)}%`}}/>
                  </td>
                ))}
                {onRowClick && <td className="enterprise-table-action"><span className="enterprise-skeleton-cell is-icon"/></td>}
              </tr>
            ))}
            {!loading && !hasRows && <tr><td colSpan={totalColumns}>
              <div className="enterprise-table-empty">
                <span className="enterprise-empty-icon"><Inbox size={20} aria-hidden="true"/></span>
                <strong>{error ? 'Couldn’t load records' : emptyTitle}</strong>
                {(error || resolvedEmptyDesc) && <p>{error || resolvedEmptyDesc}</p>}
                {error ? (onRetry && <button type="button" className="sarvya-btn sarvya-btn-secondary" onClick={onRetry}>Try again</button>) : emptyAction}
              </div>
            </td></tr>}
            {!loading && paginatedRows.map((row, idx) => {
              const key = getRowKey(row, idx);
              const isSelected = selectedKey !== undefined && key === selectedKey;
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? (event) => {
                    if (!event.target.closest('button, a, input, select, textarea, label, [role=button], [role=menuitem]')) onRowClick(row);
                  } : undefined}
                  className={isSelected ? 'is-selected' : ''}
                  style={{ cursor: onRowClick ? 'pointer' : 'default' }}
                >
                  {columns.map((col, colIdx) => {
                    const isNumeric = col.numeric || col.align === 'right' || col.align === 'end';
                    const textAlign = col.align || (isNumeric ? 'right' : 'start');
                    const fieldKey = col.accessor || col.key;
                    const isFnAccessor = typeof fieldKey === 'function';
                    const hasField = Boolean(fieldKey && typeof fieldKey === 'string' && row && fieldKey in row);
                    const cellValue = isFnAccessor
                      ? fieldKey(row, idx)
                      : (hasField ? row[fieldKey] : undefined);
                    const hasResolvedValue = isFnAccessor || hasField;

                    let rendered;
                    if (typeof col.render === 'function') {
                      // Pass computed value when accessor/key resolved from row; otherwise pass row itself.
                      rendered = col.render(hasResolvedValue ? cellValue : row, row, idx);
                    } else if (typeof col.cell === 'function') {
                      // Standard `cell: (row) => ...` signature used across CatalogInventoryPage / tables.
                      rendered = (col.cell.length >= 2 && hasResolvedValue)
                        ? col.cell(cellValue, row, idx)
                        : col.cell(row, idx);
                    } else {
                      rendered = cellValue !== undefined && cellValue !== null ? cellValue : '—';
                    }

                    if (
                      rendered !== null &&
                      rendered !== undefined &&
                      typeof rendered === 'object' &&
                      !Array.isArray(rendered) &&
                      !React.isValidElement(rendered)
                    ) {
                      rendered = rendered.title || rendered.name || rendered.label || JSON.stringify(rendered);
                    }

                    return (
                      <td
                        key={col.key || (typeof col.accessor === 'string' ? col.accessor : null) || col.header || col.label || `cell_${colIdx}`}
                        data-label={col.label || col.header || ''}
                        style={{ textAlign, width: col.width }}
                        className={`${isNumeric ? 'tabular-nums ' : ''}${col.className || ''}`.trim()}
                      >
                        {rendered}
                      </td>
                    );
                  })}
                  {onRowClick && <td className="enterprise-table-action">
                    <button type="button" className="enterprise-row-open"
                      aria-label={rowActionLabel?.(row) || `Open details for ${row.name || row.guest_name || row.title || row.contact_name || `row ${pageStart + idx + 1}`}`}
                      onClick={() => onRowClick(row)}><ArrowUpRight size={16} aria-hidden="true"/></button>
                  </td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="enterprise-table-footer">
        <div className="enterprise-table-summary">
          <span role="status">
            {loading ? 'Loading records…' : hasRows
              ? <><strong>{pageStart + 1}–{pageStart + paginatedRows.length}</strong> of <strong>{sortedData.length}</strong> records</>
              : error ? 'Records unavailable' : '0 records'}
          </span>
          {responsive && <span id={scrollId} className="enterprise-table-scroll-hint">Scroll sideways to see more columns</span>}
        </div>
        {hasPagination && !loading && sortedData.length > 0 && (
          <div className="enterprise-pagination">
            {selectableSizes.length > 1 && sortedData.length > selectableSizes[0] && (
              <label>Rows <select value={pageSize} aria-label="Rows per page" onChange={event => {setPageSize(Number(event.target.value)); setPage(1);}}>
                {selectableSizes.map(size => <option key={size} value={size}>{size}</option>)}
              </select></label>
            )}
            {totalPages > 1 && <>
              <button type="button" className="enterprise-pager" aria-label="Previous page" disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}><ChevronLeft size={16} aria-hidden="true"/></button>
              <span className="tabular-nums">Page {safePage} of {totalPages}</span>
              <button type="button" className="enterprise-pager" aria-label="Next page" disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}><ChevronRight size={16} aria-hidden="true"/></button>
            </>}
          </div>
        )}
      </div>
    </section>
  );
}
