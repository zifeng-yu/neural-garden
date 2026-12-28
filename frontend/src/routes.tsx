import { lazy, Suspense } from 'react';
import { Link, Navigate, type RouteObject } from 'react-router-dom';
import { capabilities } from './capabilities';
import { App } from './App';
import { SearchPage } from './pages/Search';
import { LibraryPage } from './pages/Library';
import { HomeRoute } from './pages/Home';
const ReaderPage = lazy(() => import('./pages/Reader').then((m) => ({ default: m.ReaderPage })));
const NotesPage = lazy(() => import('./pages/Notes').then((m) => ({ default: m.NotesPage })));
const GraphPage = lazy(() => import('./pages/Graph').then((m) => ({ default: m.GraphPage })));
import { SettingsPage } from './pages/Settings';
export const appRoutes: RouteObject[] = [
  ...(!capabilities.notes
    ? [
        {
          path: '/notes/*',
          element: <Navigate replace to="/" state={{ featureNotice: 'notes-unavailable' }} />,
        },
      ]
    : []),
  {
    element: <App />,
    children: [
      { path: '/', element: <HomeRoute /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/library', element: <LibraryPage /> },
      {
        path: '/graph',
        element: (
          <Suspense fallback={<div className="page">正在载入图谱…</div>}>
            <GraphPage />
          </Suspense>
        ),
      },
      {
        path: '/documents/:id',
        element: (
          <Suspense fallback={<div className="page">正在载入阅读器…</div>}>
            <ReaderPage />
          </Suspense>
        ),
      },
      ...(capabilities.notes
        ? [
            {
              path: '/notes',
              element: (
                <Suspense fallback={<div className="page">正在载入笔记…</div>}>
                  <NotesPage />
                </Suspense>
              ),
            },
            {
              path: '/notes/:id',
              element: (
                <Suspense fallback={<div className="page">正在载入笔记…</div>}>
                  <NotesPage />
                </Suspense>
              ),
            },
          ]
        : []),
      { path: '/settings', element: <SettingsPage /> },
      {
        path: '*',
        element: (
          <div className="page">
            <h1>找不到这个页面</h1>
            <Link to="/">返回我的知识空间</Link>
          </div>
        ),
      },
    ],
  },
];
