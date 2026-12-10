import React, { useState } from 'react';
import {
  Button,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  Box
} from '@mui/material';
import Drawer from '../ui/Drawer';
import { useAppStore } from '../../state/useAppStore';

export default function QuickFilterDrawer({ drawer, onClose, stackIndex = 0 }) {
  const moduleKey = drawer?.payload?.moduleKey || 'default';
  const existing = useAppStore((s) => s.filterPresets[moduleKey] || {});
  const setFilterPreset = useAppStore((s) => s.setFilterPreset);
  const clearFilterPreset = useAppStore((s) => s.clearFilterPreset);

  const statusOptions = drawer?.payload?.statusOptions || ['ALL', 'NEW', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
  const [search, setSearch] = useState(() => existing.search || '');
  const [status, setStatus] = useState(() => existing.status || 'ALL');
  const [dateFrom, setDateFrom] = useState(() => existing.dateFrom || '');
  const [dateTo, setDateTo] = useState(() => existing.dateTo || '');

  const handleApply = (e) => {
    e?.preventDefault();
    setFilterPreset(moduleKey, { search, status, dateFrom, dateTo });
    if (typeof drawer?.payload?.onApply === 'function') {
      drawer.payload.onApply({ search, status, dateFrom, dateTo });
    }
    onClose?.();
  };

  const handleReset = () => {
    setSearch('');
    setStatus('ALL');
    setDateFrom('');
    setDateTo('');
    clearFilterPreset(moduleKey);
    if (typeof drawer?.payload?.onApply === 'function') {
      drawer.payload.onApply({ search: '', status: 'ALL', dateFrom: '', dateTo: '' });
    }
    onClose?.();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="440px"
      stackIndex={stackIndex}
      title="Filters"
      footer={
        <>
          <Button color="inherit" onClick={handleReset} sx={{ mr: 'auto' }}>Reset</Button>
          <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>
          <Button variant="contained" onClick={handleApply}>Apply</Button>
        </>
      }
    >
      <Stack component="form" onSubmit={handleApply} spacing={2}>
        <TextField label="Search" size="small" value={search} onChange={(e) => setSearch(e.target.value)} fullWidth />
        <FormControl size="small" fullWidth>
          <InputLabel>Status</InputLabel>
          <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {statusOptions.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </Select>
        </FormControl>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField label="From" type="date" size="small" slotProps={{ inputLabel: { shrink: true } }} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <TextField label="To" type="date" size="small" slotProps={{ inputLabel: { shrink: true } }} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </Box>
      </Stack>
    </Drawer>
  );
}
