import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './design-system/tokens.css';
import './design-system/foundation.css';
import './design-system/app.css';
import './design-system/public.css';
import './design-system/assistant.css';
import './design-system/charts.css';
import './design-system/cashbook.css';
import './design-system/workflows.css';
import './design-system/accounts-assistant.css';
import './design-system/settings-access.css';
import './design-system/workspace-feedback.css';
import './design-system/workspace-layout.css';
import './design-system/financial-summary.css';
import './design-system/scrollbars.css';
import './design-system/workspace-pages.css';
import './design-system/reference-public.css';
import { applyTheme, getThemePreference } from './lib/theme';

// Handle OAuth popup window callback: notify parent window and auto-close
if (typeof window !== 'undefined' && window.opener && window.opener !== window) {
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const rawParams = hash.startsWith('#') ? hash.slice(1) : search.startsWith('?') ? search.slice(1) : '';
  const params = new URLSearchParams(rawParams);

  const error = params.get('error') || (hash.includes('error=') ? 'oauth_error' : null);
  const errorCode = params.get('error_code') || params.get('error');
  const errorDesc = params.get('error_description');

  if (error || errorCode || errorDesc) {
    try {
      window.opener.postMessage({
        type: 'OAUTH_AUTH_ERROR',
        error: error || 'oauth_error',
        errorCode: errorCode || '',
        errorDescription: errorDesc ? decodeURIComponent(errorDesc.replace(/\+/g, ' ')) : 'OAuth error during Google authentication'
      }, window.location.origin);
    } catch {
      // Ignored if cross-origin opener restriction
    }
    setTimeout(() => {
      try {
        window.close();
      } catch {
        // The browser can block closing a window it did not open.
      }
    }, 2500);
  } else if (hash.includes('access_token') || search.includes('code=')) {
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');

    try {
      window.opener.postMessage({
        type: 'OAUTH_AUTH_SUCCESS',
        accessToken,
        refreshToken,
        hash,
        search
      }, window.location.origin);
    } catch {
      // Ignored if cross-origin opener restriction
    }
    setTimeout(() => {
      try {
        window.close();
      } catch {
        // The browser can block closing a window it did not open.
      }
    }, 600);
  }
}

applyTheme(getThemePreference());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
