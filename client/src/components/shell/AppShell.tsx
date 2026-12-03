import { startTransition, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BookOpen,
  Clock,
  Database,
  GitBranch,
  LogOut,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';

import { databasesApi } from '@/api/databases';
import { tenancyApi } from '@/api/tenancy';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { clearToken } from '@/lib/auth';
import { statusClass } from '@/lib/format';
import { getEffectiveAccessLevel, grantTone } from '@/lib/grants';
import { useSessionStore } from '@/store/session';

const navItems = [
  { to: '/workbench', label: 'Workbench', icon: TerminalSquare },
  { to: '/databases', label: 'Databases', icon: Database },
  { to: '/catalog', label: 'Catalog', icon: BookOpen },
  { to: '/workflow', label: 'Workflow', icon: GitBranch },
  { to: '/reports', label: 'Reports', icon: Clock },
  { to: '/governance', label: 'Governance', icon: ShieldCheck },
];

const pageTitles: Record<string, { title: string; subtitle: string }> = {
  '/workbench': {
    title: 'Workbench',
    subtitle: 'Generate, inspect, and run SQL with AST validation and column masking',
  },
  '/databases': {
    title: 'Databases',
    subtitle: 'Manage connectors, per-database access grants, and MCP keys',
  },
  '/catalog': {
    title: 'Catalog',
    subtitle: 'Published tables, business glossary, and certified SQL metrics',
  },
  '/workflow': {
    title: 'Workflow',
    subtitle: 'Reusable queries, peer review, and governed replay',
  },
  '/reports': {
    title: 'Reports',
    subtitle: 'Scheduled query delivery bound to workspace connectors',
  },
  '/governance': {
    title: 'Governance',
    subtitle: 'AST policies, PII masking rules, approvals, and SHA-256 audit vault',
  },
};

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M2.5 4.25L5.75 7L2.5 9.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7.5 9.75H11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const currentUser = useSessionStore((state) => state.currentUser);
  const memberships = useSessionStore((state) => state.memberships);
  const activeDatabaseId = useSessionStore((state) => state.activeDatabaseId);
  const setSessionToken = useSessionStore((state) => state.setSessionToken);
  const setActiveDatabaseId = useSessionStore((state) => state.setActiveDatabaseId);
  const resetSession = useSessionStore((state) => state.resetSession);

  const workspaceId = currentUser?.workspace_id ?? null;

  const databasesQuery = useQuery({
    queryKey: ['databases', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: async () => (await databasesApi.list()).data,
  });

  const databases = useMemo(() => databasesQuery.data ?? [], [databasesQuery.data]);
  const activeDatabase = databases.find((database) => database.id === activeDatabaseId) ?? null;

  useEffect(() => {
    if (!databases.length) {
      setActiveDatabaseId(null);
      return;
    }

    const stillExists = databases.some((database) => database.id === activeDatabaseId);
    if (!activeDatabaseId || !stillExists) {
      setActiveDatabaseId(databases[0].id);
    }
  }, [activeDatabaseId, databases, setActiveDatabaseId]);

  const workspaceMutation = useMutation({
    mutationFn: async (nextWorkspaceId: number) => (await tenancyApi.switchWorkspace(nextWorkspaceId)).data,
    onSuccess: async (data) => {
      setSessionToken(data.access_token);
      startTransition(() => {
        setActiveDatabaseId(null);
      });
      await queryClient.invalidateQueries();
      toast.success('Workspace switched');
    },
    onError: () => {
      toast.error('Workspace switch failed');
    },
  });

  const logout = () => {
    clearToken();
    resetSession();
    queryClient.clear();
    navigate('/login');
  };

  const currentPage = pageTitles[location.pathname] ?? pageTitles['/workbench'];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <BrandMark />
          <span className="brand-name">SpeakQL</span>
        </div>

        <div className="sidebar-label">Navigation</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              <span className="nav-link-main">
                <span className="icon-box">
                  <Icon size={16} strokeWidth={1.5} />
                </span>
                <span>{label}</span>
              </span>
              {to === '/workbench' && activeDatabase ? (
                <Badge className={grantTone(getEffectiveAccessLevel(activeDatabase, currentUser))}>
                  {getEffectiveAccessLevel(activeDatabase, currentUser)}
                </Badge>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-label">Databases</div>
        <div className="database-list">
          {databasesQuery.isLoading ? (
            <div className="actor-meta" style={{ padding: '8px' }}>Loading connectors</div>
          ) : databases.length ? (
            databases.map((database) => {
              const level = getEffectiveAccessLevel(database, currentUser);
              return (
                <button
                  key={database.id}
                  className={`database-item ${database.id === activeDatabaseId ? 'active' : ''}`}
                  onClick={() => setActiveDatabaseId(database.id)}
                  type="button"
                >
                  <span className="database-item-top">
                    <span className="database-item-name">
                      <span className={`status-dot ${statusClass(database.connection_status)}`} />
                      <span>{database.name ?? database.db_name}</span>
                    </span>
                    <Badge className={grantTone(level)}>{level ?? 'none'}</Badge>
                  </span>
                  <span className="database-item-meta">
                    <span>{database.host ?? 'localhost'}</span>
                  </span>
                </button>
              );
            })
          ) : (
            <EmptyState
              title="No databases"
              copy="Ask a workspace admin to grant connector access"
            />
          )}
        </div>

        <div className="sidebar-footer">
          <div className="actor-row">
            <div>
              <div className="actor-name">{currentUser?.username ?? 'Unknown'}</div>
              <div className="actor-meta">
                {currentUser?.workspace_name ?? `Workspace ${currentUser?.workspace_id ?? '-'}`}
              </div>
            </div>
            <Badge>{currentUser?.role ?? 'member'}</Badge>
          </div>
          <Button tone="ghost" size="sm" onClick={logout} style={{ justifyContent: 'flex-start' }}>
            <span className="icon-box">
              <LogOut size={16} strokeWidth={1.5} />
            </span>
            <span>Log out</span>
          </Button>
        </div>
      </aside>

      <main className="main">
        <div className="main-inner page-enter" key={location.pathname}>
          <header className="topbar">
            <div className="topbar-title-group">
              <h1 className="page-title">{currentPage.title}</h1>
              <p className="page-subtitle">{currentPage.subtitle}</p>
            </div>

            <div className="topbar-right">
              <select
                aria-label="Active workspace"
                className="select workspace-switcher"
                value={currentUser?.workspace_id ?? ''}
                onChange={(event) => {
                  const nextWorkspaceId = Number(event.target.value);
                  if (nextWorkspaceId && nextWorkspaceId !== currentUser?.workspace_id) {
                    workspaceMutation.mutate(nextWorkspaceId);
                  }
                }}
                disabled={workspaceMutation.isPending}
              >
                {memberships.map((membership) => (
                  <option key={membership.id} value={membership.workspace_id}>
                    Workspace {membership.workspace_id} ({membership.role})
                  </option>
                ))}
              </select>
              <span className="role-meta">{currentUser?.role ?? 'unresolved'}</span>
            </div>
          </header>

          {children}
        </div>
      </main>
    </div>
  );
}
