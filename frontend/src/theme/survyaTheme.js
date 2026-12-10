import { createTheme } from '@mui/material/styles';

/**
 * Centralized Survya Admin Console Material UI theme.
 * Clean enterprise SaaS styling: #F8FAFC canvas, #FFFFFF paper,
 * 1px solid #E2E8F0 borders, subtle elevation, Inter typography.
 */
export function createSurvyaTheme(primaryMain = '#086E66') {
  const resolvedPrimary = /^#[0-9A-Fa-f]{6}$/.test(String(primaryMain || ''))
    ? primaryMain
    : '#086E66';

  return createTheme({
    palette: {
      mode: 'light',
      primary: {
        main: resolvedPrimary,
        light: '#0D8A80',
        dark: '#065950',
        contrastText: '#FFFFFF'
      },
      secondary: {
        main: '#2876B8',
        light: '#EAF4FB',
        dark: '#1F629C',
        contrastText: '#FFFFFF'
      },
      success: {
        main: '#15803D',
        light: '#EDF4E6',
        dark: '#166534',
        contrastText: '#FFFFFF'
      },
      warning: {
        main: '#B45309',
        light: '#FBF4EB',
        dark: '#92400E',
        contrastText: '#FFFFFF'
      },
      error: {
        main: '#DC2626',
        light: '#FEF2F2',
        dark: '#991B1B',
        contrastText: '#FFFFFF'
      },
      info: {
        main: '#2876B8',
        light: '#EAF4FB',
        dark: '#1B5886',
        contrastText: '#FFFFFF'
      },
      background: {
        default: '#F5F7F8',
        paper: '#FFFFFF'
      },
      text: {
        primary: '#14242B',
        secondary: '#435662',
        disabled: '#526673'
      },
      divider: '#DBE5E9'
    },
    shape: {
      borderRadius: 10
    },
    typography: {
      fontFamily: "'Inter', 'Manrope', 'Noto Sans Devanagari', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      h1: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 700, letterSpacing: '-0.02em' },
      h2: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 700, letterSpacing: '-0.015em' },
      h3: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 600, letterSpacing: '-0.01em' },
      h4: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 600 },
      h5: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 600 },
      h6: { fontFamily: "'Manrope', 'Inter', sans-serif", fontWeight: 600 },
      button: {
        textTransform: 'none',
        fontWeight: 600,
        letterSpacing: 0
      }
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: '#F5F7F8',
            color: '#14242B'
          }
        }
      },
      MuiPaper: {
        defaultProps: {
          elevation: 0
        },
        styleOverrides: {
          root: {
            backgroundImage: 'none'
          },
          outlined: {
            borderColor: '#E2E8F0',
            borderRadius: 12
          }
        }
      },
      MuiCard: {
        defaultProps: {
          elevation: 0
        },
        styleOverrides: {
          root: {
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            boxShadow: 'none'
          }
        }
      },
      MuiAppBar: {
        defaultProps: {
          elevation: 0,
          color: 'inherit'
        },
        styleOverrides: {
          root: {
            backgroundColor: '#FFFFFF',
            borderBottom: '1px solid #E2E8F0',
            boxShadow: 'none'
          }
        }
      },
      MuiDrawer: {
        styleOverrides: {
          paper: {
            borderColor: '#E2E8F0',
            boxShadow: 'none'
          }
        }
      },
      MuiButton: {
        defaultProps: {
          disableElevation: true,
          size: 'small'
        },
        styleOverrides: {
          root: {
            borderRadius: 8,
            textTransform: 'none',
            fontWeight: 600,
            boxShadow: 'none'
          },
          sizeSmall: {
            height: 36,
            padding: '0 14px',
            fontSize: '13px'
          },
          sizeMedium: {
            height: 40,
            padding: '0 18px',
            fontSize: '13.5px'
          }
        }
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 8
          }
        }
      },
      MuiTextField: {
        defaultProps: {
          variant: 'outlined',
          size: 'small'
        }
      },
      MuiSelect: {
        defaultProps: {
          size: 'small'
        }
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            backgroundColor: '#FFFFFF',
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: '#CBD5E1'
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: '#94A3B8'
            },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderWidth: '1.5px',
              borderColor: resolvedPrimary
            }
          }
        }
      },
      MuiTabs: {
        styleOverrides: {
          root: {
            minHeight: 42,
            borderBottom: '1px solid #E2E8F0'
          },
          indicator: {
            height: 2,
            borderRadius: 2
          }
        }
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            fontSize: '13.5px',
            minHeight: 42,
            color: '#475569',
            '&.Mui-selected': {
              color: resolvedPrimary
            }
          }
        }
      },
      MuiChip: {
        defaultProps: {
          size: 'small'
        },
        styleOverrides: {
          root: {
            fontWeight: 600,
            borderRadius: 6
          }
        }
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            border: '1px solid #E2E8F0',
            boxShadow: '0 18px 40px rgba(15, 23, 42, 0.14)'
          }
        }
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            borderBottom: '1px solid #F1F5F9',
            fontSize: '13px'
          },
          head: {
            backgroundColor: '#F2F6F7',
            color: '#36515A',
            fontWeight: 700,
            fontSize: '11.5px',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            borderBottom: '1px solid #DBE5E9'
          }
        }
      },
      MuiAccordion: {
        defaultProps: {
          elevation: 0,
          disableGutters: true
        },
        styleOverrides: {
          root: {
            border: '1px solid #E2E8F0',
            borderRadius: '10px !important',
            backgroundColor: '#F8FAFC',
            '&::before': {
              display: 'none'
            }
          }
        }
      },
      MuiTooltip: {
        defaultProps: {
          arrow: true
        },
        styleOverrides: {
          tooltip: {
            backgroundColor: '#0F172A',
            fontSize: '11.5px',
            fontWeight: 500,
            borderRadius: 6
          }
        }
      }
    }
  });
}

export const survyaTheme = createSurvyaTheme('#086E66');

export default survyaTheme;
