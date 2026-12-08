import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ScanSearch,
  FileSpreadsheet,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Plus,
  Video,
  Package,
  Box,
  ArrowLeft,
  Home,
  LogIn,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

interface LayoutProps {
  children: React.ReactNode;
}

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Route needs a session; clicking while logged out sends the user to /login with `from` state. */
  requiresAuth?: boolean;
}

/** Public / pre-login links — always visible in the sidebar. */
const PUBLIC_NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/products', label: 'Product', icon: Package, requiresAuth: true },
  { to: '/analysis', label: '3D Analyzer', icon: Box, requiresAuth: true },
  { to: '/compare-and-detect', label: 'Compare and Detect', icon: ScanSearch, requiresAuth: true },
];

/** Protected / post-login links — only rendered when a session exists. */
const PROTECTED_NAV: NavItem[] = [
  { to: '/defect-hunter', label: 'Defect Hunter', icon: Video },
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/reports', label: 'Industry Report', icon: FileSpreadsheet },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Home',
  '/products': 'Product',
  '/analysis': '3D Analyzer',
  '/compare-and-detect': 'Compare and Detect',
  '/inspect': 'Compare and Detect',
  '/defect-hunter': 'Defect Hunter',
  '/dashboard': 'Dashboard',
  '/reports': 'Industry Report',
  '/industry-report': 'Industry Report',
  '/login': 'Login',
  '/signup': 'Create Account',
};

const SIDEBAR_STORAGE_KEY = 'defectvision_sidebar_collapsed';

