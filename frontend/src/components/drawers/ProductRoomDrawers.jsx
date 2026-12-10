import React, { useState } from 'react';
import {
  Box,
  Button,
  TextField,
  Switch,
  FormControlLabel,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Typography,
  Stack,
  Chip
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast } from '../ui/FeedbackProvider';
import { Can } from '../auth/Can';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAuth } from '../../context/AuthContext';

export function ProductDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const item = drawer?.payload?.item || null;
  const isNew = !item?.id || drawer?.mode === 'create';
  const catalogType = drawer?.payload?.catalogType || 'ecom';
  const entityId = drawer?.payload?.entityId;

  const [title, setTitle] = useState(() => item?.title || item?.name || '');
  const [category, setCategory] = useState(() => item?.category_name || item?.category || '');
  const [price, setPrice] = useState(() => String(item?.base_price ?? item?.selling_price ?? '0'));
  const [stock, setStock] = useState(() => String(item?.available_stock ?? item?.opening_stock ?? item?.daily_quota ?? '10'));
  const [active, setActive] = useState(() => item?.status !== 'INACTIVE' && item?.active_status !== 0);

  // Advanced fields collapsed by default
  const [sku, setSku] = useState(() => item?.sku || '');
  const [costPrice, setCostPrice] = useState(() => String(item?.cost_price ?? '0'));
  const [gstRate, setGstRate] = useState(() => String(item?.tax_rate ?? item?.gst_rate ?? '18'));
  const [reorderPoint, setReorderPoint] = useState(() => String(item?.reorder_point ?? '5'));
  const [description, setDescription] = useState(() => item?.description || '');
  const [imageUrl, setImageUrl] = useState(() => item?.primary_image_url || item?.image_url || '');

  const mutation = useMutation({
    mutationFn: (payload) => {
      if (catalogType === 'universal' && entityId) {
        return isNew
          ? apiClient.post(`/api/v1/entities/${entityId}/items`, payload)
          : apiClient.put(`/api/v1/items/${item.id}`, payload);
      }
      return isNew
        ? apiClient.post('/api/v1/ecom/products', payload)
        : apiClient.put(`/api/v1/ecom/products/${item.id}`, payload);
    },
    onSuccess: () => {
      uiToast(isNew ? '✓ Product created' : '✓ Product updated', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.products(tenantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.catalogItems(tenantId, entityId) });
      onClose?.();
    }
  });

  const handleSave = (e) => {
    e?.preventDefault();
    mutation.mutate({
      title: title.trim(),
      category_name: category.trim(),
      selling_price: Number(price) || 0,
      base_price: Number(price) || 0,
      opening_stock: Number(stock) || 0,
      daily_quota: Number(stock) || 0,
      status: active ? 'ACTIVE' : 'INACTIVE',
      active_status: active ? 1 : 0,
      sku: sku.trim() || undefined,
      cost_price: Number(costPrice) || 0,
      tax_rate: Number(gstRate) || 0,
      gst_rate: Number(gstRate) || 0,
      reorder_point: Number(reorderPoint) || 0,
      description: description.trim(),
      primary_image_url: imageUrl.trim() || undefined
    });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="520px"
      stackIndex={stackIndex}
      title={isNew ? 'New Product' : title || 'Edit Product'}
      headerActions={<Chip size="small" label={active ? 'ACTIVE' : 'INACTIVE'} color={active ? 'success' : 'default'} />}
      footer={
        <>
          <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>
          <Can action={isNew ? 'create' : 'update'} resource="product">
            <Button variant="contained" onClick={handleSave} disabled={mutation.isPending || !title.trim()}>
              {mutation.isPending ? 'Saving...' : 'Save Product'}
            </Button>
          </Can>
        </>
      }
    >
      <Stack component="form" onSubmit={handleSave} spacing={2}>
        <TextField label="Product Name" size="small" required value={title} onChange={(e) => setTitle(e.target.value)} fullWidth />
        <TextField label="Category" size="small" value={category} onChange={(e) => setCategory(e.target.value)} fullWidth />
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField label="Selling Price (₹)" type="number" size="small" value={price} onChange={(e) => setPrice(e.target.value)} fullWidth />
          <TextField label="Available Stock" type="number" size="small" value={stock} onChange={(e) => setStock(e.target.value)} fullWidth />
        </Box>
        <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} size="small" />} label="Active in Storefront" />

        <Accordion elevation={0} sx={{ border: '1px solid #E2E8F0', borderRadius: 2, '&:before': { display: 'none' } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>Advanced</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1.5}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <TextField label="SKU" size="small" value={sku} onChange={(e) => setSku(e.target.value)} />
                <TextField label="Cost Price (₹)" type="number" size="small" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} />
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <TextField label="GST Rate (%)" type="number" size="small" value={gstRate} onChange={(e) => setGstRate(e.target.value)} />
                <TextField label="Reorder Point" type="number" size="small" value={reorderPoint} onChange={(e) => setReorderPoint(e.target.value)} />
              </Box>
              <TextField label="Primary Image URL" size="small" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} fullWidth />
              <TextField label="Description" size="small" multiline minRows={2} value={description} onChange={(e) => setDescription(e.target.value)} fullWidth />
            </Stack>
          </AccordionDetails>
        </Accordion>
      </Stack>
    </Drawer>
  );
}

