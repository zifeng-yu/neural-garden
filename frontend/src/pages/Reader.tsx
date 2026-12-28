import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  List,
  Search,
  PenLine,
  Type,
  ChevronUp,
  ChevronDown,
  X,
  PanelRightOpen,
  Network,
} from 'lucide-react';
import type { Document, Source, Note, Reading, Page } from '../types';
import { service, getScenario } from '../services';
import { sourceMatches } from '../services/answerAdapter';
import { useWorkspace, WorkspaceContext, type Guard } from '../context';
import { noteMatchesDocument } from '../lib/notes';
import { headings, readingTarget } from '../lib/logic';
import { readings, saveReading, storageUnavailable } from '../lib/storage';
import { Markdown } from '../components/Markdown';
import { SourcePanel } from '../components/SourcePanel';
import { NoteEditor } from '../components/NoteEditor';
import { DocumentConcepts } from '../components/DocumentConcepts';
import type { GraphReturn } from '../graph-types';
import { date, Drawer, Empty, Status, Pagination } from '../components/ui';
import { capabilities } from '../capabilities';
const readerOffset = () =>
  Math.max(
    110,
    (document.querySelector('.reader-toolbar')?.getBoundingClientRect().height ?? 0) + 16,
  );
export function ReaderPage() {
  const { id = '' } = useParams();
  const location = useLocation(),
    navigate = useNavigate();
  const source = (location.state as { source?: Source } | null)?.source;
  const graphReturn = location.state?.graphReturn as GraphReturn | undefined;
  const expectedReading = location.state?.expectedReading as Reading | undefined;
  const { font, setFont, scenarioTick, guard, setReaderPanelOpen } = useWorkspace();
  const [doc, setDoc] = useState<Document>(),
    [documentLoading, setDocumentLoading] = useState(true),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [notice, setNotice] = useState(''),
    [storageError, setStorageError] = useState(false),
    [panel, setPanel] = useState<'source' | 'note' | 'concept' | null>(
      source && location.state?.showSource ? 'source' : null,
    ),
    [tocOpen, setTocOpen] = useState(false),
    [findOpen, setFindOpen] = useState(false),
    [query, setQuery] = useState(''),
    [count, setCount] = useState(0),
    [match, setMatch] = useState(0),
    [linkedNotes, setLinkedNotes] = useState<Page<Note>>({ items: [], total: 0 }),
    [linkedPage, setLinkedPage] = useState(1),
    [notesRevision, setNotesRevision] = useState(0),
    [notesLoading, setNotesLoading] = useState(false),
    [notesError, setNotesError] = useState(''),
    [edited, setEdited] = useState<Note>(),
    [editorKey, setEditorKey] = useState(0);
  const [activeAnchor, setActiveAnchor] = useState('');
  const article = useRef<HTMLElement>(null),
    positioned = useRef(false),
    savedTarget = useRef<ReturnType<typeof readingTarget> | undefined>(undefined),
    lastDoc = useRef<Document | undefined>(undefined),
    matches = useRef<HTMLElement[]>([]),
    lastReading = useRef<Reading | undefined>(undefined);
  const [pendingPanel, setPendingPanel] = useState<'source' | 'note' | 'concept' | null>(null);
  const changePanel = (value: 'source' | 'note' | 'concept') => {
    if (value === 'note' && !capabilities.notes) return;
    if (guard?.dirty && value !== panel) setPendingPanel(value);
    else setPanel(value);
  };
  useEffect(() => {
    let active = true;
    positioned.current = false;
    // A refresh must not unmount the note editor and discard its unsaved state.
    // A different route still starts without the previous document.
    setDoc((current) => (current?.id === id ? current : undefined));
    setDocumentLoading(true);
    setError('');
    const evidence = source?.chunkId
      ? service
          .chunk(source)
          .then((actual) => sourceMatches(source, actual))
          .catch(() => false)
      : Promise.resolve(true);
    Promise.all([service.document(id), evidence])
      .then(([value, verified]) => {
        if (!active) return;
        let target = readingTarget(
          value,
          source,
          location.state?.restoreReading ?? readings().find((r) => r.documentId === id),
        );
        if (target.highlight && !verified)
          target = {
            anchor: '',
            offset: 0,
            highlight: false,
            notice: '引用片段暂时无法核查，已停止定位。你仍可查看保留的来源。',
          };
        if (expectedReading && expectedReading.identity !== value.identity)
          target = {
            anchor: '',
            offset: 0,
            highlight: false,
            notice: '阅读记录对应的来源已失效，无法确认当前文档身份。',
          };
        savedTarget.current = target;
        setNotice(target.notice ?? '');
        setDoc(value);
        document.title = value.title + ' · Neural Garden';
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setDocumentLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retry, scenarioTick, source, expectedReading, location.state?.restoreReading]);
  useEffect(() => {
    setReaderPanelOpen(Boolean(panel));
    return () => setReaderPanelOpen(false);
  }, [panel, setReaderPanelOpen]);
  useEffect(() => {
    setLinkedPage(1);
    setEdited(undefined);
    setEditorKey((v) => v + 1);
  }, [id]);
  useEffect(() => {
    if (!capabilities.notes || !doc) return;
    let active = true;
    setNotesLoading(true);
    setNotesError('');
    service
      .notes('', linkedPage, { documentId: doc.id, identity: doc.identity })
      .then((res) => {
        if (active) {
          const last = Math.max(1, Math.ceil(res.total / 20));
          if (linkedPage > last) {
            setLinkedPage(last);
            return;
          }
          setLinkedNotes(res);
        }
      })
      .catch((error) => {
        if (active) setNotesError(error.message);
      })
      .finally(() => {
        if (active) setNotesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doc?.id, doc?.identity, linkedPage, notesRevision, scenarioTick]);
  useLayoutEffect(() => {
    if (
      !doc ||
      !doc.available ||
      (source && source.identity !== doc.identity) ||
      (expectedReading && expectedReading.identity !== doc.identity) ||
      !article.current ||
      positioned.current
    )
      return;
    positioned.current = true;
    lastDoc.current = doc;
    const target = savedTarget.current;
    const heading = target?.anchor ? document.getElementById(target.anchor) : null;
    const top = heading
      ? heading.getBoundingClientRect().top +
        window.scrollY -
        readerOffset() +
        (target?.offset ?? 0)
      : (target?.offset ?? 0);
    window.scrollTo(0, Math.max(0, top));
    if (target?.highlight && heading) {
      heading.classList.add('located');
      const next = heading.nextElementSibling;
      next?.classList.add('located');
    }
    const ok =
      getScenario() === 'storage'
        ? false
        : saveReading({
            documentId: doc.id,
            identity: doc.identity,
            version: doc.version,
            title: doc.title,
            anchor: target?.anchor ?? '',
            chapterLabel: headings(doc.markdown).find((h) => h.id === target?.anchor)?.text,
            offset: target?.offset ?? 0,
            openedAt: Date.now(),
          });
    setStorageError(!ok || storageUnavailable());
  }, [doc]);
  useEffect(() => {
    if (
      !doc?.available ||
      (source && source.identity !== doc.identity) ||
      (expectedReading && expectedReading.identity !== doc.identity)
    )
      return;
    const capture = () => {
      if (!article.current || !positioned.current || lastDoc.current?.id !== doc.id)
        return lastReading.current;
      const hs = Array.from(article.current.querySelectorAll<HTMLElement>('h1,h2,h3'));
      let current = hs[0];
      for (const h of hs) {
        if (h.getBoundingClientRect().top <= readerOffset() + 15) current = h;
      }
      const reading: Reading = {
        documentId: doc.id,
        identity: doc.identity,
        version: doc.version,
        title: doc.title,
        anchor: current?.id ?? '',
        chapterLabel: current?.textContent ?? undefined,
        offset: current
          ? Math.max(0, readerOffset() - current.getBoundingClientRect().top)
          : window.scrollY,
        openedAt: Date.now(),
      };
      lastReading.current = reading;
      setActiveAnchor(current?.id ?? '');
      return reading;
    };
    const save = () => {
      const value = capture() ?? lastReading.current;
      if (!value || value.documentId !== doc.id) return;
      const ok = getScenario() === 'storage' ? false : saveReading(value);
      if (!ok) setStorageError(true);
    };
    capture();
    let timer: ReturnType<typeof setTimeout>;
    const scroll = () => {
      capture();
      clearTimeout(timer);
      timer = setTimeout(save, 1000);
    };
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      save();
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('pagehide', save);
    };
  }, [doc, source]);
  useEffect(() => {
    const root = article.current;
    if (!root) return;
    const clean = () => {
      root
        .querySelectorAll('mark.find-match')
        .forEach((m) => m.replaceWith(document.createTextNode(m.textContent ?? '')));
      root.normalize();
    };
    clean();
    matches.current = [];
    if (query) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) =>
          n.parentElement?.closest('button,mark,.image-placeholder')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
      });
      const nodes: Text[] = [];
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      for (const node of nodes) {
        const value = node.textContent ?? '',
          lower = value.toLocaleLowerCase(),
          term = query.toLocaleLowerCase();
        let start = 0,
          index = lower.indexOf(term);
        if (index < 0) continue;
        const fragment = document.createDocumentFragment();
        while (index >= 0) {
          fragment.append(value.slice(start, index));
          const mark = document.createElement('mark');
          mark.className = 'find-match';
          mark.textContent = value.slice(index, index + query.length);
          fragment.append(mark);
          matches.current.push(mark);
          start = index + query.length;
          index = lower.indexOf(term, start);
        }
        fragment.append(value.slice(start));
        node.replaceWith(fragment);
      }
    }
    setCount(matches.current.length);
    setMatch(0);
    return clean;
  }, [query, doc]);
  useEffect(() => {
    matches.current.forEach((node, i) => node.classList.toggle('current-match', i === match));
    if (query) matches.current[match]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [match, count, query]);
  const toc =
    doc?.available &&
    (!source || source.identity === doc.identity) &&
    (!expectedReading || expectedReading.identity === doc.identity)
      ? headings(doc.markdown).filter((h) => h.level <= 3)
      : [];
  const jump = (anchor: string) => {
    document.getElementById(anchor)?.scrollIntoView({ behavior: 'auto', block: 'start' });
    setTocOpen(false);
  };
  const back = () => {
    if (graphReturn) {
      const delta =
        typeof graphReturn.historyIndex === 'number' &&
        typeof window.history.state?.idx === 'number'
          ? graphReturn.historyIndex - window.history.state.idx
          : 0;
      if (delta < 0) {
        navigate(delta);
        return;
      }
      navigate(graphReturn.path, {
        replace: true,
        state: { ...(graphReturn.routeState as object), graphRestore: graphReturn.state },
      });
      return;
    }
    if (location.state?.from) navigate(-1);
    else navigate('/library');
  };
  return (
    <div className={`reader-page ${panel ? 'has-panel' : ''}`}>
      <div className="reader-toolbar">
        <button className="text-button" onClick={back}>
          <ArrowLeft size={16} />
          <span>{graphReturn ? '返回图谱' : '返回'}</span>
        </button>
        <span className="reader-toolbar-title">{doc?.title ?? '原文阅读'}</span>
        <div>
          <button
            className="icon-button"
            aria-label="相关概念"
            title="相关概念"
            onClick={() => changePanel('concept')}
          >
            <Network size={18} />
          </button>
          <button
            className="icon-button mobile-toc"
            aria-label="打开目录"
            onClick={() => setTocOpen(true)}
          >
            <List size={19} />
          </button>
          <button
            className="icon-button"
            aria-label="文内查找"
            onClick={() => setFindOpen((v) => !v)}
          >
            <Search size={18} />
          </button>
          <button
            className="icon-button"
            aria-label={`字号 ${font}，切换到 ${font === 18 ? 16 : 18}`}
            onClick={() => setFont(font === 18 ? 16 : 18)}
          >
            <Type size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="查看来源"
            onClick={() => changePanel('source')}
          >
            <PanelRightOpen size={18} />
          </button>
          {capabilities.notes && (
            <button className="primary" onClick={() => changePanel('note')}>
              <PenLine size={16} />
              <span>写笔记</span>
            </button>
          )}
        </div>
      </div>
      {findOpen && (
        <div className="find-bar">
          <Search size={16} />
          <input
            autoFocus
            aria-label="文内查找文字"
            placeholder="查找原文中的文字"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (count) setMatch((v) => (v + (e.shiftKey ? -1 : 1) + count) % count);
              }
              if (e.key === 'Escape') {
                setQuery('');
                setFindOpen(false);
              }
            }}
          />
          <span aria-live="polite">
            {count ? match + 1 : 0}/{count}
          </span>
          <button
            className="icon-button"
            disabled={!count}
            aria-label="上一处"
            onClick={() => setMatch((v) => (v - 1 + count) % count)}
          >
            <ChevronUp size={17} />
          </button>
          <button
            className="icon-button"
            disabled={!count}
            aria-label="下一处"
            onClick={() => setMatch((v) => (v + 1) % count)}
          >
            <ChevronDown size={17} />
          </button>
          <button
            className="icon-button"
            aria-label="清除查找并关闭"
            onClick={() => {
              setQuery('');
              setFindOpen(false);
            }}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {doc && documentLoading && (
        <Status>{capabilities.notes ? '正在刷新原文，笔记草稿已保留。' : '正在刷新原文…'}</Status>
      )}
      {error ? (
        <div className="page">
          <Empty
            title={error}
            action={
              <div className="button-row">
                <Link to="/library">返回知识库</Link>
                <button onClick={() => setRetry((v) => v + 1)}>重试</button>
              </div>
            }
          />
        </div>
      ) : !doc ? (
        <div className="page">
          <Status>正在载入原文…</Status>
        </div>
      ) : (
        <div className="reader-layout">
          {toc.length > 0 && (
            <aside className="toc">
              <p className="eyebrow">本文目录</p>
              <ol className="chapter-track">
                {toc.map((h) => (
                  <li key={h.id}>
                    <button
                      aria-current={activeAnchor === h.id ? 'location' : undefined}
                      style={{ paddingLeft: (h.level - 1) * 12 }}
                      key={h.id}
                      onClick={() => jump(h.id)}
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ol>
            </aside>
          )}
          <div className="reading-sheet">
            {notice && <Status>{notice}</Status>}
            {storageError && <Status>当前环境无法保存阅读位置，仍可继续阅读。</Status>}
            <div className="article-meta">
              <span>知识库 / 原文</span>
              <span>入库更新 {date(doc.updatedAt)}</span>
            </div>
            {(source && source.identity !== doc.identity) ||
            (expectedReading && expectedReading.identity !== doc.identity) ? (
              <>
                <Empty title="来源已失效">
                  当前文档与原资料身份不符，已停止打开全文。原始证据仍保留在来源侧栏。
                </Empty>
                <Link className="text-button" to="/library">
                  返回知识库查找资料
                </Link>
              </>
            ) : !doc.available ? (
              <>
                <h1>{doc.title}</h1>
                <Empty title="全文暂不可用">
                  源文件缺失或版本无法核对。以下仅为保存的原文片段，不能代替全文。
                </Empty>
                {source && <SourcePanel source={source} hideOpen />}
              </>
            ) : (
              <article ref={article} className="markdown article" style={{ fontSize: font }}>
                <Markdown text={doc.markdown} documentId={doc.id} assets={doc.assets} />
              </article>
            )}
            {capabilities.notes && (
              <>
                <div className="article-end">
                  <span />
                  读到这里，让想法留下来
                  <span />
                </div>
                <button className="text-button" onClick={() => changePanel('note')}>
                  <PenLine size={16} />
                  写一条阅读笔记
                </button>
              </>
            )}
            {!graphReturn && (
              <Link className="text-button reader-graph-link" to="/graph">
                探索知识图谱 →
              </Link>
            )}
          </div>
        </div>
      )}
      {tocOpen && (
        <Drawer title="本文目录" onClose={() => setTocOpen(false)}>
          <nav className="toc-drawer">
            <ol className="chapter-track">
              {toc.map((h) => (
                <li key={h.id}>
                  <button
                    aria-current={activeAnchor === h.id ? 'location' : undefined}
                    onClick={() => jump(h.id)}
                  >
                    {h.text}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </Drawer>
      )}
      {panel === 'concept' && doc && (
        <Drawer desktop title="相关概念" className="reader-panel" onClose={() => setPanel(null)}>
          <DocumentConcepts doc={doc} getReading={() => lastReading.current} />
        </Drawer>
      )}
      {panel && panel !== 'concept' && (panel !== 'note' || capabilities.notes) && doc && (
        <ReaderPanel
          panel={panel}
          onClose={() => setPanel(null)}
          source={source}
          doc={doc}
          notes={linkedNotes.items}
          notesTotal={linkedNotes.total}
          notesPage={linkedPage}
          notesLoading={notesLoading}
          notesError={notesError}
          onNotesPage={setLinkedPage}
          onNotesRetry={() => setNotesRevision((v) => v + 1)}
          edited={edited}
          onEdit={(n) => {
            setEdited(n);
            setEditorKey((v) => v + 1);
          }}
          editorKey={editorKey}
          onSaved={(note) => {
            if (!noteMatchesDocument(note, { documentId: doc.id, identity: doc.identity }))
              setLinkedNotes((previous) => ({
                ...previous,
                items: previous.items.filter((n) => n.id !== note.id),
                total: Math.max(
                  0,
                  previous.total - (previous.items.some((n) => n.id === note.id) ? 1 : 0),
                ),
              }));
            setEdited(note);
            setNotesRevision((v) => v + 1);
          }}
          onDeleted={() => {
            setEdited(undefined);
            setEditorKey((v) => v + 1);
            setNotesRevision((v) => v + 1);
          }}
        />
      )}
      {capabilities.notes && pendingPanel && (
        <Drawer title="笔记尚未保存" onClose={() => setPendingPanel(null)}>
          <p>切换侧栏前，要保存这次修改吗？</p>
          <div className="button-row">
            <button
              className="primary"
              onClick={async () => {
                if (await guard?.save()) {
                  setPanel(pendingPanel);
                  setPendingPanel(null);
                }
              }}
            >
              保存并切换
            </button>
            <button
              onClick={() => {
                guard?.discard();
                setPanel(pendingPanel);
                setPendingPanel(null);
              }}
            >
              放弃修改
            </button>
            <button onClick={() => setPendingPanel(null)}>继续编辑</button>
          </div>
        </Drawer>
      )}
    </div>
  );
}
function ReaderPanel({
  panel,
  onClose,
  source,
  doc,
  notes,
  notesTotal,
  notesPage,
  notesLoading,
  notesError,
  onNotesPage,
  onNotesRetry,
  edited,
  onEdit,
  editorKey,
  onSaved,
  onDeleted,
}: {
  panel: 'source' | 'note';
  onClose: () => void;
  source?: Source;
  doc: Document;
  notes: Note[];
  notesTotal: number;
  notesPage: number;
  notesLoading: boolean;
  notesError: string;
  onNotesPage: (page: number) => void;
  onNotesRetry: () => void;
  edited?: Note;
  onEdit: (n: Note | undefined) => void;
  editorKey: number;
  onSaved: (n: Note) => void;
  onDeleted: () => void;
}) {
  const { setGuard } = useWorkspace();
  const [localGuard, setLocalGuard] = useState<Guard | null>(null),
    [confirm, setConfirm] = useState(false);
  const parent = useWorkspace();
  const wrapped = useRef<(guard: Guard | null) => void>(undefined);
  if (!wrapped.current)
    wrapped.current = (g) => {
      setLocalGuard(g);
      setGuard(g);
    };
  const pendingAction = useRef<() => void>(onClose);
  const runAction = (action: () => void) => {
    pendingAction.current = action;
    if (localGuard?.dirty) {
      setConfirm(true);
    } else action();
  };
  const close = () => runAction(onClose);
  return (
    <WorkspaceContext.Provider value={{ ...parent, setGuard: wrapped.current }}>
      <Drawer
        title={panel === 'source' ? '来源' : '阅读笔记'}
        onClose={close}
        className="reader-panel"
        desktop
      >
        {panel === 'source' ? (
          source ? (
            <SourcePanel source={source} hideOpen />
          ) : (
            <>
              <p className="eyebrow">当前文档</p>
              <h3>{doc.title}</h3>
              <p className="muted">从知识库打开，仅关联当前文档。</p>
            </>
          )
        ) : (
          <>
            {(notes.length > 0 || edited || notesLoading || notesError) && (
              <div className="linked-notes" aria-label="本文笔记列表">
                <p className="eyebrow">本文笔记</p>
                {notesError ? (
                  <Status error action={<button onClick={onNotesRetry}>重新加载笔记</button>}>
                    {notesError}
                  </Status>
                ) : notesLoading ? (
                  <p role="status">正在载入本文笔记…</p>
                ) : (
                  notes.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        runAction(() => onEdit(n));
                      }}
                    >
                      {n.title}
                    </button>
                  ))
                )}
                {notesTotal > 20 && !notesLoading && !notesError && (
                  <Pagination
                    page={notesPage}
                    total={notesTotal}
                    onChange={onNotesPage}
                    unit="条笔记"
                  />
                )}
                {edited && (
                  <button
                    onClick={() => {
                      runAction(() => onEdit(undefined));
                    }}
                  >
                    ＋ 新建笔记
                  </button>
                )}
              </div>
            )}
            <NoteEditor
              key={editorKey}
              initial={edited}
              source={
                source ?? {
                  id: `document-${doc.id}`,
                  documentId: doc.id,
                  identity: doc.identity,
                  version: doc.version,
                  chunkId: '',
                  hash: '',
                  title: doc.title,
                  excerpt: '',
                  anchor: '',
                }
              }
              onSaved={onSaved}
              onDeleted={onDeleted}
            />
          </>
        )}
        {confirm && (
          <Drawer title="笔记尚未保存" onClose={() => setConfirm(false)}>
            <p>继续前，要先保存这次修改吗？</p>
            <div className="button-row">
              <button
                className="primary"
                onClick={async () => {
                  if (await localGuard?.save()) {
                    setConfirm(false);
                    pendingAction.current();
                  }
                }}
              >
                保存并继续
              </button>
              <button
                onClick={() => {
                  localGuard?.discard();
                  setGuard(null);
                  setConfirm(false);
                  pendingAction.current();
                }}
              >
                放弃修改
              </button>
              <button onClick={() => setConfirm(false)}>继续编辑</button>
            </div>
          </Drawer>
        )}
      </Drawer>
    </WorkspaceContext.Provider>
  );
}
