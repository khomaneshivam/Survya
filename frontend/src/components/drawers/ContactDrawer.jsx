import React from 'react';
import {
  Box,
  Button,
  Chip,
  Typography,
  Stack,
  Divider,
  Skeleton
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Drawer from '../ui/Drawer';
import { uiToast } from '../ui/FeedbackProvider';
import { Can } from '../auth/Can';
import CustomerTimelineAndCrmPanel from '../crm/CustomerTimelineAndCrmPanel';
import apiClient from '../../utils/apiClient';
import { queryKeys } from '../../state/queryKeys';
import { useAuth } from '../../context/AuthContext';

export default function ContactDrawer({ drawer, onClose, stackIndex = 0 }) {
  const { user, token } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = user?.tenant_id || 1;
  const contactId = drawer?.entityId;
  const phone = drawer?.payload?.phone || '';

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.contactDetail(tenantId, contactId || phone),
    queryFn: async () => {
      const path = contactId
        ? `/api/v1/contacts/${encodeURIComponent(contactId)}/timeline`
        : `/api/v1/contacts/by-phone/${encodeURIComponent(String(phone).replace(/\D/g, '') || phone)}/timeline`;
      return apiClient.get(path);
    },
    enabled: Boolean(contactId || phone),
    staleTime: 30_000
  });

  const contact = data?.contact || drawer?.payload?.contact || null;
  const isOptedOut = Boolean(contact?.opt_out_status && String(contact.opt_out_status).toUpperCase() === 'OPTED_OUT');

  const consentMutation = useMutation({
    mutationFn: (nextStatus) =>
      apiClient.post(`/api/v1/contacts/${contact.id}/consents`, {
        channel: 'WHATSAPP',
        status: nextStatus,
        source: 'ADMIN_DRAWER'
      }),
    onSuccess: (_, nextStatus) => {
      uiToast(`✓ Consent set to ${nextStatus}`, 'success');
      queryClient.invalidateQueries({ queryKey: queryKeys.contactDetail(tenantId, contactId || phone) });
      queryClient.invalidateQueries({ queryKey: queryKeys.contacts(tenantId) });
    }
  });

  return (
    <Drawer
      open
      onClose={onClose}
      width="520px"
      stackIndex={stackIndex}
      title={contact?.name || 'Contact Profile'}
      subtitle={contact?.phone_e164 || phone || contact?.email || ''}
      headerActions={
        contact && (
          <Chip
            size="small"
            label={isOptedOut ? 'OPTED OUT' : 'OPTED IN'}
            color={isOptedOut ? 'error' : 'success'}
            variant="outlined"
          />
        )
      }
      footer={
        <>
          {contact?.id && (
            <Can action="update" resource="contact">
              <Button
                size="small"
                color={isOptedOut ? 'success' : 'error'}
                variant="outlined"
                onClick={() => consentMutation.mutate(isOptedOut ? 'OPTED_IN' : 'OPTED_OUT')}
                disabled={consentMutation.isPending}
                sx={{ mr: 'auto' }}
              >
                {isOptedOut ? 'Restore Opt-In' : 'Mark Opted Out'}
              </Button>
            </Can>
          )}
          <Button variant="outlined" color="inherit" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {isLoading && !contact ? (
        <Stack spacing={1.5}>
          <Skeleton variant="rounded" height={60} />
          <Skeleton variant="rounded" height={180} />
        </Stack>
      ) : (
        <Stack spacing={2}>
          {contact && (
            <Box sx={{ p: 1.5, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC' }}>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                {contact.email && <Chip size="small" label={contact.email} variant="outlined" />}
                {contact.utm_source && <Chip size="small" label={`UTM: ${contact.utm_source}`} color="primary" variant="outlined" />}
                {contact.utm_campaign && <Chip size="small" label={`Campaign: ${contact.utm_campaign}`} variant="outlined" />}
              </Box>
              {!contact.email && !contact.utm_source && (
                <Typography variant="caption" color="text.secondary">
                  Direct WhatsApp / Storefront contact
                </Typography>
              )}
            </Box>
          )}

          <Divider />

          <CustomerTimelineAndCrmPanel
            token={token}
            contactId={contact?.id || contactId}
            phone={contact?.phone_e164 || phone}
          />
        </Stack>
      )}
    </Drawer>
  );
}