export function Layout({ children }: LayoutProps) {
  const { user, isAuthenticated, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState<'top' | 'sidebar' | 'mobile' | null>(null);
  const topProfileRef = useRef<HTMLDivElement>(null);
  const sidebarProfileRef = useRef<HTMLDivElement>(null);
  const mobileProfileRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      /* storage unavailable — the in-memory state still works */
    }
  }, [collapsed]);

  useEffect(() => {
    setProfileMenuOpen(null);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const refs = [topProfileRef.current, sidebarProfileRef.current, mobileProfileRef.current];
      if (!refs.some((el) => el && el.contains(target))) {
        setProfileMenuOpen(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileMenuOpen(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const pageTitle =
    ROUTE_TITLES[location.pathname] ||
    (location.pathname.startsWith('/reports/') ? 'Report Dossier' : 'Workspace');
  const isHome = location.pathname === '/';
  const horizontalNavItems = isAuthenticated
    ? [...PUBLIC_NAV, ...PROTECTED_NAV]
    : PUBLIC_NAV;

  const handleNavClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    item: NavItem,
  ) => {
    setMobileNavOpen(false);
    if (item.requiresAuth && !isAuthenticated) {
      event.preventDefault();
      // Central guard: remember where the user wanted to go, ask for login only once.
      navigate('/login', { state: { from: item.to } });
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      setProfileMenuOpen(null);
      setMobileNavOpen(false);
      navigate('/');
    }
  };

  const navLinkClasses = (isActive: boolean, isCollapsed: boolean) =>
    `group relative flex items-center ${
      isCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
    } py-2.5 rounded-lg text-[13px] font-medium border transition-all duration-200 whitespace-nowrap ${
      isActive
        ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent-gold)] border-[var(--border-color)] shadow-xs'
        : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]/70'
    }`;

  const renderSection = (
    heading: string,
    items: NavItem[],
    isCollapsed: boolean,
  ) => (
    <div className="space-y-1">
      {isCollapsed ? (
        <div className="mx-2 my-2 border-t border-[var(--border-color)]" />
      ) : (
        <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]/80">
          {heading}
        </div>
      )}
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={isCollapsed ? item.label : undefined}
            onClick={(event) => handleNavClick(event, item)}
            className={({ isActive }) => navLinkClasses(isActive, isCollapsed)}
          >
            {({ isActive }) => (
              <>
                {isActive && !isCollapsed && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-0.5 rounded-full bg-[var(--accent-gold)]" />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        );
      })}
    </div>
  );

  const renderProfilePopover = (placement: 'top' | 'sidebar') => {
    if (!user) return null;
    const roleLabel = (user.department || user.role).replace('_', ' ');
    return (
      <div
        role="menu"
        aria-label="User profile menu"
        className={`absolute z-50 w-56 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95 backdrop-blur-md p-2 shadow-[0_18px_48px_-12px_rgba(20,25,35,0.22)] dark:shadow-[0_18px_48px_-12px_rgba(0,0,0,0.75)] ${
          placement === 'top' ? 'right-0 top-full mt-2' : 'left-0 bottom-full mb-2'
        }`}
      >
        <div className="px-2.5 py-2">
          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
            {user.name}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] truncate capitalize">
            {roleLabel}
          </div>
        </div>
        <div className="my-1 border-t border-[var(--border-color)]" />
        <button
          type="button"
          role="menuitem"
          onClick={() => void handleLogout()}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[#E11D48] dark:hover:text-[#FB7185] hover:bg-[var(--bg-surface-elevated)] transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    );
  };

  const renderFooter = (isCollapsed: boolean, variant: 'sidebar' | 'mobile' = 'sidebar') => {
    const isOpen = profileMenuOpen === variant;
    return (
      <div className="p-3 border-t border-[var(--border-color)] shrink-0">
        {isAuthenticated && user ? (
          <div
            ref={variant === 'sidebar' ? sidebarProfileRef : mobileProfileRef}
            className="relative flex items-center justify-center"
          >
            <button
              type="button"
              onClick={() => setProfileMenuOpen((prev) => (prev === variant ? null : variant))}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-label="Open profile menu"
              title={user.name}
              className="relative inline-flex items-center justify-center w-10 h-10 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer"
            >
              <img
                src={user.avatarUrl || '/src/assets/images/avatar_qa_engineer_1794726490951.jpg'}
                alt={user.name || 'Inspector'}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover"
              />
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#10B981] border-2 border-[var(--bg-surface)]" />
            </button>
            {isOpen && renderProfilePopover('sidebar')}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              navigate('/login');
            }}
            title={isCollapsed ? 'Login' : undefined}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            {!isCollapsed && <span>Login</span>}
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      className="min-h-screen flex transition-colors duration-200 bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      {/* Desktop sidebar (Home uses the horizontal navigation bar below instead). */}
      {!isHome && (
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--border-color)] bg-[var(--bg-surface)] z-30 transition-[width] duration-300 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-[248px]'
        }`}
      >
        <div
          className={`h-16 flex items-center border-b border-[var(--border-color)] shrink-0 ${
            collapsed ? 'justify-center px-2' : 'px-6'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('/')}
            title="DefectVision home"
            className="font-display text-lg font-bold tracking-[0.12em] text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {collapsed ? (
              <span className="text-[var(--accent-gold)]">DV</span>
            ) : (
              <>
                DEFECT<span className="text-[var(--accent-gold)]">VISION</span>
              </>
            )}
          </button>
        </div>

        {/* Collapse toggle */}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -right-3 top-20 w-6 h-6 rounded-full bg-[var(--bg-surface)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--accent-gold)] flex items-center justify-center shadow-sm cursor-pointer transition-colors"
        >
          {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>

        <nav className="flex-1 px-2.5 py-2 space-y-3 overflow-y-auto">
          {renderSection('Navigate', PUBLIC_NAV, collapsed)}
          {isAuthenticated && renderSection('Workspace', PROTECTED_NAV, collapsed)}
        </nav>

        {renderFooter(collapsed)}
      </aside>
      )}

      {/* Mobile drawer */}
      {!isHome && mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[var(--bg-surface)] border-r border-[var(--border-color)] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[var(--border-color)]">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigate('/');
                }}
                className="font-display text-base font-bold tracking-[0.12em] text-[var(--text-primary)] cursor-pointer"
              >
                DEFECT<span className="text-[var(--accent-gold)]">VISION</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-[var(--text-secondary)] cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
              {renderSection('Navigate', PUBLIC_NAV, false)}
              {isAuthenticated && renderSection('Workspace', PROTECTED_NAV, false)}
            </nav>
            {renderFooter(false, 'mobile')}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-300 ${
          isHome ? '' : collapsed ? 'lg:pl-[76px]' : 'lg:pl-[248px]'
        }`}
      >
        <header className={`h-16 sticky top-0 z-20 border-b border-[var(--border-color)] bg-[var(--bg-canvas)]/95 backdrop-blur-md px-4 sm:px-6 lg:px-8 ${isHome ? 'hidden' : 'flex'} items-center justify-between gap-4 shrink-0`}>
          <div className="flex items-center gap-3 min-w-0">
            {!isHome && (
              <>
                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] transition-colors cursor-pointer"
                  aria-label="Go back"
                  title="Back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  className="lg:hidden p-2 -ml-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Open navigation"
                >
                  <Menu className="w-5 h-5" />
                </button>
              </>
            )}
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[var(--text-secondary)] hidden sm:inline whitespace-nowrap">
                DEFECT<span className="text-[var(--accent-gold)]">VISION</span>
              </span>
              <span className="text-[var(--text-secondary)] hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-[var(--text-primary)] truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Obsidian Dark Mode'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {location.pathname !== '/compare-and-detect' &&
              location.pathname !== '/inspect' && (
                <button
                  type="button"
                  onClick={() => navigate('/compare-and-detect')}
                  className="flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New Inspection</span>
                </button>
              )}
          </div>
        </header>

        {/* Home-only horizontal navigation bar (other pages keep the vertical sidebar). */}
        {isHome && (
          <div className="sticky top-0 z-20 border-b border-[var(--border-color)] bg-[var(--bg-canvas)]/95 backdrop-blur-md transition-colors duration-200">
            <div className="mx-auto flex w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8 py-2">
              <nav
                className="ml-auto flex min-w-0 items-center gap-1 overflow-x-auto"
                aria-label="Primary navigation"
              >
                {horizontalNavItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={(event) => handleNavClick(event, item)}
                      className={({ isActive }) =>
                        `inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap border transition-all duration-200 ${
                          isActive
                            ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent-gold)] border-[var(--border-color)] shadow-xs'
                            : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]/70'
                        }`
                      }
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="p-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer"
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Obsidian Dark Mode'}
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                {isAuthenticated && user ? (
                  <div ref={topProfileRef} className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setProfileMenuOpen((prev) => (prev === 'top' ? null : 'top'))
                      }
                      aria-haspopup="menu"
                      aria-expanded={profileMenuOpen === 'top'}
                      aria-label="Open profile menu"
                      title={user.name}
                      className="relative inline-flex items-center justify-center w-9 h-9 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer"
                    >
                      <img
                        src={user.avatarUrl || '/src/assets/images/avatar_qa_engineer_1794726490951.jpg'}
                        alt={user.name || 'Inspector'}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover"
                      />
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#10B981] border-2 border-[var(--bg-canvas)]" />
                    </button>
                    {profileMenuOpen === 'top' && renderProfilePopover('top')}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Login</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
