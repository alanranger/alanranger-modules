import { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminTabs from '../../../components/admin/AdminTabs';
import MonthlyOfferBanner from '../../../components/admin/MonthlyOfferBanner';
import BadgeLevelCell from '../../../components/admin/BadgeLevelCell';
import SortableTable from '../../../components/admin/SortableTable';
import {
  adminFetch,
  asArray,
  beginAdminHandoff,
  clearAdminSession,
  getAdminSession,
} from '../../../lib/photo-critique/client-session';

/** RAG vs Academy 3% trial→annual target (opportunity tile). Red below target, amber on/near, green clear of 5%. */
function trialConversionRagColor(ratePct) {
  if (ratePct == null || Number.isNaN(Number(ratePct))) return null;
  const n = Number(ratePct);
  if (n < 3) return '#ef4444';
  if (n < 5) return '#f59e0b';
  return '#22c55e';
}

function KpiChips({ items }) {
  const list = (items || []).filter((item) => item != null && item !== '');
  if (!list.length) return null;
  return (
    <div className="ar-admin-kpi-chips">
      {list.map((item, i) => (
        <span key={`${item}-${i}`} className="ar-admin-kpi-chip">{item}</span>
      ))}
    </div>
  );
}

function moneyChips(annual, monthly) {
  return [`Annual £${Math.round(annual || 0)}`, `Monthly £${Math.round(monthly || 0)}`];
}

export default function AdminDashboard() {
  const [kpis, setKpis] = useState(null);
  const [critiqueKpis, setCritiqueKpis] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [debugLogs, setDebugLogs] = useState([]);
  const [showDebugPanel, setShowDebugPanel] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState(null);
  const [refreshResults, setRefreshResults] = useState(null);
  const [showResultsModal, setShowResultsModal] = useState(false);

  useEffect(() => {
    addDebugLog('Dashboard initialized');
    fetchKPIs();
    fetchCritiqueKPIs();
    prefetchMembersList();
  }, []);

  async function fetchCritiqueKPIs() {
    try {
      const res = await adminFetch('/api/admin/critique-overview');
      if (res.ok) setCritiqueKpis(await res.json());
    } catch (error) {
      console.warn('[admin] Failed to fetch critique KPIs:', error.message);
    }
  }

  function addDebugLog(message, data = null) {
    const timestamp = new Date().toLocaleTimeString();
    setDebugLogs(prev => [...prev, { timestamp, message, data }]);
    console.log(`[Admin Dashboard] ${timestamp}: ${message}`, data || '');
  }

  async function fetchKPIs(forceStripeRefresh = false) {
    try {
      addDebugLog('Fetching KPIs...');
      if (forceStripeRefresh) {
        try {
          await adminFetch('/api/stripe/metrics?force=1');
          addDebugLog('Stripe metrics cache refreshed');
        } catch (err) {
          console.warn('Failed to refresh Stripe cache:', err);
        }
      }
      const res = await adminFetch('/api/admin/overview');
      if (res.status === 403) throw new Error('Not an admin');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      let nextData = data;
      try {
        const netRes = await adminFetch('/api/admin/members?filter=net_member_growth_30d&limit=1');
        if (netRes.ok) {
          const netData = await netRes.json();
          const netTotal = netData?.pagination?.total;
          if (netTotal != null) {
            nextData = {
              ...data,
              bi: {
                ...data.bi,
                netMemberGrowth30d: netTotal
              }
            };
          }
        }
      } catch (error) {
        console.warn('[admin] Failed to sync net member growth total:', error.message);
      }
      setKpis(nextData);
      setLastUpdatedAt(new Date().toISOString());
      addDebugLog('KPIs loaded successfully', { counts: data });
    } catch (error) {
      addDebugLog('Failed to fetch KPIs', { error: error.message });
      console.error('Failed to fetch KPIs:', error);
    } finally {
      setLoading(false);
    }
  }

  async function prefetchMembersList() {
    try {
      await adminFetch('/api/admin/members?limit=50');
    } catch (error) {
      console.warn('[admin] Members prefetch failed:', error.message);
    }
  }

  function copyDebugLogs() {
    const logText = debugLogs.map(log => 
      `[${log.timestamp}] ${log.message}${log.data ? '\n' + JSON.stringify(log.data, null, 2) : ''}`
    ).join('\n\n');
    
    navigator.clipboard.writeText(logText).then(() => {
      addDebugLog('Debug logs copied to clipboard');
      alert('Debug logs copied to clipboard!');
    }).catch(err => {
      addDebugLog('Failed to copy logs', { error: err.message });
    });
  }

  if (loading) {
    return (
      <div className="ar-admin-container">
        <div className="ar-admin-loading ar-admin-loading-page" role="status" aria-live="polite">
          <span className="ar-admin-load-spin ar-admin-load-spin-lg" aria-hidden="true" />
          Loading dashboard...
        </div>
      </div>
    );
  }

  function formatLastUpdated(isoDate) {
    if (!isoDate) return "Last Updated: --";
    try {
      return `Last Updated: ${new Date(isoDate).toLocaleString("en-GB")}`;
    } catch {
      return "Last Updated: --";
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    setRefreshProgress({ step: 'Starting refresh...', progress: 0 });
    setRefreshResults(null);
    addDebugLog('Starting data refresh from Memberstack');
    
    try {
      setRefreshProgress({ step: 'Connecting to Memberstack...', progress: 10 });
      addDebugLog('Connecting to Memberstack API');
      
      setRefreshProgress({ step: 'Syncing members and module data...', progress: 20 });
      addDebugLog('Refreshing data from Memberstack');
      
      // Refresh endpoint now handles both member sync and module events
      const res = await adminFetch('/api/admin/refresh', {
        method: 'POST',
      });
      
      setRefreshProgress({ step: 'Processing response...', progress: 70 });
      
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ error: `HTTP ${res.status}: ${res.statusText}` }));
        const errorMessage = errorData.error || errorData.message || `HTTP ${res.status}: ${res.statusText}`;
        addDebugLog('Refresh API error', { status: res.status, error: errorMessage, fullError: errorData });
        throw new Error(errorMessage);
      }
      
      const result = await res.json();
      addDebugLog('Refresh completed', result);
      console.log('Refresh result:', result);
      
      setRefreshProgress({ step: 'Updating dashboard...', progress: 85 });
      
      // Reload KPIs with forced Stripe refresh
      await fetchKPIs(true);
      
      // Trigger refresh of top lists
      setRefreshTrigger(prev => prev + 1);
      
      setRefreshProgress({ step: 'Complete!', progress: 100 });
      
      // Show results modal
      setRefreshResults(result);
      setShowResultsModal(true);
      
      setTimeout(() => {
        setRefreshProgress(null);
      }, 500);
      
    } catch (error) {
      addDebugLog('Refresh failed', { error: error.message, stack: error.stack });
      console.error('Refresh failed:', error);
      setRefreshProgress({ step: 'Error occurred', progress: 0, error: error.message });
      setRefreshResults({ error: error.message });
      setShowResultsModal(true);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="ar-admin-container">
      {/* Version Badge */}
      <VersionBadge />
      <MonthlyOfferBanner />

      <div className="ar-admin-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px' }}>
            <h1 className="ar-admin-title" style={{ margin: 0 }}>Admin Analytics Dashboard</h1>
            <p className="ar-admin-subtitle" style={{ margin: 0 }}>Academy activity and engagement metrics</p>
          </div>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            <button
              type="button"
              onClick={() => {
                const session = getAdminSession();
                if (!session) {
                  beginAdminHandoff();
                  return;
                }
                // Same admin critique_session into critique tool keys via ?session=
                window.open(
                  `/tools/photo-critique?session=${encodeURIComponent(session)}`,
                  '_blank',
                  'noopener,noreferrer'
                );
              }}
              className="ar-admin-btn"
              style={{ minWidth: '160px' }}
            >
              Open photo critique ↗
            </button>
            <button
              type="button"
              data-testid="admin-sign-out-everywhere"
              className="ar-admin-btn-secondary"
              style={{ minWidth: '160px' }}
              onClick={async () => {
                try {
                  await adminFetch('/api/admin/session-revoke', { method: 'POST' });
                } catch (_e) { /* still sign out locally */ }
                clearAdminSession();
                beginAdminHandoff();
              }}
            >
              Sign out admin everywhere
            </button>
            <button
              onClick={() => setShowDebugPanel(!showDebugPanel)}
              className="ar-admin-btn-secondary"
              style={{ minWidth: '100px' }}
            >
              {showDebugPanel ? '🔍 Hide Debug' : '🔍 Show Debug'}
            </button>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                className="ar-admin-btn"
                style={{ 
                  minWidth: '140px',
                  opacity: refreshing ? 0.6 : 1,
                  cursor: refreshing ? 'not-allowed' : 'pointer'
                }}
              >
                {refreshing ? 'Refreshing...' : '🔄 Refresh Data'}
              </button>
              <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)' }}>
                {formatLastUpdated(lastUpdatedAt)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Refresh Progress Bar */}
      {refreshProgress && (
        <div className="ar-admin-card" style={{ marginBottom: '24px' }}>
          <div style={{ marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 600, color: 'var(--ar-text)' }}>{refreshProgress.step}</div>
            <div style={{ fontSize: '14px', color: 'var(--ar-text-muted)' }}>{refreshProgress.progress}%</div>
          </div>
          <div style={{
            width: '100%',
            height: '8px',
            background: 'var(--ar-border)',
            borderRadius: '4px',
            overflow: 'hidden'
          }}>
            <div style={{
              width: `${refreshProgress.progress}%`,
              height: '100%',
              background: refreshProgress.error ? '#ef4444' : 'var(--ar-orange)',
              transition: 'width 0.3s ease',
              borderRadius: '4px'
            }} />
          </div>
          {refreshProgress.error && (
            <div style={{ marginTop: '8px', color: '#ef4444', fontSize: '14px' }}>
              Error: {refreshProgress.error}
            </div>
          )}
        </div>
      )}

      {/* Results Modal */}
      {showResultsModal && refreshResults && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }} onClick={() => setShowResultsModal(false)}>
          <div style={{
            background: 'var(--ar-card)',
            border: '2px solid var(--ar-border)',
            borderRadius: 'var(--ar-radius)',
            padding: '24px',
            maxWidth: '500px',
            width: '100%',
            maxHeight: '80vh',
            overflow: 'auto'
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--ar-text)', margin: 0 }}>
                {refreshResults.error ? '❌ Refresh Failed' : '✅ Refresh Complete'}
              </h2>
              <button
                onClick={() => setShowResultsModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ar-text-muted)',
                  fontSize: '24px',
                  cursor: 'pointer',
                  padding: '0',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ×
              </button>
            </div>
            
            {refreshResults.error ? (
              <div style={{ color: '#ef4444' }}>
                <p style={{ marginBottom: '12px' }}>{refreshResults.error}</p>
                <p style={{ fontSize: '14px', color: 'var(--ar-text-muted)' }}>
                  Check the debug log for more details.
                </p>
              </div>
            ) : (
              <div>
                {/* Summary Stats */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--ar-border)' }}>
                    <span style={{ color: 'var(--ar-text-muted)' }}>Members Fetched:</span>
                    <span style={{ color: 'var(--ar-text)', fontWeight: 600 }}>{refreshResults.members_fetched || 0}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--ar-border)' }}>
                    <span style={{ color: 'var(--ar-text-muted)' }}>Members Processed:</span>
                    <span style={{ color: 'var(--ar-orange)', fontWeight: 600 }}>{refreshResults.members_upserted || 0}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--ar-border)' }}>
                    <span style={{ color: 'var(--ar-text-muted)' }}>Events Added:</span>
                    <span style={{ color: 'var(--ar-orange)', fontWeight: 600 }}>{refreshResults.events_upserted || 0}</span>
                  </div>
                </div>

                {/* Plan Type Breakdown */}
                {(refreshResults.new_trials > 0 || refreshResults.new_annual > 0 || refreshResults.updated_members > 0) && (
                  <div style={{ marginTop: '16px', marginBottom: '16px', paddingTop: '16px', borderTop: '1px solid var(--ar-border)' }}>
                    <div style={{ color: 'var(--ar-text-muted)', fontSize: '12px', marginBottom: '12px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Changes Detected
                    </div>
                    {refreshResults.new_trials > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
                        <span style={{ color: 'var(--ar-text-muted)' }}>New Trial Members:</span>
                        <span style={{ color: 'rgba(245,158,11,0.95)', fontWeight: 600 }}>+{refreshResults.new_trials}</span>
                      </div>
                    )}
                    {refreshResults.new_annual > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
                        <span style={{ color: 'var(--ar-text-muted)' }}>New Annual Members:</span>
                        <span style={{ color: 'rgba(34,197,94,0.95)', fontWeight: 600 }}>+{refreshResults.new_annual}</span>
                      </div>
                    )}
                    {refreshResults.updated_members > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
                        <span style={{ color: 'var(--ar-text-muted)' }}>Updated Members:</span>
                        <span style={{ color: 'var(--ar-text)', fontWeight: 600 }}>{refreshResults.updated_members}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Status Message */}
                <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--ar-border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', marginBottom: '8px' }}>
                    <span style={{ color: 'var(--ar-text-muted)' }}>Status:</span>
                    <span style={{ color: '#10b981', fontWeight: 600 }}>Success</span>
                  </div>
                  <p style={{ fontSize: '13px', color: 'var(--ar-text-muted)', marginTop: '12px', lineHeight: '1.5' }}>
                    {refreshResults.message || 'Data has been synced from Memberstack to Supabase.'}
                  </p>
                </div>
              </div>
            )}
            
            <button
              onClick={() => setShowResultsModal(false)}
              className="ar-admin-btn"
              style={{ width: '100%', marginTop: '20px' }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Debug Panel */}
      {showDebugPanel && (
        <>
          {/* Stripe Debug Info */}
          {kpis?.stripe && (
            <div className="ar-admin-card" style={{ marginBottom: '16px' }}>
              <h2 className="ar-admin-card-title" style={{ marginBottom: '16px' }}>Stripe Debug Info</h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', fontSize: '14px' }}>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Key Mode:</span>
                  <span style={{ marginLeft: '8px', fontWeight: 600, color: kpis.stripe.stripe_key_mode === 'live' ? '#10b981' : '#f59e0b' }}>
                    {kpis.stripe.stripe_key_mode || 'unknown'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Annual Price ID:</span>
                  <span style={{ marginLeft: '8px', fontFamily: 'monospace', fontSize: '12px' }}>
                    {kpis.stripe.annual_price_id_used || 'not set'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Invoices Found:</span>
                  <span style={{ marginLeft: '8px', fontWeight: 600 }}>
                    {kpis.stripe.debug_invoices_found ?? 'N/A'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Annual Invoices Matched:</span>
                  <span style={{ marginLeft: '8px', fontWeight: 600 }}>
                    {kpis.stripe.debug_annual_invoices_matched ?? 'N/A'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Paid Annual Invoices:</span>
                  <span style={{ marginLeft: '8px', fontWeight: 600 }}>
                    {kpis.stripe.paid_annual_invoices_count_all_time || 0}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ar-text-muted)' }}>Annual Revenue (pennies):</span>
                  <span style={{ marginLeft: '8px', fontFamily: 'monospace', fontSize: '12px' }}>
                    {kpis.stripe.debug_annual_revenue_pennies_sum ?? 'N/A'}
                  </span>
                </div>
                {kpis.stripe.debug_sample_annual_invoice_ids && kpis.stripe.debug_sample_annual_invoice_ids.length > 0 && (
                  <div style={{ gridColumn: '1 / -1', marginTop: '8px' }}>
                    <div style={{ color: 'var(--ar-text-muted)', marginBottom: '8px', fontSize: '13px', fontWeight: 600 }}>
                      Sample Annual Invoice IDs:
                    </div>
                    {kpis.stripe.debug_sample_annual_invoice_ids.map((inv, idx) => (
                      <div key={idx} style={{ 
                        fontFamily: 'monospace', 
                        fontSize: '12px', 
                        padding: '8px', 
                        background: 'var(--ar-bg)',
                        borderRadius: '4px',
                        marginTop: '4px',
                        border: '1px solid var(--ar-border)'
                      }}>
                        <div><strong>ID:</strong> {inv.id}</div>
                        <div><strong>Total:</strong> £{Math.round(inv.total)}</div>
                        {inv.amount_paid && <div><strong>Amount Paid:</strong> £{Math.round(inv.amount_paid)}</div>}
                        <div><strong>Created:</strong> {new Date(inv.created).toLocaleString()}</div>
                        <div><strong>Billing Reason:</strong> {inv.billing_reason}</div>
                        <div><strong>Currency:</strong> {inv.currency}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          
          <div className="ar-admin-card" style={{ marginBottom: '24px', maxHeight: '400px', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 className="ar-admin-card-title" style={{ margin: 0 }}>Debug Log</h2>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={copyDebugLogs}
                  className="ar-admin-btn-secondary"
                  style={{ fontSize: '12px', padding: '6px 12px' }}
                >
                  📋 Copy Logs
                </button>
                <button
                  onClick={() => setDebugLogs([])}
                  className="ar-admin-btn-secondary"
                  style={{ fontSize: '12px', padding: '6px 12px' }}
                >
                  🗑️ Clear
                </button>
              </div>
            </div>
          <div style={{
            flex: 1,
            overflow: 'auto',
            background: 'rgba(0, 0, 0, 0.3)',
            borderRadius: '8px',
            padding: '12px',
            fontFamily: 'monospace',
            fontSize: '12px',
            lineHeight: '1.6'
          }}>
            {debugLogs.length === 0 ? (
              <div style={{ color: 'var(--ar-text-muted)', fontStyle: 'italic' }}>
                No debug logs yet. Actions will appear here.
              </div>
            ) : (
              debugLogs.map((log, idx) => (
                <div key={idx} style={{ marginBottom: '8px', color: 'var(--ar-text)' }}>
                  <span style={{ color: 'var(--ar-text-muted)' }}>[{log.timestamp}]</span>{' '}
                  <span>{log.message}</span>
                  {log.data && (
                    <pre style={{
                      marginTop: '4px',
                      marginLeft: '20px',
                      color: 'var(--ar-text-muted)',
                      fontSize: '11px',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-all'
                    }}>
                      {JSON.stringify(log.data, null, 2)}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
        </>
      )}

      <AdminTabs />

      {/* Photo critique Row */}
      <div style={{ fontSize: '11px', fontWeight: 300, color: 'var(--ar-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '4px 0 6px', opacity: 0.9 }}>
        Photo critique
      </div>
      <div className="ar-admin-kpi-grid" style={{ marginBottom: '18px' }}>
        <Link href="/academy/admin/critiques" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Critiques this month</div>
          <div className="ar-admin-kpi-value">{critiqueKpis?.critiques_this_month ?? 0}</div>
          <div className="ar-admin-kpi-period">Completed</div>
        </Link>
        <Link href="/academy/admin/credits" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Cost this month</div>
          <div className="ar-admin-kpi-value">£{(critiqueKpis?.cost_this_month_pounds ?? 0).toFixed(2)}</div>
          <div className="ar-admin-kpi-period">API spend</div>
        </Link>
        <Link
          href="/academy/admin/credits"
          className="ar-admin-kpi-tile"
          title="Unique real members who completed a critique in the last 30 days, plus how many critiques they submitted. Tests excluded."
        >
          <div className="ar-admin-kpi-label">Members using it</div>
          <div className="ar-admin-kpi-value">{critiqueKpis?.members_using_30d ?? 0}</div>
          <div className="ar-admin-kpi-period">
            {critiqueKpis?.critiques_from_members_30d ?? 0} critiques · Last 30 days
          </div>
        </Link>
        <Link href="/academy/admin/critiques" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">&ldquo;Not really&rdquo; waiting</div>
          <div className="ar-admin-kpi-value">{critiqueKpis?.not_really_waiting ?? 0}</div>
          <div className="ar-admin-kpi-period">Need your review</div>
        </Link>
      </div>

      {/* Member Counts Row */}
      <div className="ar-admin-kpi-grid">
        <Link href="/academy/admin/members?filter=all_members_all_time" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Total Members</div>
          <div className="ar-admin-kpi-value">{kpis?.totalMembers || 0}</div>
          <div className="ar-admin-kpi-period">All-time</div>
        </Link>
        <Link href="/academy/admin/members?plan=trial" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Trials</div>
          <div className="ar-admin-kpi-value">{kpis?.trials ?? 0}</div>
          <div className="ar-admin-kpi-period">Active</div>
        </Link>
        <Link href="/academy/admin/members?plan=annual" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Annual Plans</div>
          <div className="ar-admin-kpi-value">{kpis?.annual ?? 0}</div>
          <div className="ar-admin-kpi-period">Active, tests excluded</div>
        </Link>
        <Link
          href="/academy/admin/members?plan=paid"
          className="ar-admin-kpi-tile"
          title="Live paid members excluding internals. Annual = yearly plan. Monthly = £8.99/mo plan."
        >
          <div className="ar-admin-kpi-label">Paid members</div>
          <div className="ar-admin-kpi-value">{kpis?.paid ?? ((kpis?.annual || 0) + (kpis?.monthly || 0))}</div>
          <KpiChips items={[
            `Annual ${kpis?.annual ?? 0}`,
            `Monthly ${kpis?.monthly ?? 0}`
          ]} />
        </Link>
        <Link
          href="/academy/admin/members?plan=monthly"
          className="ar-admin-kpi-tile"
          title="Active monthly memberships at £8.99/mo. Internals excluded."
        >
          <div className="ar-admin-kpi-label">Monthly plans</div>
          <div className="ar-admin-kpi-value">{kpis?.stripe?.monthly_active_count ?? kpis?.monthly ?? 0}</div>
          <div className="ar-admin-kpi-period">Active</div>
        </Link>
        <Link href="/academy/admin/members?filter=trials_expiring" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Trials Expiring</div>
          <div className="ar-admin-kpi-value">{kpis?.trialsExpiring30d || 0}</div>
          <div className="ar-admin-kpi-period">Next 30 days</div>
        </Link>
        <Link href="/academy/admin/members?filter=annual_expiring" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Annual Plans Expiring</div>
          <div className="ar-admin-kpi-value">{kpis?.annualExpiring30d || 0}</div>
          <div className="ar-admin-kpi-period">Next 30 days</div>
        </Link>
        <Link
          href="/academy/admin/members?filter=monthly_expiring"
          className="ar-admin-kpi-tile"
          title="Monthly memberships whose current period ends in the next 30 days. This is a dashboard count only — monthly members are not sent a renewal-soon email."
        >
          <div className="ar-admin-kpi-label">Monthly renewals due</div>
          <div className="ar-admin-kpi-value">{kpis?.monthlyExpiring30d || 0}</div>
          <div className="ar-admin-kpi-period">Next 30 days</div>
        </Link>
        <Link href="/academy/admin/members?filter=all_expiring" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">All Plans Expiring</div>
          <div className="ar-admin-kpi-value">{kpis?.allPlansExpiring7d || 0}</div>
          <div className="ar-admin-kpi-period">Next 7 days</div>
        </Link>
      </div>

      {/* Signups Row */}
      <div className="ar-admin-kpi-grid">
        <Link href="/academy/admin/members?filter=signups_24h&sort=created_at&order=desc" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">New Signups</div>
          <div className="ar-admin-kpi-value">{kpis?.signups24h || 0}</div>
          <div className="ar-admin-kpi-period">24 hours</div>
        </Link>
        <Link href="/academy/admin/members?filter=signups_7d&sort=created_at&order=desc" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">New Signups</div>
          <div className="ar-admin-kpi-value">{kpis?.signups7d || 0}</div>
          <div className="ar-admin-kpi-period">7 days</div>
        </Link>
        <Link href="/academy/admin/members?filter=signups_30d&sort=created_at&order=desc" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">New Signups</div>
          <div className="ar-admin-kpi-value">{kpis?.signups30d || 0}</div>
          <div className="ar-admin-kpi-period">30 days</div>
        </Link>
        <Link href="/academy/admin/members?last_seen=24h" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Active Members</div>
          <div className="ar-admin-kpi-value">{kpis?.activeMembers24h || 0}</div>
          <div className="ar-admin-kpi-period">24 hours</div>
        </Link>
        <Link href="/academy/admin/members?last_seen=7d" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Active Members</div>
          <div className="ar-admin-kpi-value">{kpis?.activeMembers7d || 0}</div>
          <div className="ar-admin-kpi-period">7 days</div>
        </Link>
        <Link href="/academy/admin/members?last_seen=30d" className="ar-admin-kpi-tile">
          <div className="ar-admin-kpi-label">Active Members</div>
          <div className="ar-admin-kpi-value">{kpis?.activeMembers30d || 0}</div>
          <div className="ar-admin-kpi-period">30 days</div>
        </Link>
      </div>


      {/* Revenue & Retention */}
      <div style={{ marginTop: '10px' }}>
        {/* Row 1: Conversion Metrics */}
        <div style={{ marginBottom: '4px' }}>
          <div style={{ 
            fontSize: '11px', 
            fontWeight: 300, 
            color: 'var(--ar-text-muted)', 
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            marginBottom: '6px',
            opacity: 0.9
          }}>
            Conversion Metrics
          </div>
        </div>
        <div className="ar-admin-kpi-grid" style={{ marginBottom: '18px' }}>
          <Link
            href="/academy/admin/members?filter=trial_conversions_30d"
            className="ar-admin-kpi-tile"
            title="Conversion rate over the rolling 12 months: conversions ÷ trials ended. Paid = annual or monthly. Direct paid (no trial) excluded."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Trial → paid conversion
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.trialToAnnualConversionRateAllTime !== null && kpis?.bi?.trialToAnnualConversionRateAllTime !== undefined
                ? `${kpis.bi.trialToAnnualConversionRateAllTime}%`
                : (kpis?.bi?.trialToPaidConversionsAllTime > 0
                  ? `${kpis.bi.trialToPaidConversionsAllTime}`
                  : '—')}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.trialToAnnualConversionsAllTime ?? 0}/{kpis?.bi?.trialsEndedAllTime ?? 0} ended · Rolling 12 months
            </div>
            <KpiChips items={[
              `→ Annual ${kpis?.bi?.trialToAnnualConversionsSplit ?? 0}`,
              `→ Monthly ${kpis?.bi?.trialToMonthlyConversionsSplit ?? 0}`
            ]} />
          </Link>
          <Link
            href="/academy/admin/members?filter=trial_conversions_all_time"
            className="ar-admin-kpi-tile"
            title="Rolling 12 months trial → paid: count and rate = conversions ÷ trials ended. Paid = annual or monthly. RAG vs 3% target: red &lt;3%, amber 3–5%, green ≥5%. Direct paid (no trial) excluded."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Conversions, trial → paid
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.trialToAnnualConversionsAllTime ?? 0}
              {kpis?.bi?.trialToAnnualConversionRateAllTime !== null
                && kpis?.bi?.trialToAnnualConversionRateAllTime !== undefined
                ? (
                  <span style={{
                    fontSize: '0.78em',
                    fontWeight: 700,
                    marginLeft: '10px',
                    color: trialConversionRagColor(kpis.bi.trialToAnnualConversionRateAllTime) || undefined,
                  }}>
                    {Number(kpis.bi.trialToAnnualConversionRateAllTime).toFixed(2)}%
                  </span>
                ) : null}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.trialToAnnualConversionsAllTime ?? 0}/{kpis?.bi?.trialsEndedAllTime ?? 0} ended · Rolling 12 months
            </div>
            <KpiChips items={[
              `Annual ${kpis?.bi?.trialToAnnualConversionsSplit ?? 0}`,
              `Monthly ${kpis?.bi?.trialToMonthlyConversionsSplit ?? 0}`
            ]} />
          </Link>
          <Link
            href="/academy/admin/members?filter=trial_dropoff_30d"
            className="ar-admin-kpi-tile"
            title="Trials that ended in the rolling 12 months without converting, divided by trials ended in that window."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Trial Drop-off
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.trialDropoffRateR12 != null ? `${kpis.bi.trialDropoffRateR12}%` : '—'}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.trialsEndedWithoutConversionAllTime || 0}/{kpis?.bi?.trialsEndedAllTime || 0} ended · Rolling 12 months
            </div>
          </Link>
          <Link
            href="/academy/admin/members?filter=trials_ended_30d"
            className="ar-admin-kpi-tile"
            title="Total number of trials that ended in the rolling 12 months."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Trials Ended
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">{kpis?.bi?.trialsEndedAllTime || 0}</div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=at_risk_trials_7d"
            className="ar-admin-kpi-tile"
            title="Trials expiring in the next 7 days with no login event in the last 7 days."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              At-Risk Trials
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">{kpis?.bi?.atRiskTrialsNext7d || 0}</div>
            <div className="ar-admin-kpi-period">Next 7 days</div>
          </Link>
        </div>
        
        {/* Divider */}
        <div style={{ 
          height: '1px', 
          background: 'var(--ar-border)', 
          opacity: 0.3,
          margin: '3px 0'
        }}></div>
        
        {/* Row 2: Revenue - All-time */}
        <div style={{ marginBottom: '4px' }}>
          <div style={{ 
            fontSize: '11px', 
            fontWeight: 300, 
            color: 'var(--ar-text-muted)', 
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            marginBottom: '6px',
            opacity: 0.9
          }}>
            Revenue — Rolling 12 months
          </div>
        </div>
        <div className="ar-admin-kpi-grid" style={{ marginBottom: '18px' }}>
          <Link
            href="/academy/admin/members?filter=revenue_all_time"
            className="ar-admin-kpi-tile"
            title="Net paid revenue from Stripe paid invoices in the rolling 12 months (annual and monthly). After discounts, before Stripe fees."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Total revenue
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.revenue_net_all_time_gbp !== null && kpis?.stripe?.revenue_net_all_time_gbp !== undefined
                ? `£${Math.round(kpis.stripe.revenue_net_all_time_gbp)}`
                : '£0'}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months (all plans)</div>
            <KpiChips items={moneyChips(
              kpis?.stripe?.annual_revenue_net_r12_gbp ?? kpis?.stripe?.annual_revenue_net_all_time_gbp,
              kpis?.stripe?.monthly_revenue_net_r12_gbp
            )} />
          </Link>
          <Link
            href="/academy/admin/members?filter=revenue_conversions_all_time"
            className="ar-admin-kpi-tile"
            title="Net paid revenue attributed to trial → paid conversions in the rolling 12 months (annual or monthly)."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Revenue from conversions
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.revenueFromConversionsAllTime !== null && kpis?.bi?.revenueFromConversionsAllTime !== undefined
                ? `£${Math.round(kpis.bi.revenueFromConversionsAllTime)}`
                : (kpis?.stripe?.revenue_from_conversions_net_all_time_gbp !== null && kpis?.stripe?.revenue_from_conversions_net_all_time_gbp !== undefined
                  ? `£${Math.round(kpis.stripe.revenue_from_conversions_net_all_time_gbp)}`
                  : '£0')}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
            <KpiChips items={moneyChips(
              kpis?.stripe?.revenue_from_conversions_net_annual_r12_gbp ?? kpis?.stripe?.revenue_from_conversions_net_all_time_gbp,
              kpis?.stripe?.revenue_from_conversions_net_monthly_r12_gbp
            )} />
          </Link>
          <Link
            href="/academy/admin/members?filter=direct_annual_all_time"
            className="ar-admin-kpi-tile"
            title="Net paid revenue from direct annual signups (no trial first) in the rolling 12 months."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Revenue from Direct Annual
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.revenue_from_direct_annual_net_all_time_gbp !== null && kpis?.stripe?.revenue_from_direct_annual_net_all_time_gbp !== undefined
                ? `£${Math.round(kpis.stripe.revenue_from_direct_annual_net_all_time_gbp)}`
                : '£0'}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=arr_active_paid"
            className="ar-admin-kpi-tile"
            title="ARR (all paid) = annual run-rate + MRR × 12 for academy_paid_members_current. Annual run-rate sums each paid member's Stripe recurring amount (list price if no sub). Internal / complimentary accounts excluded."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              ARR (all paid)
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.arr_gbp !== null && kpis?.stripe?.arr_gbp !== undefined
                ? `£${Math.round(kpis.stripe.arr_gbp)}`
                : '—'}
            </div>
            <div className="ar-admin-kpi-period">Annual run-rate + MRR × 12</div>
            <KpiChips items={moneyChips(
              kpis?.stripe?.arr_annual_gbp,
              kpis?.stripe?.arr_monthly_gbp
            )} />
            {kpis?.stripe?.arr_mismatch ? (
              <div className="ar-admin-kpi-mismatch">
                ARR subs {kpis.stripe.arr_sub_count ?? '—'} ≠ Paid members {kpis.stripe.arr_paid_member_count ?? '—'}
              </div>
            ) : null}
          </Link>
          <Link
            href="/academy/admin/members?plan=monthly"
            className="ar-admin-kpi-tile"
            title="MRR = active monthly members × £8.99. Internals excluded."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              MRR
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.mrr_gbp != null
                ? `£${Number(kpis.stripe.mrr_gbp).toFixed(2)}`
                : (kpis?.bi?.mrr_gbp != null ? `£${Number(kpis.bi.mrr_gbp).toFixed(2)}` : '£0.00')}
            </div>
            <div className="ar-admin-kpi-period">Active monthly × £8.99</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=trial_dropoff_all_time"
            className="ar-admin-kpi-tile"
            title="Lost revenue from trials that expired without converting in the rolling 12 months. Expired trials × annual price."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Lost Revenue (Expired Trials)
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value" style={{ color: '#ef4444' }}>
              {kpis?.bi?.lostRevenueOpportunityAllTime !== null && kpis?.bi?.lostRevenueOpportunityAllTime !== undefined
                ? `£${Math.round(kpis.bi.lostRevenueOpportunityAllTime)}`
                : '£0'}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.trialsEndedWithoutConversionAllTime ?? 0} expired · Rolling 12 months
            </div>
          </Link>
        </div>
        
        {/* Divider */}
        <div style={{ 
          height: '1px', 
          background: 'var(--ar-border)', 
          opacity: 0.3,
          margin: '3px 0'
        }}></div>
        
        {/* Row 3: Revenue - 30 Days & Growth */}
        <div style={{ marginBottom: '4px' }}>
          <div style={{ 
            fontSize: '11px', 
            fontWeight: 300, 
            color: 'var(--ar-text-muted)', 
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            marginBottom: '6px',
            opacity: 0.9
          }}>
            Revenue — Rolling 12 months & Growth
          </div>
        </div>
        <div className="ar-admin-kpi-grid" style={{ marginBottom: '18px' }}>
          <Link
            href="/academy/admin/members?filter=paid_revenue_30d"
            className="ar-admin-kpi-tile"
            title="Net paid revenue in the rolling 12 months from annual and monthly invoices."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Net paid revenue
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.revenue_net_r12_gbp != null
                ? `£${Math.round(kpis.stripe.revenue_net_r12_gbp)}`
                : (kpis?.stripe?.revenue_net_all_time_gbp != null
                  ? `£${Math.round(kpis.stripe.revenue_net_all_time_gbp)}`
                  : '£0')}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
            <KpiChips items={moneyChips(
              kpis?.stripe?.annual_revenue_net_r12_gbp ?? kpis?.stripe?.annual_revenue_net_all_time_gbp,
              kpis?.stripe?.monthly_revenue_net_r12_gbp
            )} />
          </Link>
          <Link
            href="/academy/admin/members?filter=revenue_conversions_30d"
            className="ar-admin-kpi-tile"
            title="Net paid revenue from trial → paid conversions in the rolling 12 months."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Revenue from conversions
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.revenue_from_conversions_net_r12_gbp != null
                ? `£${Math.round(kpis.stripe.revenue_from_conversions_net_r12_gbp)}`
                : (kpis?.bi?.revenueFromConversionsAllTime != null
                  ? `£${Math.round(kpis.bi.revenueFromConversionsAllTime)}`
                  : '£0')}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=direct_paid_30d"
            className="ar-admin-kpi-tile"
            title="Direct paid sign-ups in the rolling 12 months with no trial first."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Direct paid sign-ups
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.revenue_from_direct_annual_net_r12_gbp != null
                ? `£${Math.round(kpis.stripe.revenue_from_direct_annual_net_r12_gbp)}`
                : (kpis?.stripe?.revenue_from_direct_annual_net_all_time_gbp != null
                  ? `£${Math.round(kpis.stripe.revenue_from_direct_annual_net_all_time_gbp)}`
                  : '£0')}
            </div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
            <KpiChips items={moneyChips(
              kpis?.stripe?.revenue_from_direct_annual_net_r12_gbp ?? kpis?.stripe?.revenue_from_direct_annual_net_all_time_gbp,
              kpis?.stripe?.revenue_from_direct_monthly_net_r12_gbp
            )} />
          </Link>
          <Link
            href="/academy/admin/members?filter=net_member_growth_30d"
            className="ar-admin-kpi-tile"
            title="Net change in total members over last 30 days (new members minus churned members)."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Net Member Growth
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value" style={{ 
              color: (kpis?.bi?.netMemberGrowth30d || 0) >= 0 ? 'var(--ar-text)' : '#ef4444' 
            }}>
              {(kpis?.bi?.netMemberGrowth30d || 0) >= 0 ? '+' : ''}{kpis?.bi?.netMemberGrowth30d || 0}
            </div>
            <div className="ar-admin-kpi-period">30 days (new - churned)</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=net_paid_growth_30d"
            className="ar-admin-kpi-tile"
            title="Net change in paid members over last 30 days (new annual + monthly starts minus churn). Annual and monthly chips show starts."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Net paid growth
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value" style={{ 
              color: (kpis?.bi?.netPaidGrowth30d || 0) >= 0 ? 'var(--ar-text)' : '#ef4444' 
            }}>
              {(kpis?.bi?.netPaidGrowth30d || 0) >= 0 ? '+' : ''}{kpis?.bi?.netPaidGrowth30d || 0}
            </div>
            <div className="ar-admin-kpi-period">30 days (new paid − churned)</div>
            <KpiChips items={[
              `Annual ${kpis?.bi?.newAnnualStarts30d ?? 0}`,
              `Monthly ${kpis?.bi?.newMonthlyStarts30d ?? 0}`
            ]} />
          </Link>
          <Link
            href="/academy/admin/members?filter=monthly_churn_90d"
            className="ar-admin-kpi-tile"
            title="Monthly memberships that ended in the last 90 days. Dashboard only — no renewal-soon email is sent to monthly members."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Monthly churn
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">{kpis?.bi?.monthlyChurn30d || 0}</div>
            <div className="ar-admin-kpi-period">Ended (30d)</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=monthly_to_annual"
            className="ar-admin-kpi-tile"
            title="Members who switched from monthly to annual. Count is live from plan history."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Monthly → annual switches
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">{kpis?.bi?.monthlyToAnnualCount || 0}</div>
            <div className="ar-admin-kpi-period">Rolling 12 months</div>
          </Link>
        </div>
        
        {/* Divider */}
        <div style={{ 
          height: '1px', 
          background: 'var(--ar-border)', 
          opacity: 0.3,
          margin: '3px 0'
        }}></div>
        
        {/* Row 4: Risk & Opportunity */}
        <div style={{ marginBottom: '4px' }}>
          <div style={{ 
            fontSize: '11px', 
            fontWeight: 300, 
            color: 'var(--ar-text-muted)', 
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            marginBottom: '6px',
            opacity: 0.9
          }}>
            Risk & Opportunity
          </div>
        </div>
        <div className="ar-admin-kpi-grid">
          <Link
            href="/academy/admin/members?filter=annual_churn_90d"
            className="ar-admin-kpi-tile"
            title="Annual subscriptions with status='canceled' and ended_at within last 90 days. Churn rate = churned / (active at start + churned)."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Annual Churn
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.annualChurnRate90d !== null && kpis?.bi?.annualChurnRate90d !== undefined
                ? `${kpis.bi.annualChurnRate90d}%`
                : '—'}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.annualChurnCount90d || 0} churned (90d)
            </div>
          </Link>
          <Link
            href="/academy/admin/members?filter=at_risk_annual_30d"
            className="ar-admin-kpi-tile"
            title="Paid subscriptions with cancel_at_period_end and a period end in the next 30 days. Annual chip = yearly. Monthly chip = monthly."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Revenue at risk
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.bi?.revenueAtRiskNext30d !== null && kpis?.bi?.revenueAtRiskNext30d !== undefined
                ? `£${Math.round(kpis.bi.revenueAtRiskNext30d)}`
                : '—'}
            </div>
            <div className="ar-admin-kpi-period">
              {kpis?.bi?.atRiskAnnualCount || 0} at-risk (next 30d)
            </div>
            <KpiChips items={moneyChips(
              kpis?.bi?.revenueAtRiskAnnualGbp ?? kpis?.stripe?.revenue_at_risk_annual_gbp,
              kpis?.bi?.revenueAtRiskMonthlyGbp ?? kpis?.stripe?.revenue_at_risk_monthly_gbp
            )} />
          </Link>
          <Link
            href="/academy/admin/members?filter=at_risk_annual_30d"
            className="ar-admin-kpi-tile"
            title="Number of annual subscriptions with cancel_at_period_end=true AND current_period_end within next 30 days. Supporting stat for revenue at risk."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              At-Risk Annual
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">{kpis?.bi?.atRiskAnnualCount || 0}</div>
            <div className="ar-admin-kpi-period">Next 30 days</div>
          </Link>
          <Link
            href="/academy/admin/members?filter=trial_opportunity_all"
            className="ar-admin-kpi-tile"
            title="Potential revenue if all active trials convert. Annual chip = trials × £79. Monthly chip = trials × £8.99/mo."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Trial opportunity
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {kpis?.stripe?.opportunity_revenue_gross_gbp !== null && kpis?.stripe?.opportunity_revenue_gross_gbp !== undefined
                ? `£${Math.round(kpis.stripe.opportunity_revenue_gross_gbp)}`
                : '£0'}
            </div>
            <div className="ar-admin-kpi-period">
              Gross ({kpis?.trials || 0} active trials)
            </div>
            <KpiChips items={[
              `If annual £${Math.round(kpis?.stripe?.opportunity_revenue_gross_gbp || ((kpis?.trials || 0) * 79))}`,
              `If monthly £${Number(kpis?.stripe?.opportunity_revenue_monthly_gbp || ((kpis?.trials || 0) * 8.99)).toFixed(2)}/mo`
            ]} />
          </Link>
          <Link
            href="/academy/admin/members?filter=trial_opportunity_3pct"
            className="ar-admin-kpi-tile"
            title="Realistic potential revenue from trials expiring in next 30 days at 3% conversion rate. Formula: (Trials expiring in next 30d) × 3% × £79 per conversion."
            style={{ cursor: 'pointer' }}
          >
            <div className="ar-admin-kpi-label">
              Trial Opportunity (if 3% convert)
              <span style={{ marginLeft: '6px', fontSize: '12px', opacity: 0.7 }}>ⓘ</span>
            </div>
            <div className="ar-admin-kpi-value">
              {(() => {
                const trialsExpiring = kpis?.trialsExpiring30d || 0;
                const conversionRate = 0.03;
                const pricePerConversion = 79;
                const realisticOpportunity = trialsExpiring * conversionRate * pricePerConversion;
                return `£${Math.round(realisticOpportunity)}`;
              })()}
            </div>
            <div className="ar-admin-kpi-period">
              3% target ({kpis?.trialsExpiring30d || 0} expiring)
            </div>
          </Link>
        </div>
      </div>


      {/* Top Lists */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginTop: '32px' }}>
        <div className="ar-admin-card">
          <h2 className="ar-admin-card-title">Top 20 Modules by Opens (30d)</h2>
          <TopModulesList refreshTrigger={refreshTrigger} />
        </div>
        <div className="ar-admin-card">
          <h2 className="ar-admin-card-title">Most Active Members (30d)</h2>
          <TopMembersList refreshTrigger={refreshTrigger} />
        </div>
      </div>
    </div>
  );
}

