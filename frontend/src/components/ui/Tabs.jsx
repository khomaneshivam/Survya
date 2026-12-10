import React from 'react';
import { Tabs as MuiTabs, Tab, Box, Chip, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';

/**
 * Scrollable Material UI horizontal tabs preserving SARVYA props.
 */
export default function Tabs({ tabs = [], activeTab, onChange, ariaLabel = 'Section navigation' }) {
  const safeValue = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? false);

  return (
    <Box sx={{ width: '100%', borderBottom: '1px solid #E2E8F0' }}>
      <MuiTabs
        value={safeValue}
        onChange={(_, val) => {
          if (typeof onChange === 'function') onChange(val);
        }}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        aria-label={ariaLabel}
        sx={{
          minHeight: 44,
          borderBottom: 'none',
          '& .MuiTabScrollButton-root': {
            width: 32,
            color: 'text.secondary'
          }
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          const iconEl = Icon
            ? (React.isValidElement(Icon)
                ? Icon
                : (typeof Icon === 'function' || typeof Icon === 'object')
                  ? <Icon size={15} />
                  : undefined)
            : undefined;

          return (
            <Tab
              key={tab.id}
              id={`tab-${tab.id}`}
              value={tab.id}
              icon={iconEl}
              iconPosition="start"
              label={
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count !== null && (
                    <Chip
                      label={tab.count}
                      size="small"
                      color={selected ? 'info' : 'default'}
                      sx={{ height: 18, fontSize: '11px', fontWeight: 700 }}
                    />
                  )}
                </Box>
              }
              sx={{
                minHeight: 44,
                py: 1,
                px: 1.75,
                gap: 0.75,
                fontSize: '13.5px',
                fontWeight: selected ? 700 : 500
              }}
            />
          );
        })}
      </MuiTabs>
    </Box>
  );
}

/**
 * Responsive vertical sub-navigation rail for multi-section admin/settings screens (6+ tabs).
 * Renders a sticky left rail on desktop (md+) and scrollable horizontal tabs on mobile (<900px).
 */
export function VerticalTabsLayout({ tabs = [], activeTab, onChange, ariaLabel = 'Section navigation', children }) {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const safeValue = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? false);

  return (
    <Box
      sx={{
        display: isDesktop ? 'grid' : 'flex',
        flexDirection: isDesktop ? undefined : 'column',
        gridTemplateColumns: isDesktop ? '220px minmax(0, 1fr)' : undefined,
        gap: 2.5,
        alignItems: 'start'
      }}
    >
      {!isDesktop ? (
        <Box sx={{ width: '100%' }}>
          <Tabs tabs={tabs} activeTab={safeValue} onChange={onChange} ariaLabel={ariaLabel} />
        </Box>
      ) : (
        <Box
          component="nav"
          aria-label={ariaLabel}
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 0.5,
            p: 1,
            bgcolor: 'background.paper',
            border: '1px solid #E2E8F0',
            borderRadius: '10px',
            position: 'sticky',
            top: 68
          }}
        >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = safeValue === tab.id;
          const iconEl = Icon
            ? (React.isValidElement(Icon)
                ? Icon
                : (typeof Icon === 'function' || typeof Icon === 'object')
                  ? <Icon size={15} />
                  : null)
            : null;
          return (
            <Box
              key={tab.id}
              component="button"
              type="button"
              id={`vtab-${tab.id}`}
              aria-current={selected ? 'page' : undefined}
              onClick={() => typeof onChange === 'function' && onChange(tab.id)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                width: '100%',
                textAlign: 'left',
                px: 1.5,
                py: 1,
                borderRadius: '8px',
                border: selected ? '1px solid #C4DCF0' : '1px solid transparent',
                bgcolor: selected ? '#EEF5FB' : 'transparent',
                color: selected ? '#1F629C' : '#334155',
                fontWeight: selected ? 700 : 500,
                fontSize: '13px',
                fontFamily: 'inherit',
                cursor: 'pointer',
                transition: 'background-color 120ms ease, color 120ms ease',
                '&:hover': {
                  bgcolor: selected ? '#E3EFF9' : '#F8FAFC',
                  color: selected ? '#1F629C' : '#0F172A'
                }
              }}
            >
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                {iconEl && <Box sx={{ display: 'inline-flex', flexShrink: 0 }}>{iconEl}</Box>}
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {tab.label}
                </Box>
              </Box>
              {tab.count !== undefined && tab.count !== null && (
                <Chip
                  label={tab.count}
                  size="small"
                  color={selected ? 'info' : 'default'}
                  sx={{ height: 18, fontSize: '11px', fontWeight: 700 }}
                />
              )}
            </Box>
          );
        })}
        </Box>
      )}

      {/* Main Content Area */}
      <Box sx={{ minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {children}
      </Box>
    </Box>
  );
}
