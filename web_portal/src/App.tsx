import React, { useEffect, useState } from 'react';
import { PoliciesScreen } from './components/PoliciesScreen';
import { RealCustomerShell } from './features/customer_portal/RealCustomerShell';
import { RolePortalShell } from './features/role_portal/RolePortalShell';
import { PublicTrackingView } from './features/v3/PublicTrackingView';

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [showPolicies, setShowPolicies] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/policies' || window.location.hash === '#/policies';
    } catch {
      return false;
    }
  });
  const [showPortal, setShowPortal] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/portal' || window.location.hash.startsWith('#/portal');
    } catch {
      return false;
    }
  });
  const [publicTrackToken, setPublicTrackToken] = useState<string>(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const q = searchParams.get('track')?.trim();
      if (q) return q;
      const pathMatch = window.location.pathname.match(/^\/track\/([^/?#]+)/);
      if (pathMatch) return decodeURIComponent(pathMatch[1]);
      const hashMatch = window.location.hash.match(/^#\/track\/([^/?#]+)/);
      return hashMatch ? decodeURIComponent(hashMatch[1]) : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const clearRouteToHome = () => {
    setShowPolicies(false);
    setShowPortal(false);
    setPublicTrackToken('');
    try {
      if (window.location.pathname !== '/' || window.location.hash || window.location.search) {
        window.history.replaceState({}, '', '/');
      }
    } catch {
      // ignore history errors
    }
  };

  const openPolicies = () => {
    setShowPolicies(true);
    try {
      window.history.replaceState({}, '', '/policies');
    } catch {
      // ignore
    }
  };

  const openPortal = () => {
    setShowPortal(true);
    try {
      window.history.replaceState({}, '', '/portal');
    } catch {
      // ignore
    }
  };

  const openTrackingToken = (token: string) => {
    const clean = token.trim();
    if (!clean) return;
    setPublicTrackToken(clean);
    try {
      window.history.replaceState({}, '', `/track/${encodeURIComponent(clean)}`);
    } catch {
      // ignore
    }
  };

  const renderMain = () => {
    if (publicTrackToken) {
      return (
        <PublicTrackingView
          token={publicTrackToken}
          onExit={clearRouteToHome}
        />
      );
    }

    if (showPolicies) {
      return <PoliciesScreen onBack={clearRouteToHome} />;
    }

    if (showPortal) {
      return (
        <RolePortalShell
          onExit={clearRouteToHome}
          onOpenTrackingToken={openTrackingToken}
        />
      );
    }

    return (
      <RealCustomerShell
        onOpenPolicies={openPolicies}
        onOpenRolePortal={openPortal}
        onOpenTrackingToken={openTrackingToken}
      />
    );
  };

  return (
    <>
      {mapsQuotaExceeded && (
        <div
          dir="ltr"
          className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {renderMain()}
    </>
  );
}