function TopModulesList({ refreshTrigger }) {
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchModules();
  }, [refreshTrigger]);

  async function fetchModules() {
    setLoading(true);
    try {
      const res = await adminFetch('/api/admin/top-modules?limit=20&period=30d');
      if (!res.ok) {
        setModules([]);
        return;
      }
      const data = await res.json();
      setModules(asArray(data));
    } catch (err) {
      console.error('Failed to fetch top modules:', err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="ar-admin-loading" role="status">
        <span className="ar-admin-load-spin" aria-hidden="true" />
        Loading...
      </div>
    );
  }
  if (modules.length === 0) return <div className="ar-admin-empty">No data available</div>;

  return (
    <SortableTable
      columns={[
        {
          key: 'module',
          label: 'Module',
          sortValue: (m) => m.title || m.path || '',
          render: (m) => m.title || m.path,
        },
        { key: 'opens', label: 'Opens', sortValue: (m) => m.opens ?? 0 },
        { key: 'unique_openers', label: 'Unique', sortValue: (m) => m.unique_openers ?? 0 },
      ]}
      rows={modules}
      rowKey={(m, i) => m.path || i}
      defaultSort="opens"
      defaultDir="desc"
    />
  );
}

function VersionBadge() {
  const [version, setVersion] = useState('dev');
  const [buildDate, setBuildDate] = useState('');

  useEffect(() => {
    // Fetch version from API endpoint (Vercel env vars are server-side only)
    adminFetch('/api/admin/version')
      .then(res => res.json())
      .then(data => {
        if (data.version && data.version !== 'dev') {
          setVersion(data.version.substring(0, 7));
        }
      })
      .catch(() => {
        // Fallback: try client-side env var (set at build time)
        const envVersion = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
        if (envVersion) {
          setVersion(envVersion.substring(0, 7));
        }
      });
    
    // Set build date
    const now = new Date();
    setBuildDate(now.toLocaleDateString() + ' ' + now.toLocaleTimeString());
  }, []);

  return (
      <div style={{
      position: 'fixed',
      top: '16px',
      left: '16px',
      background: 'var(--ar-card)',
      border: '1px solid var(--ar-border)',
      borderRadius: '8px',
      padding: '12px 16px',
      fontSize: '14px',
      color: 'var(--ar-text-muted)',
      fontFamily: 'monospace',
      zIndex: 100,
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
      cursor: 'default'
    }}>
      <div>Version: <span style={{ color: 'var(--ar-orange)', fontWeight: 600 }}>{version}</span></div>
      <div style={{ fontSize: '12px', marginTop: '4px', opacity: 0.7 }}>
        {buildDate}
      </div>
    </div>
  );
}

