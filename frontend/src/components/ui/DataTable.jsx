import React, { useMemo, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TablePagination,
  Paper,
  Box,
  Typography,
  Button
} from '@mui/material';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Standardized Material UI DataTable with sorting, pagination, sticky headers, and loading states.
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
  error = null,
  onRetry = null,
  errorTitle = 'Couldn’t load records',
  emptyTitle = 'No matching records',
  emptyDescription = '',
  emptyMessage = '',
  emptyAction,
  pageSize: initialPageSize = 10,
  pageSizeOptions = [10, 25, 50],
  density = 'compact',
  stickyHeader = true,
  toolbar = null,
  ariaLabel = 'Data table',
  containerStyle = {}
}) {
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(0); // 0-indexed for MUI TablePagination
  const [pageSize, setPageSize] = useState(initialPageSize);
  const normalizedPageSizeOptions = useMemo(() => {
    const base = Array.isArray(pageSizeOptions) && pageSizeOptions.length > 0 ? pageSizeOptions : [10, 25, 50];
    if (initialPageSize > 0 && !base.includes(initialPageSize)) {
      return [initialPageSize, ...base].sort((a, b) => a - b);
    }
    return base;
  }, [initialPageSize, pageSizeOptions]);

  const resolvedData = useMemo(() => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(rows)) return rows;
    return [];
  }, [data, rows]);

  const getRowKey = useMemo(() => {
    if (typeof rowKey === 'function') return rowKey;
    if (typeof rowKey === 'string') return (row, idx) => row[rowKey] ?? idx;
    if (keyField) return (row, idx) => row[keyField] ?? idx;
    return (row, idx) => row.id ?? row.key ?? idx;
  }, [rowKey, keyField]);

  const getColSortKey = (col) => col?.key || (typeof col?.accessor === 'string' ? col.accessor : (col?.header || col?.label));

  const sortedData = useMemo(() => {
    if (!sortKey) return resolvedData;
    const col = columns.find((c) => getColSortKey(c) === sortKey || c.key === sortKey);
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

  const maxPage = Math.max(0, Math.ceil(sortedData.length / Math.max(1, pageSize)) - 1);
  const safePage = Math.min(page, maxPage);
  const paginatedRows = pageSize > 0
    ? sortedData.slice(safePage * pageSize, (safePage + 1) * pageSize)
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
    setPage(0);
  }

  const resolvedEmptyDesc = emptyDescription || emptyMessage;

  if (loading) {
    return (
      <Box className="enterprise-table" data-sticky={stickyHeader ? 'true' : 'false'} style={containerStyle}>
        {toolbar && <div className="enterprise-table-toolbar">{toolbar}</div>}
        <TableContainer
          component={Paper}
          elevation={0}
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label={`Loading ${ariaLabel}`}
          sx={{ border: 'none', borderRadius: '11px 11px 0 0', overflow: 'auto', overscrollBehaviorX: 'contain' }}
        >
          <Table className={`sarvya-table ${density === 'compact' ? 'sarvya-table-compact' : ''}`} size={density === 'compact' ? 'small' : 'medium'}>
            <TableHead>
              <TableRow>
                {columns.map((col, colIdx) => (
                  <TableCell key={col.key || col.header || col.label || `skel_h_${colIdx}`}>
                    {col.label || col.header || ''}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {Array.from({ length: 5 }, (_, rowIdx) => (
                <TableRow key={`skel_${rowIdx}`} className="enterprise-skeleton-row">
                  {columns.map((col, colIdx) => (
                    <TableCell key={`skel_${rowIdx}_${colIdx}`}>
                      <span
                        className="enterprise-skeleton-cell"
                        style={{ '--bar-width': `${46 + ((rowIdx * 11 + colIdx * 17) % 42)}%` }}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
    );
  }

  if (error && !resolvedData.length) {
    return (
      <Box className="enterprise-table enterprise-table-empty" role="alert" style={containerStyle}>
        <div className="enterprise-empty-icon" aria-hidden="true">
          <WarningAmberOutlinedIcon fontSize="small" />
        </div>
        <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>{errorTitle}</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>{error}</Typography>
        {onRetry && (
          <Button variant="outlined" size="small" onClick={onRetry} sx={{ mt: 1 }}>
            Try again
          </Button>
        )}
      </Box>
    );
  }

  if (!resolvedData.length) {
    return (
      <Box className="enterprise-table enterprise-table-empty" style={containerStyle}>
        <div className="enterprise-empty-icon" aria-hidden="true">
          <InboxOutlinedIcon fontSize="small" />
        </div>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{emptyTitle}</Typography>
        {resolvedEmptyDesc && (
          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
            {resolvedEmptyDesc}
          </Typography>
        )}
        {emptyAction && <Box sx={{ mt: 1 }}>{emptyAction}</Box>}
      </Box>
    );
  }

  return (
    <Box className="enterprise-table" data-sticky={stickyHeader ? 'true' : 'false'} sx={{ display: 'flex', flexDirection: 'column' }} style={containerStyle}>
      {toolbar && (
        <div className="enterprise-table-toolbar">
          {toolbar}
        </div>
      )}

      <TableContainer
        component={Paper}
        elevation={0}
        className="table-wrapper"
        tabIndex={0}
        role="region"
        aria-label={ariaLabel}
        sx={{
          border: 'none',
          borderRadius: '11px 11px 0 0',
          overscrollBehaviorX: 'contain',
          maxHeight: stickyHeader ? 'min(640px, 75vh)' : undefined,
          overflowX: 'auto'
        }}
      >
        <Table
          className={`sarvya-table ${density === 'compact' ? 'sarvya-table-compact' : ''}`}
          stickyHeader={stickyHeader}
          size={density === 'compact' ? 'small' : 'medium'}
          aria-label={ariaLabel}
        >
          <TableHead>
            <TableRow>
              {columns.map((col, colIdx) => {
                const colSortKey = getColSortKey(col);
                const isSorted = sortKey === colSortKey;
                const columnLabel = col.label || col.header || '';
                const isNumeric = col.numeric || col.align === 'right' || col.align === 'end';
                const textAlign = col.align === 'end' ? 'right' : (col.align || (isNumeric ? 'right' : 'left'));

                return (
                  <TableCell
                    key={col.key || (typeof col.accessor === 'string' ? col.accessor : null) || col.header || col.label || `col_${colIdx}`}
                    align={textAlign}
                    sortDirection={col.sortable && isSorted ? sortDir : false}
                    style={{ width: col.width }}
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    {col.sortable ? (
                      <TableSortLabel
                        active={isSorted}
                        direction={isSorted ? sortDir : 'asc'}
                        onClick={() => toggleSort(col)}
                      >
                        {columnLabel}
                      </TableSortLabel>
                    ) : (
                      columnLabel
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          </TableHead>

          <TableBody>
            {paginatedRows.map((row, idx) => {
              const key = getRowKey(row, idx);
              const isSelected = selectedKey !== undefined && key === selectedKey;
              return (
                <TableRow
                  key={key}
                  hover
                  selected={isSelected}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                      e.preventDefault();
                      onRowClick(row);
                    }
                  } : undefined}
                  sx={{
                    cursor: onRowClick ? 'pointer' : 'default',
                    '&:last-child td': { borderBottom: 0 }
                  }}
                >
                  {columns.map((col, colIdx) => {
                    const isNumeric = col.numeric || col.align === 'right' || col.align === 'end';
                    const textAlign = col.align === 'end' ? 'right' : (col.align || (isNumeric ? 'right' : 'left'));
                    const fieldKey = col.accessor || col.key;
                    const isFnAccessor = typeof fieldKey === 'function';
                    const hasField = Boolean(fieldKey && typeof fieldKey === 'string' && row && fieldKey in row);
                    const cellValue = isFnAccessor
                      ? fieldKey(row, idx)
                      : (hasField ? row[fieldKey] : undefined);
                    const hasResolvedValue = isFnAccessor || hasField;

                    let rendered;
                    if (typeof col.render === 'function') {
                      rendered = col.render(hasResolvedValue ? cellValue : row, row, idx);
                    } else if (typeof col.cell === 'function') {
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
                      <TableCell
                        key={col.key || (typeof col.accessor === 'string' ? col.accessor : null) || col.header || col.label || `cell_${colIdx}`}
                        align={textAlign}
                        className={`${isNumeric ? 'tabular-nums ' : ''}${col.className || ''}`.trim()}
                        style={{ width: col.width }}
                      >
                        {rendered}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {pageSize > 0 && sortedData.length > pageSize && (
          <TablePagination
            component="div"
            count={sortedData.length}
            page={safePage}
            onPageChange={(_, newPage) => setPage(newPage)}
            rowsPerPage={pageSize}
            onRowsPerPageChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
            rowsPerPageOptions={normalizedPageSizeOptions}
            sx={{ borderTop: '1px solid #E2E8F0', bgcolor: 'background.paper' }}
          />
        )}
      </TableContainer>
    </Box>
  );
}
