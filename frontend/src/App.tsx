import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useBlocker, useLocation } from 'react-router-dom';
import {
  Search,
  Library,
  NotebookPen,
  Settings,
  Menu,
  PanelLeftClose,
  SlidersHorizontal,
  ArrowUpRight,
  Sprout,
  X,
  Network,
  House,
} from 'lucide-react';
import { WorkspaceContext, type Guard } from './context';
import { isDemo, getScenario, setScenario } from './services';
import type { Scenario } from './types';
import { availableScenarios } from './services/scenarios';
import { useMediaQuery } from './lib/useMediaQuery';
import { readStore, writeStore } from './lib/storage';
import { Drawer, Status } from './components/ui';
import { capabilities } from './capabilities';
export function App() {
  const [guard, setGuard] = useState<Guard | null>(null),
    [font, setFontState] = useState<16 | 18>(() => readStore('font', 18)),
    [navOpen, setNavOpen] = useState(false),
    [collapsed, setCollapsed] = useState(false),
    [dev, setDev] = useState(false),
    [scenarioTick, setScenarioTick] = useState(0),
    [fontError, setFontError] = useState(false),
    [readerPanelOpen, setReaderPanelOpen] = useState(false),
    [panelNavigationOpen, setPanelNavigationOpen] = useState(false);
  const wideReader = useMediaQuery('(min-width: 1440px)');
  const location = useLocation();
  const isReader = location.pathname.startsWith('/documents/');
  const isGraph = location.pathname === '/graph';
  const navHidden =
    (isReader || isGraph) && (collapsed || (readerPanelOpen && wideReader && !panelNavigationOpen));
  useEffect(() => {
    setPanelNavigationOpen(false);
  }, [readerPanelOpen]);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !!guard?.dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  const updateGuard = useCallback((value: Guard | null) => setGuard(value), []);
  const setFont = useCallback((value: 16 | 18) => {
    setFontState(value);
    setFontError(!writeStore('font', value));
  }, []);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (guard?.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [guard]);
  useEffect(() => {
    const update = () => setScenarioTick((v) => v + 1);
    window.addEventListener('garden-scenario', update);
    return () => window.removeEventListener('garden-scenario', update);
  }, []);
  useEffect(() => {
    setNavOpen(false);
    if (!location.pathname.startsWith('/documents/')) window.scrollTo(0, 0);
  }, [location.pathname]);
  const links = (
    <>
      <Link to="/" className="brand">
        <span className="brand-mark">
          <Sprout size={25} />
        </span>
        <div>
          Neural Garden<small>给知识一片生长的空间</small>
        </div>
      </Link>
      <div className="nav-label">工作空间</div>
      <nav aria-label="主导航">
        <NavLink to="/" end>
          <House size={18} />
          我的知识空间
        </NavLink>
        <NavLink to="/search">
          <Search size={18} />
          搜索与提问
        </NavLink>
        <NavLink to="/library">
          <Library size={18} />
          知识库
        </NavLink>
        <NavLink to="/graph">
          <Network size={18} />
          知识图谱
        </NavLink>
        {capabilities.notes && (
          <NavLink to="/notes">
            <NotebookPen size={18} />
            我的笔记
          </NavLink>
        )}
      </nav>
      <div className="sidebar-bottom">
        <div className="garden-note">
          <span className="tiny-dot" /> 每个想法，都在生长。<p>读有所思，思有所记。</p>
        </div>
        <NavLink to="/settings">
          <Settings size={18} />
          设置
        </NavLink>
        <div className="sidebar-version">
          <span>NEURAL GARDEN</span>
          <span>V5.0</span>
        </div>
      </div>
    </>
  );
  return (
    <WorkspaceContext.Provider
      value={{ setGuard: updateGuard, font, setFont, scenarioTick, guard, setReaderPanelOpen }}
    >
      <div
        className={`app-shell ${navHidden ? 'nav-collapsed' : ''}`}
        style={{ '--reading-font': `${font}px` } as React.CSSProperties}
      >
        <a className="skip-link" href="#main">
          跳至主要内容
        </a>
        <aside className="sidebar">{links}</aside>
        <div className="app-content">
          <div className="topbar">
            <div>
              <button
                className="icon-button mobile-menu"
                aria-label="打开导航"
                onClick={() => setNavOpen(true)}
              >
                <Menu size={20} />
              </button>
              {(isReader || isGraph) && (
                <button
                  className="icon-button desktop-collapse"
                  aria-label={navHidden ? '展开导航' : '收起导航'}
                  onClick={() => {
                    if (navHidden) {
                      setCollapsed(false);
                      setPanelNavigationOpen(true);
                    } else setCollapsed(true);
                  }}
                >
                  {navHidden ? <Menu size={18} /> : <PanelLeftClose size={18} />}
                </button>
              )}
              <span className="breadcrumb">
                我的空间<span>/</span>
                {isReader
                  ? '原文阅读'
                  : isGraph
                    ? '知识图谱'
                    : location.pathname.startsWith('/library')
                      ? '知识库'
                      : capabilities.notes && location.pathname.startsWith('/notes')
                        ? '我的笔记'
                        : location.pathname === '/settings'
                          ? '设置'
                          : location.pathname === '/'
                            ? '我的知识空间'
                            : '搜索与提问'}
              </span>
            </div>
            <div>
              <span className="demo-badge">
                <span className="tiny-dot" />
                {isDemo ? '演示模式' : 'API 模式'}
              </span>
              <span className="avatar">G</span>
            </div>
          </div>
          <main id="main">
            {fontError && <Status>当前环境无法保存字号偏好，本次设置仍已生效。</Status>}
            <Outlet />
          </main>
        </div>
      </div>
      {navOpen && (
        <Drawer title="工作空间" onClose={() => setNavOpen(false)} className="nav-drawer">
          {links}
        </Drawer>
      )}
      {import.meta.env.DEV && isDemo && (
        <>
          <button
            className="dev-toggle"
            aria-label="打开演示场景"
            onClick={() => setDev((v) => !v)}
          >
            <SlidersHorizontal size={15} />
            <span>演示场景</span>
            {getScenario() !== 'normal' && <span className="tiny-dot" />}
          </button>
          {dev && (
            <div className="dev-panel">
              <header>
                <strong>开发验证 · 演示场景</strong>
                <button
                  className="icon-button"
                  aria-label="关闭场景切换"
                  onClick={() => setDev(false)}
                >
                  <X size={16} />
                </button>
              </header>
              <p>仅影响演示数据，可随时恢复正常流程。</p>
              <select
                aria-label="选择演示场景"
                value={getScenario()}
                onChange={(e) => setScenario(e.target.value as Scenario)}
              >
                {availableScenarios.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              <p>切换后重新提交搜索或检查连接。文档与列表会自动刷新。</p>
              <button
                className="text-button"
                onClick={() => {
                  setScenario('normal');
                  setDev(false);
                }}
              >
                恢复正常流程 <ArrowUpRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
      {blocker.state === 'blocked' && (
        <Drawer title="笔记尚未保存" onClose={() => blocker.reset()}>
          <p>离开前，要保存这次修改吗？</p>
          <div className="button-row">
            <button
              className="primary"
              onClick={async () => {
                if (await guard?.save()) blocker.proceed();
              }}
            >
              保存并离开
            </button>
            <button
              onClick={() => {
                guard?.discard();
                setGuard(null);
                blocker.proceed();
              }}
            >
              放弃修改
            </button>
            <button onClick={() => blocker.reset()}>继续编辑</button>
          </div>
        </Drawer>
      )}
    </WorkspaceContext.Provider>
  );
}
