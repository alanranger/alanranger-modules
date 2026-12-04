// /pages/academy/admin/members/[id].js
// Member detail page with header card, engagement tiles, and activity stream

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AdminTabs from '../../../../components/admin/AdminTabs';
import BadgeLevelCell from '../../../../components/admin/BadgeLevelCell';
import SortableTable from '../../../../components/admin/SortableTable';
import { adminFetch } from '../../../../lib/photo-critique/client-session';
import { ukDate, intentionTag, feedbackMeta, verdictMeta } from '../../../../lib/photo-critique/critique-ui';

/** Order critiques as first version → its re-edits (re-edit of a re-edit nests too). */
function groupCritiques(list) {
  const items = Array.isArray(list) ? list : [];
  const byId = new Map(items.map((c) => [c.id, c]));
  const childrenOf = new Map();
  for (const c of items) {
    const pid = c.parent_critique_id && byId.has(c.parent_critique_id) ? c.parent_critique_id : null;
    if (!pid) continue;
    if (!childrenOf.has(pid)) childrenOf.set(pid, []);
    childrenOf.get(pid).push(c);
  }
  const roots = items
    .filter((c) => !(c.parent_critique_id && byId.has(c.parent_critique_id)))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const out = [];
  const walk = (c, depth) => {
    out.push({ ...c, depth });
    (childrenOf.get(c.id) || [])
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .forEach((kid) => walk(kid, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

function GroupedCritiqueTable({ rows }) {
  const tag = (meta) => (
    <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: `1px solid ${meta.border}`, color: meta.color }}>{meta.label}</span>
  );
  return (
    <table className="ar-admin-table" style={{ width: '100%' }}>
      <thead><tr><th>Date</th><th>Photo</th><th>Title</th><th>Route</th><th>Feedback</th><th>Your review</th></tr></thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.id}>
            <td>{ukDate(c.created_at)}</td>
            <td>{c.thumb_url ? <img src={c.thumb_url} alt="" style={{ width: 72, height: 48, objectFit: 'contain', background: '#000', borderRadius: 4, display: 'block' }} /> : '—'}</td>
            <td style={{ paddingLeft: c.depth ? 18 + c.depth * 14 : undefined }}>
              {c.depth ? <span style={{ color: 'var(--ar-text-muted)' }}>↳ </span> : null}
              <Link href={`/academy/admin/critiques/${c.id}`}>{c.title || '(untitled)'}</Link>
              {c.depth ? tag({ color: '#93c5fd', border: '#1e3a8a', label: 'RE-EDIT' }) : null}
              {!c.depth && c.replaces_critique_id ? tag({ color: '#d1d5db', border: '#4b5563', label: 'RE-RUN' }) : null}
            </td>
            <td>{intentionTag(c.route, c.intention_source)}</td>
            <td>{tag(feedbackMeta(c.member_feedback))}</td>
            <td>{tag(verdictMeta(c.verdict, c.reviewed))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PhotoCritiquesSection({ data }) {
  if (!data) return null;
  const tag = (meta) => (
    <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 5, border: `1px solid ${meta.border}`, color: meta.color }}>{meta.label}</span>
  );
  const grouped = groupCritiques(data.critiques);
  const hasReedits = grouped.some((c) => c.depth > 0);
  return (
    <div className="ar-admin-card" style={{ marginBottom: '24px' }}>
      <h2 className="ar-admin-card-title">
        Photo critiques{' '}
        {data.is_test ? tag({ color: '#93c5fd', border: '#1e3a8a', label: 'TEST ACCOUNT' }) : null}
      </h2>
      <div className="ar-admin-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}><div className="ar-admin-kpi-label">Credit balance</div><div className="ar-admin-kpi-value">{data.unlimited ? '∞' : (data.balance ?? '—')}</div></div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}><div className="ar-admin-kpi-label">Monthly allowance</div><div className="ar-admin-kpi-value">{data.unlimited ? '∞' : (data.allowance ?? '—')}</div></div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}><div className="ar-admin-kpi-label">Used this month</div><div className="ar-admin-kpi-value">{data.used_this_month ?? 0}</div></div>
      </div>
      {(data.critiques || []).length === 0 ? (
        <div style={{ padding: '16px', color: 'var(--ar-text-muted)' }}>No critiques yet</div>
      ) : hasReedits ? (
        <GroupedCritiqueTable rows={grouped} />
      ) : (
        <SortableTable
          columns={[
            { key: 'created_at', label: 'Date', sortValue: (c) => c.created_at, render: (c) => ukDate(c.created_at) },
            { key: 'photo', label: 'Photo', sortValue: () => 0, render: (c) => (c.thumb_url ? <img src={c.thumb_url} alt="" style={{ width: 72, height: 48, objectFit: 'contain', background: '#000', borderRadius: 4, display: 'block' }} /> : '—') },
            { key: 'title', label: 'Title', sortValue: (c) => c.title || '', render: (c) => <span><Link href={`/academy/admin/critiques/${c.id}`}>{c.title || '(untitled)'}</Link>{c.replaces_critique_id ? ` ` : ''}{c.replaces_critique_id ? tag({ color: '#d1d5db', border: '#4b5563', label: 'RE-RUN' }) : null}</span> },
            { key: 'route', label: 'Route', sortValue: (c) => intentionTag(c.route, c.intention_source), render: (c) => intentionTag(c.route, c.intention_source) },
            { key: 'feedback', label: 'Feedback', sortValue: (c) => feedbackMeta(c.member_feedback).label, render: (c) => tag(feedbackMeta(c.member_feedback)) },
            { key: 'verdict', label: 'Your review', sortValue: (c) => verdictMeta(c.verdict, c.reviewed).label, render: (c) => tag(verdictMeta(c.verdict, c.reviewed)) }
          ]}
          rows={data.critiques}
          rowKey={(c) => c.id}
          defaultSort="created_at"
          defaultDir="desc"
          className="ar-admin-table"
          wrapperStyle={{ overflowX: 'auto' }}
        />
      )}
    </div>
  );
}

export default function MemberDetail() {
  const router = useRouter();
  const { id } = router.query;
  const [member, setMember] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activityPage, setActivityPage] = useState(1);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (id) {
      fetchMember();
    }
  }, [id, activityPage]);

  async function fetchMember() {
    setLoading(true);
    try {
      const res = await adminFetch(`/api/admin/members/${id}?activity_page=${activityPage}&activity_limit=20`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setMember(data);
    } catch (error) {
      console.error('Failed to fetch member:', error);
    } finally {
      setLoading(false);
    }
  }

  async function removeFromSupabase() {
    if (!member || !id) return;
    const ok = window.confirm(
      'Remove this person from Supabase only?\n\n' +
        'This deletes: member cache row, academy events, exam results, plan/trial/annual history rows for this Memberstack ID.\n\n' +
        'It does NOT delete the Memberstack account or change Stripe. Do that in Memberstack/Stripe first if needed.\n\n' +
        'Continue?'
    );
    if (!ok) return;

    const typed = window.prompt(`Type this email exactly to confirm:\n${member.email || ''}`);
    if (typed !== (member.email || '')) {
      if (typed != null) window.alert('Email did not match. Nothing was deleted.');
      return;
    }

    setDeleting(true);
    try {
      const res = await adminFetch(`/api/admin/members/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        window.alert(
          data.error ||
            'Admin access denied. Ensure you are listed in ADMIN_EMAILS (or Admin plan), or call this API with x-ar-analytics-key from a trusted server.'
        );
        return;
      }
      if (!res.ok) {
        window.alert(data.error || `Request failed (${res.status})`);
        return;
      }
      window.alert(data.message || 'Removed from Supabase.');
      router.push('/academy/admin/members');
    } catch (e) {
      console.error(e);
      window.alert(e.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  function formatDate(dateString) {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  if (loading) {
    return (
      <div className="ar-admin-container">
        <div className="ar-admin-loading">Loading member details...</div>
      </div>
    );
  }

  if (!member) {
    return (
      <div className="ar-admin-container">
        <div className="ar-admin-card">
          <h2>Member not found</h2>
          <Link href="/academy/admin/members">← Back to Members</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="ar-admin-container">
      <AdminTabs />

      {/* Back Button */}
      <div style={{ marginBottom: '24px' }}>
        <Link href="/academy/admin/members" style={{
          color: 'var(--ar-text-muted)',
          textDecoration: 'none',
          fontSize: '14px'
        }}>
          ← Back to Members
        </Link>
      </div>

      {/* Header Card */}
      <div className="ar-admin-card" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Name</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--ar-text)' }}>
              {member.name || '—'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Email</div>
            <div style={{ fontSize: '14px', color: 'var(--ar-text)' }}>{member.email || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Member ID</div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', fontFamily: 'monospace' }}>
              {member.member_id}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Badge level</div>
            <BadgeLevelCell member={member} />
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Plan</div>
            <div style={{ fontSize: '14px', color: 'var(--ar-text)' }}>
              {member.plan_name} {member.plan_type && `(${member.plan_type})`}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Status</div>
            <span style={{
              padding: '4px 8px',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 600,
              background: member.status === 'active' ? 'rgba(34, 197, 94, 0.2)' : 
                         member.status === 'trialing' ? 'rgba(251, 191, 36, 0.2)' : 
                         'rgba(239, 68, 68, 0.2)',
              color: member.status === 'active' ? '#22c55e' : 
                     member.status === 'trialing' ? '#fbbf24' : '#ef4444'
            }}>
              {member.status}
            </span>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Signed Up</div>
            <div style={{ fontSize: '13px', color: 'var(--ar-text)' }}>{formatDate(member.signed_up)}</div>
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Last Seen</div>
            <div style={{ fontSize: '13px', color: 'var(--ar-text)' }}>{formatDate(member.last_seen)}</div>
          </div>
          {member.photography_style && (
            <div style={{ gridColumn: 'span 2' }}>
              <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginBottom: '4px' }}>Photography Style</div>
              <div style={{ fontSize: '14px', color: 'var(--ar-text)', marginBottom: '4px' }}>
                <strong style={{ color: 'var(--ar-orange)' }}>
                  {member.photography_style_percentage ? `${member.photography_style_percentage}% ` : ''}
                  {member.photography_style}
                </strong>
              </div>
              {member.photography_style_other_interests && (
                <div style={{ fontSize: '12px', color: 'var(--ar-text-muted)', marginTop: '4px' }}>
                  {member.photography_style_other_interests.split(',').map((interest, idx) => {
                    const trimmed = interest.trim();
                    // Filter out 0% interests
                    if (trimmed.includes(': 0%')) return null;
                    return (
                      <div key={idx} style={{ marginBottom: '2px' }}>
                        {trimmed}
                      </div>
                    );
                  }).filter(Boolean)}
                </div>
              )}
            </div>
          )}
        </div>
        <div
          style={{
            marginTop: '16px',
            paddingTop: '16px',
            borderTop: '1px solid var(--ar-border)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--ar-text-muted)', maxWidth: '520px' }}>
            <strong style={{ color: 'var(--ar-text)' }}>Supabase only:</strong> clearing cache and analytics
            rows does not remove Memberstack login. Use Memberstack (and Stripe if applicable) to fully
            close an account, then use this if you need a clean trial email or admin stats.
          </p>
          <button
            type="button"
            onClick={removeFromSupabase}
            disabled={deleting}
            style={{
              padding: '10px 18px',
              fontSize: '13px',
              fontWeight: 700,
              borderRadius: '8px',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              background: 'rgba(239, 68, 68, 0.12)',
              color: '#f87171',
              cursor: deleting ? 'wait' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {deleting ? 'Removing…' : 'Remove from Supabase…'}
          </button>
        </div>
      </div>

      {/* Engagement Tiles */}
      <div className="ar-admin-kpi-grid" style={{ marginBottom: '24px' }}>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Modules Opened</div>
          <div className="ar-admin-kpi-value">{member.engagement?.modules_opened_unique || 0}</div>
          <div className="ar-admin-kpi-period">Unique</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Total Opens</div>
          <div className="ar-admin-kpi-value">{member.engagement?.modules_opened_total || 0}</div>
          <div className="ar-admin-kpi-period">All time</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Exam Attempts</div>
          <div className="ar-admin-kpi-value">{member.engagement?.exams?.attempts || 0}</div>
          <div className="ar-admin-kpi-period">Total</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Exams Passed</div>
          <div className="ar-admin-kpi-value">{member.engagement?.exams?.passed || 0}</div>
          <div className="ar-admin-kpi-period">Pass rate: {member.engagement?.exams?.pass_rate || 0}%</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Bookmarks</div>
          <div className="ar-admin-kpi-value">{member.engagement?.bookmarks_count || 0}</div>
          <div className="ar-admin-kpi-period">Saved</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">Applied Learning</div>
          <div className="ar-admin-kpi-value">{member.engagement?.applied_learning_opened_count || 0}</div>
          <div className="ar-admin-kpi-period">Opened</div>
        </div>
        <div className="ar-admin-kpi-tile" style={{ cursor: 'default' }}>
          <div className="ar-admin-kpi-label">RPS Accreditation</div>
          <div className="ar-admin-kpi-value">{member.engagement?.rps_opened_count || 0}</div>
          <div className="ar-admin-kpi-period">Opened</div>
        </div>
      </div>

      {/* Most Opened Modules */}
      {member.engagement?.most_opened_modules && member.engagement.most_opened_modules.length > 0 && (
        <div className="ar-admin-card" style={{ marginBottom: '24px' }}>
          <h2 className="ar-admin-card-title">Most Opened Modules</h2>
          <SortableTable
            columns={[
              {
                key: 'module',
                label: 'Module',
                sortValue: (m) => m.title || m.path || '',
                render: (m) => m.title || m.path,
              },
              { key: 'category', label: 'Category', sortValue: (m) => m.category || '' },
              {
                key: 'count',
                label: 'Opens',
                sortValue: (m) => m.count ?? 0,
                render: (m) => <span style={{ color: 'var(--ar-orange)', fontWeight: 600 }}>{m.count}</span>,
              },
              {
                key: 'last_opened',
                label: 'Last Opened',
                sortValue: (m) => m.last_opened || '',
                render: (m) => formatDate(m.last_opened),
              },
            ]}
            rows={member.engagement.most_opened_modules}
            rowKey={(m, i) => m.path || m.title || i}
            defaultSort="count"
            defaultDir="desc"
            className="ar-admin-table"
            wrapperStyle={{ overflowX: 'auto' }}
          />
        </div>
      )}

      {/* Photo critiques */}
      <PhotoCritiquesSection data={member.photo_critiques} />

      {/* Recent Activity */}
      <div className="ar-admin-card">
        <h2 className="ar-admin-card-title">Recent Activity</h2>
        {member.recent_activity && member.recent_activity.length > 0 ? (
          <>
            <SortableTable
              columns={[
                {
                  key: 'created_at',
                  label: 'Time',
                  sortValue: (a) => a.created_at || '',
                  render: (a) => formatDate(a.created_at),
                },
                { key: 'event_type', label: 'Event', sortValue: (a) => a.event_type || '' },
                {
                  key: 'path',
                  label: 'Path',
                  sortValue: (a) => a.path || '',
                  render: (a) => (
                    <span style={{ fontFamily: 'monospace', fontSize: '13px' }}>{a.path || '—'}</span>
                  ),
                },
                { key: 'title', label: 'Title', sortValue: (a) => a.title || '' },
              ]}
              rows={member.recent_activity}
              rowKey={(a, i) => `${a.created_at}-${i}`}
              defaultSort="created_at"
              defaultDir="desc"
              className="ar-admin-table"
              wrapperStyle={{ overflowX: 'auto' }}
            />
            {member.activity_pagination && member.activity_pagination.totalPages > 1 && (
              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'center', gap: '8px' }}>
                <button
                  onClick={() => setActivityPage(activityPage - 1)}
                  disabled={activityPage === 1}
                  className="ar-admin-btn-secondary"
                >
                  Previous
                </button>
                <span style={{ padding: '8px 16px', color: 'var(--ar-text-muted)' }}>
                  Page {activityPage} of {member.activity_pagination.totalPages}
                </span>
                <button
                  onClick={() => setActivityPage(activityPage + 1)}
                  disabled={activityPage >= member.activity_pagination.totalPages}
                  className="ar-admin-btn-secondary"
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ar-text-muted)' }}>
            No recent activity
          </div>
        )}
      </div>
    </div>
  );
}