export function RoomDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const room = drawer?.payload?.room || null;
  const propertyId = drawer?.payload?.propertyId;
  const isNew = !room?.id || drawer?.mode === 'create';

  const [name, setName] = useState(() => room?.name || '');
  const [baseRate, setBaseRate] = useState(() => String(room?.base_rate ?? room?.base_price ?? '3500'));
  const [totalUnits, setTotalUnits] = useState(() => String(room?.total_units ?? room?.unit_count ?? '5'));
  const [maxAdults, setMaxAdults] = useState(() => String(room?.max_adults ?? '2'));
  const [active, setActive] = useState(() => room?.status !== 'INACTIVE' && room?.active !== 0);

  // Advanced
  const [roomCode, setRoomCode] = useState(() => room?.room_code || '');
  const [bedType, setBedType] = useState(() => room?.bed_type || '1 King Bed');
  const [extraAdultPrice, setExtraAdultPrice] = useState(() => String(room?.extra_adult_price ?? '1000'));
  const [minFloorPrice, setMinFloorPrice] = useState(() => String(room?.min_floor_price ?? ''));
  const [description, setDescription] = useState(() => room?.description || '');

  const mutation = useMutation({
    mutationFn: (payload) => {
      if (propertyId) {
        return isNew
          ? apiClient.post(`/api/v1/hospitality/properties/${propertyId}/room-categories`, payload)
          : apiClient.put(`/api/v1/hospitality/properties/${propertyId}/room-categories/${room.id}`, payload);
      }
      return isNew
        ? apiClient.post('/api/v1/room-types', payload)
        : apiClient.patch(`/api/v1/room-types/${room.id}`, payload);
    },
    onSuccess: () => {
      uiToast(isNew ? '✓ Room category created' : '✓ Room category updated', 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.hospitalityRooms(tenantId, propertyId) });
      onClose?.();
    }
  });

  const handleSave = (e) => {
    e?.preventDefault();
    mutation.mutate({
      name: name.trim(),
      base_rate: Number(baseRate) || 0,
      total_units: Number(totalUnits) || 1,
      max_adults: Number(maxAdults) || 2,
      active: active ? 1 : 0,
      status: active ? 'ACTIVE' : 'INACTIVE',
      room_code: roomCode.trim() || undefined,
      bed_type: bedType.trim(),
      extra_adult_price: Number(extraAdultPrice) || 0,
      min_floor_price: minFloorPrice ? Number(minFloorPrice) : null,
      description: description.trim()
    });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="520px"
      stackIndex={stackIndex}
      title={isNew ? 'New Room Category' : name || 'Edit Room'}
      headerActions={<Chip size="small" label={active ? 'ACTIVE' : 'INACTIVE'} color={active ? 'success' : 'default'} />}
      footer={
        <>
          <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>
          <Can action={isNew ? 'create' : 'update'} resource="room">
            <Button variant="contained" onClick={handleSave} disabled={mutation.isPending || !name.trim()}>
              {mutation.isPending ? 'Saving...' : 'Save Room'}
            </Button>
          </Can>
        </>
      }
    >
      <Stack component="form" onSubmit={handleSave} spacing={2}>
        <TextField label="Room Name" size="small" required value={name} onChange={(e) => setName(e.target.value)} fullWidth />
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1.5 }}>
          <TextField label="Base Rate (₹)" type="number" size="small" value={baseRate} onChange={(e) => setBaseRate(e.target.value)} />
          <TextField label="Total Units" type="number" size="small" value={totalUnits} onChange={(e) => setTotalUnits(e.target.value)} />
          <TextField label="Max Adults" type="number" size="small" value={maxAdults} onChange={(e) => setMaxAdults(e.target.value)} />
        </Box>
        <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} size="small" />} label="Bookable" />

        <Accordion elevation={0} sx={{ border: '1px solid #E2E8F0', borderRadius: 2, '&:before': { display: 'none' } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>Advanced</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1.5}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <TextField label="Room Code" size="small" value={roomCode} onChange={(e) => setRoomCode(e.target.value)} />
                <TextField label="Bed Type" size="small" value={bedType} onChange={(e) => setBedType(e.target.value)} />
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <TextField label="Extra Adult (₹)" type="number" size="small" value={extraAdultPrice} onChange={(e) => setExtraAdultPrice(e.target.value)} />
                <TextField label="Min Floor Rate (₹)" type="number" size="small" value={minFloorPrice} onChange={(e) => setMinFloorPrice(e.target.value)} />
              </Box>
              <TextField label="Description" size="small" multiline minRows={2} value={description} onChange={(e) => setDescription(e.target.value)} fullWidth />
            </Stack>
          </AccordionDetails>
        </Accordion>
      </Stack>
    </Drawer>
  );
}
