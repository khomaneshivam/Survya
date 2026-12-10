import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query';
import { uiToast } from '../components/ui/FeedbackProvider';
import { registerQueryCacheBridge } from '../utils/apiClient';

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

function handleGlobalQueryError(error, meta) {
  if (meta?.silentError) return;
  const message = error?.message || 'Request failed';
  if (error?.status === 403) {
    uiToast(`Access denied: ${message}`, 'error');
    return;
  }
  uiToast(message, 'error');
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query?.meta?.toastOnError) {
        handleGlobalQueryError(error, query.meta);
      }
    }
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      handleGlobalQueryError(error, mutation?.meta);
    }
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000, // 30s default for operational tables
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error?.status && NON_RETRYABLE_STATUSES.has(Number(error.status))) {
          return false;
        }
        return failureCount < 1;
      }
    },
    mutations: {
      retry: 0
    }
  }
});

registerQueryCacheBridge({
  clear: () => {
    queryClient.clear();
  }
});

export default queryClient;
