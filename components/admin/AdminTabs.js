import Link from 'next/link';
import { useRouter } from 'next/router';
import { ADMIN_TABS } from '../../lib/photo-critique/admin-tabs';

/** Active match: Overview exact; others prefix (so /members/[id] highlights Members). */
function tabIsActive(href, pathname) {
  if (href === '/academy/admin') return pathname === '/academy/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Shared admin tab bar — styles copied from /academy/admin (index) active/inactive pills.
 */
export default function AdminTabs() {
  const router = useRouter();
  const pathname = router.pathname || '';

  return (
    <div style={{
      display: 'flex',
      gap: '8px',
      marginBottom: '20px',
      borderBottom: '1px solid var(--ar-border)',
      paddingBottom: '10px',
      flexWrap: 'wrap',
    }}>
      {ADMIN_TABS.map((tab) => {
        const isActive = tabIsActive(tab.href, pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            style={{
              padding: '8px 16px',
              background: isActive ? 'var(--ar-card)' : 'transparent',
              border: isActive ? '1px solid var(--ar-border)' : '1px solid transparent',
              borderRadius: '6px',
              color: isActive ? 'var(--ar-text)' : 'var(--ar-text-muted)',
              textDecoration: 'none',
              fontWeight: isActive ? 600 : 500,
              fontSize: '14px',
            }}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
