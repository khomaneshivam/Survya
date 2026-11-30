import React from 'react';

export class ExperienceErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected render error' };
  }

  componentDidCatch(error, info) {
    console.error('[Survya Experience Crash]', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, maxWidth: 480, margin: '40px auto', background: '#fff', borderRadius: 12, border: '1px solid #e5e7eb' }}>
          <h3 style={{ margin: '0 0 8px', color: '#111827' }}>Something went wrong</h3>
          <p style={{ margin: '0 0 16px', color: '#4b5563', fontSize: 14 }}>
            Your progress is saved. Please reload or contact reservations directly.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: '#2F5219', color: '#fff', cursor: 'pointer' }}
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ExperienceErrorBoundary;
