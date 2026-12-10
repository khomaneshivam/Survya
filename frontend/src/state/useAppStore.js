import { create } from 'zustand';

const SIDEBAR_STORAGE_KEY = 'sarvya_sidebar_collapsed';

function readInitialSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readInitialWorkspaceId() {
  try {
    return localStorage.getItem('workspace_id') || null;
  } catch {
    return null;
  }
}

function parseDrawerFromUrl() {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const type = params.get('drawer');
    if (!type) return null;
    const rawId = params.get('id');
    const mode = params.get('mode') || (rawId ? 'view' : 'create');
    return {
      id: `url_${type}_${rawId || 'new'}`,
      type,
      entityId: rawId || null,
      mode,
      payload: {}
    };
  } catch {
    return null;
  }
}

function syncDrawerQueryToUrl(topDrawer, { replace = false } = {}) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (topDrawer && topDrawer.type) {
      url.searchParams.set('drawer', topDrawer.type);
      if (topDrawer.entityId !== undefined && topDrawer.entityId !== null && String(topDrawer.entityId) !== '') {
        url.searchParams.set('id', String(topDrawer.entityId));
      } else {
        url.searchParams.delete('id');
      }
      if (topDrawer.mode && topDrawer.mode !== 'view') {
        url.searchParams.set('mode', topDrawer.mode);
      } else {
        url.searchParams.delete('mode');
      }
    } else {
      url.searchParams.delete('drawer');
      url.searchParams.delete('id');
      url.searchParams.delete('mode');
    }
    const nextUrl = `${url.pathname}${url.search}${window.location.hash || ''}`;
    if (replace) {
      window.history.replaceState(null, '', nextUrl);
    } else {
      window.history.pushState(null, '', nextUrl);
    }
  } catch {
    // Non-blocking URL sync fallback
  }
}

export const useAppStore = create((set, get) => ({
  activeWorkspaceId: readInitialWorkspaceId(),
  enabledModules: {
    hospitality: true,
    ecommerce: false
  },
  sidebarCollapsed: readInitialSidebarCollapsed(),
  commandPaletteOpen: false,
  drawerStack: (() => {
    const initial = parseDrawerFromUrl();
    return initial ? [initial] : [];
  })(),
  filterPresets: {},

  setActiveWorkspaceId: (workspaceId) => {
    set({ activeWorkspaceId: workspaceId ? String(workspaceId) : null });
  },

  setEnabledModules: (modules) => {
    set((state) => ({
      enabledModules: {
        ...state.enabledModules,
        ...(modules || {})
      }
    }));
  },

  setSidebarCollapsed: (collapsed) => {
    const next = Boolean(collapsed);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
    } catch {}
    set({ sidebarCollapsed: next });
  },

  toggleSidebarCollapsed: () => {
    const next = !get().sidebarCollapsed;
    get().setSidebarCollapsed(next);
  },

  openCommandPalette: () => set({ commandPaletteOpen: true }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  toggleCommandPalette: () => set((s) => ({ commandPaletteOpen: !s.commandPaletteOpen })),

  openDrawer: ({ type, entityId = null, mode = 'view', payload = {}, replace = false }) => {
    if (!type) return;
    set((state) => {
      const stack = [...state.drawerStack];
      const top = stack[stack.length - 1];
      const nextEntry = {
        id: `${type}_${entityId ?? 'new'}_${Date.now()}`,
        type,
        entityId,
        mode,
        payload: payload || {}
      };
      if (top && top.type === type && String(top.entityId ?? '') === String(entityId ?? '')) {
        stack[stack.length - 1] = { ...top, mode, payload: { ...top.payload, ...(payload || {}) } };
        syncDrawerQueryToUrl(stack[stack.length - 1], { replace: true });
        return { drawerStack: stack };
      }
      if (replace && stack.length > 0) {
        stack[stack.length - 1] = nextEntry;
        syncDrawerQueryToUrl(nextEntry, { replace: true });
      } else {
        stack.push(nextEntry);
        syncDrawerQueryToUrl(nextEntry, { replace: false });
      }
      return { drawerStack: stack };
    });
  },

  replaceTopDrawer: (patch) => {
    set((state) => {
      if (state.drawerStack.length === 0) return state;
      const stack = [...state.drawerStack];
      const top = stack[stack.length - 1];
      stack[stack.length - 1] = {
        ...top,
        ...patch,
        payload: { ...top.payload, ...(patch?.payload || {}) }
      };
      syncDrawerQueryToUrl(stack[stack.length - 1], { replace: true });
      return { drawerStack: stack };
    });
  },

  closeDrawer: () => {
    set((state) => {
      if (state.drawerStack.length === 0) return state;
      const stack = state.drawerStack.slice(0, -1);
      syncDrawerQueryToUrl(stack[stack.length - 1] || null, { replace: true });
      return { drawerStack: stack };
    });
  },

  closeAllDrawers: () => {
    syncDrawerQueryToUrl(null, { replace: true });
    set({ drawerStack: [] });
  },

  syncDrawerFromUrl: () => {
    const parsed = parseDrawerFromUrl();
    set((state) => {
      if (!parsed) {
        return state.drawerStack.length > 0 ? { drawerStack: [] } : state;
      }
      const top = state.drawerStack[state.drawerStack.length - 1];
      if (top && top.type === parsed.type && String(top.entityId ?? '') === String(parsed.entityId ?? '')) {
        return state;
      }
      return { drawerStack: [parsed] };
    });
  },

  setFilterPreset: (moduleKey, filters) => {
    if (!moduleKey) return;
    set((state) => ({
      filterPresets: {
        ...state.filterPresets,
        [moduleKey]: {
          ...(state.filterPresets[moduleKey] || {}),
          ...(filters || {})
        }
      }
    }));
  },

  clearFilterPreset: (moduleKey) => {
    if (!moduleKey) return;
    set((state) => {
      const next = { ...state.filterPresets };
      delete next[moduleKey];
      return { filterPresets: next };
    });
  }
}));

export default useAppStore;
