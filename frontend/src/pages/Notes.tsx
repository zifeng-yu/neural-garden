import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useParams, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { Plus, Search, ArrowUpRight, NotebookPen } from 'lucide-react';
import type { Note, Page } from '../types';
import { service } from '../services';
import { useWorkspace } from '../context';
import { readStore, writeStore } from '../lib/storage';
import {
  noteDetailPath,
  notesListPath,
  notesListScroll,
  notesPage,
  type NotesListContext,
} from '../lib/notes';
import { NoteEditor } from '../components/NoteEditor';
import { SourcePanel } from '../components/SourcePanel';
import { date, Empty, Pagination, Status } from '../components/ui';
export function NotesPage() {
  const { id } = useParams();
  const navigate = useNavigate(),
    location = useLocation();
  const [, setParams] = useSearchParams();
  const page = notesPage(location.search);
  const [name, setName] = useState(() => readStore('notes-name', '', true));
  const [draft, setDraft] = useState(name),
    [data, setData] = useState<{ key: string; page: Page<Note> }>(),
    [note, setNote] = useState<Note>(),
    [error, setError] = useState(''),
    [noteError, setNoteError] = useState(''),
    [loading, setLoading] = useState(Boolean(id && id !== 'new')),
    [listRetry, setListRetry] = useState(0),
    [detailRetry, setDetailRetry] = useState(0);
  const listKey = JSON.stringify([name, page]);
  const list = data?.key === listKey ? data.page : undefined;
  const { scenarioTick } = useWorkspace();
  const backPath = notesListPath(page);
  const rememberList = () => {
    if (!id) writeStore('notes-context', { page, name, scroll: window.scrollY }, true);
  };
  useEffect(() => {
    document.title = (note?.title ?? '我的笔记') + ' · Neural Garden';
  }, [note]);
  useEffect(() => {
    let active = true;
    setError('');
    service
      .notes(name, page)
      .then((value) => {
        if (active) {
          const last = Math.max(1, Math.ceil(value.total / 20));
          if (page > last) {
            setParams({ page: String(last) }, { replace: true });
            return;
          }
          setData({ key: listKey, page: value });
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [listKey, listRetry, scenarioTick]);
  useEffect(() => {
    let active = true;
    setNote((current) => (current?.id === id ? current : undefined));
    setNoteError('');
    if (id && id !== 'new') {
      setLoading(true);
      service
        .note(id)
        .then((value) => {
          if (active) setNote(value);
        })
        .catch((e) => {
          if (active) setNoteError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else setLoading(false);
    return () => {
      active = false;
    };
  }, [id, detailRetry]);
  useEffect(() => {
    if (id) return;
    const scroll = () => writeStore('notes-context', { page, name, scroll: window.scrollY }, true);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, [id, page, name]);
  useLayoutEffect(() => {
    if (id || !list || error) return;
    const context = readStore<NotesListContext>(
      'notes-context',
      { page: 1, name: '', scroll: 0 },
      true,
    );
    const frame = requestAnimationFrame(() =>
      window.scrollTo(0, notesListScroll(context, page, name)),
    );
    return () => cancelAnimationFrame(frame);
  }, [id, list, listKey, error]);
  function changePage(next: number, nextName = name) {
    writeStore('notes-context', { page: next, name: nextName, scroll: 0 }, true);
    setParams({ page: String(next) });
    window.scrollTo(0, 0);
  }
  return (
    <div className="page notes-page">
      <div className="page-kicker">THOUGHTS WORTH KEEPING</div>
      <header className="page-heading">
        <div>
          <h1>我的笔记</h1>
          <p>把读过的，变成想明白的。</p>
        </div>
        <Link className="primary button" to={noteDetailPath('new', page)} onClick={rememberList}>
          <Plus size={17} />
          新建笔记
        </Link>
      </header>
      <div className="notes-layout">
        <aside className={`notes-list ${id ? 'mobile-hidden' : ''}`} aria-label="笔记列表">
          <form
            className="inline-search"
            onSubmit={(event) => {
              event.preventDefault();
              const query = draft.trim();
              setName(query);
              writeStore('notes-name', query, true);
              changePage(1, query);
            }}
          >
            <Search size={16} />
            <input
              aria-label="按笔记标题查找"
              placeholder="按标题查找"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button>查找</button>
          </form>
          {error ? (
            <Status error action={<button onClick={() => setListRetry((n) => n + 1)}>重试</button>}>
              {error}
            </Status>
          ) : !list ? (
            <Status>正在载入笔记…</Status>
          ) : !list.items.length ? (
            <Empty
              title={name ? '没有找到这个标题的笔记' : '还没有笔记'}
              action={
                name ? (
                  <button
                    onClick={() => {
                      setName('');
                      setDraft('');
                      writeStore('notes-name', '', true);
                      changePage(1, '');
                    }}
                  >
                    清除筛选
                  </button>
                ) : (
                  <Link to={noteDetailPath('new', page)} onClick={rememberList}>
                    写下第一个想法
                  </Link>
                )
              }
            />
          ) : (
            list.items.map((n) => (
              <Link
                to={noteDetailPath(n.id, page)}
                onClick={rememberList}
                className={`note-list-item ${id === n.id ? 'active' : ''}`}
                key={n.id}
              >
                <strong>{n.title}</strong>
                <p>{n.body.slice(0, 70)}</p>
                <small>
                  {date(n.updatedAt)}
                  <ArrowUpRight size={14} />
                </small>
              </Link>
            ))
          )}
          {list && (
            <Pagination page={page} total={list.total} onChange={changePage} unit="条笔记" />
          )}
        </aside>
        <section className="note-detail">
          {id && (
            <Link className="text-button notes-back" to={backPath}>
              ← 返回笔记列表
            </Link>
          )}
          {!id ? (
            <Empty
              title="给思考留一个位置"
              action={
                <Link
                  to={noteDetailPath('new', page)}
                  className="text-button"
                  onClick={rememberList}
                >
                  新建笔记 <Plus size={16} />
                </Link>
              }
            >
              <NotebookPen size={26} />
            </Empty>
          ) : loading && !note ? (
            <Status>正在载入笔记…</Status>
          ) : noteError && !note ? (
            <Status
              error
              action={<button onClick={() => setDetailRetry((n) => n + 1)}>重试</button>}
            >
              {noteError}
              <Link to={backPath}>返回我的笔记</Link>
            </Status>
          ) : (
            <>
              {noteError && (
                <Status
                  error
                  action={<button onClick={() => setDetailRetry((n) => n + 1)}>重试详情</button>}
                >
                  {noteError}，当前编辑内容已保留。
                </Status>
              )}
              <NoteEditor
                key={id + (note?.id ?? 'new')}
                initial={note}
                onSaved={(saved) => {
                  setNote(saved);
                  setListRetry((n) => n + 1);
                }}
                onDeleted={() => {
                  setListRetry((n) => n + 1);
                  navigate(backPath);
                }}
              />
              {note?.source && (
                <details className="note-evidence">
                  <summary>核查关联来源</summary>
                  <SourcePanel source={note.source} />
                </details>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