function TopMembersList({ refreshTrigger }) {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sortColumn, setSortColumn] = useState(null);
  const [sortDirection, setSortDirection] = useState('desc'); // 'asc' or 'desc'

  useEffect(() => {
    fetchMembers();
  }, [refreshTrigger]);

  async function fetchMembers() {
    setLoading(true);
    try {
      const res = await adminFetch('/api/admin/top-members?limit=20&period=30d');
      if (!res.ok) {
        setMembers([]);
        return;
      }
      const data = await res.json();
      setMembers(asArray(data));
    } catch (err) {
      console.error('Failed to fetch top members:', err);
    } finally {
      setLoading(false);
    }
  }

  function handleSort(column) {
    if (sortColumn === column) {
      // Toggle direction if clicking the same column
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      // Set new column and default to descending
      setSortColumn(column);
      setSortDirection('desc');
    }
  }

  function getSortedMembers() {
    const list = asArray(members);
    if (!sortColumn) return list;

    const sorted = [...list].sort((a, b) => {
      let aVal, bVal;

      switch (sortColumn) {
        case 'email':
          aVal = (a.name || a.email || a.member_id || 'Unknown').toLowerCase();
          bVal = (b.name || b.email || b.member_id || 'Unknown').toLowerCase();
          break;
        case 'login_days_30d':
          aVal = a.login_days_30d || 0;
          bVal = b.login_days_30d || 0;
          break;
        case 'login_days_alltime':
          aVal = a.login_days_alltime || 0;
          bVal = b.login_days_alltime || 0;
          break;
        case 'last_login':
          aVal = a.last_login ? new Date(a.last_login).getTime() : 0;
          bVal = b.last_login ? new Date(b.last_login).getTime() : 0;
          break;
        case 'event_count':
          aVal = a.event_count || 0;
          bVal = b.event_count || 0;
          break;
        case 'module_opens':
          aVal = a.module_opens || 0;
          bVal = b.module_opens || 0;
          break;
        case 'questions_asked':
          aVal = a.questions_asked || 0;
          bVal = b.questions_asked || 0;
          break;
        default:
          return 0;
      }

      if (typeof aVal === 'string') {
        return sortDirection === 'asc' 
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      } else {
        return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
      }
    });

    return sorted;
  }

  function SortIcon({ column }) {
    if (sortColumn !== column) {
      return (
        <span style={{ 
          marginLeft: '6px', 
          opacity: 0.3,
          fontSize: '12px',
          display: 'inline-block',
          width: '12px'
        }}>↕</span>
      );
    }
    return (
      <span style={{ 
        marginLeft: '6px', 
        fontSize: '12px',
        color: 'var(--ar-orange)',
        display: 'inline-block',
        width: '12px'
      }}>
        {sortDirection === 'asc' ? '↑' : '↓'}
      </span>
    );
  }

  if (loading) {
    return (
      <div className="ar-admin-loading" role="status">
        <span className="ar-admin-load-spin" aria-hidden="true" />
        Loading...
      </div>
    );
  }
  if (asArray(members).length === 0) return <div className="ar-admin-empty">No data available</div>;

  function formatDate(dateString) {
    if (!dateString) return 'Never';
    try {
      const date = new Date(dateString);
      const now = new Date();
      const diffMs = now - date;
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      
      if (diffDays === 0) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 7) return `${diffDays} days ago`;
      if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
      
      return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return 'Invalid date';
    }
  }

  const sortedMembers = getSortedMembers();

  return (
    <table className="ar-admin-table">
      <thead>
        <tr>
          <th 
            onClick={() => handleSort('email')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Member <SortIcon column="email" />
          </th>
          <th style={{ userSelect: 'none' }}>Badge level</th>
          <th 
            onClick={() => handleSort('login_days_30d')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Login Days (30d) <SortIcon column="login_days_30d" />
          </th>
          <th 
            onClick={() => handleSort('login_days_alltime')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Login Days (All-time) <SortIcon column="login_days_alltime" />
          </th>
          <th 
            onClick={() => handleSort('last_login')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Last Login <SortIcon column="last_login" />
          </th>
          <th 
            onClick={() => handleSort('event_count')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Events <SortIcon column="event_count" />
          </th>
          <th 
            onClick={() => handleSort('module_opens')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Modules <SortIcon column="module_opens" />
          </th>
          <th 
            onClick={() => handleSort('questions_asked')}
            style={{ cursor: 'pointer', userSelect: 'none' }}
          >
            Questions <SortIcon column="questions_asked" />
          </th>
        </tr>
      </thead>
      <tbody>
        {sortedMembers.map((member, idx) => (
          <tr key={idx}>
            <td>{member.name || member.email || member.member_id || 'Unknown'}</td>
            <td><BadgeLevelCell member={member} compact /></td>
            <td>{member.login_days_30d || 0}</td>
            <td>{member.login_days_alltime || 0}</td>
            <td>{formatDate(member.last_login)}</td>
            <td>{member.event_count}</td>
            <td>{member.module_opens}</td>
            <td>{member.questions_asked || 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
