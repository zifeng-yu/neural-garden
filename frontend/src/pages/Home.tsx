import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Clock3,
  Network,
  Plus,
  Search,
  FileText,
} from 'lucide-react';
import { service, getScenario, isDemo } from '../services';
import { homeService } from '../services/home';
import { useWorkspace } from '../context';
import { readStore, storageUnavailable, writeStore } from '../lib/storage';
import { chapterText, type HomeReading } from '../lib/home';
import { normalizeQuickSearch } from '../lib/quick-search';
import { legacySearchPath } from '../lib/search-handoff';
import { shouldSubmitKey } from '../lib/logic';
import { useGraphRead } from '../lib/useGraphRead';
import { graphPath } from '../lib/graph';
import { Status } from '../components/ui';
import { capabilities } from '../capabilities';
import { HomeNotes } from '../components/HomeNotes';
interface HomeState {
  draft: string;
  scroll: number;
  concept: string;
}
const initial: HomeState = { draft: '', scroll: 0, concept: '' };
export function HomeRoute() {
  const location = useLocation(),
    legacy = legacySearchPath(location.search);
  return legacy ? <Navigate replace to={legacy} /> : <HomePage />;
}
export function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [featureNotice, setFeatureNotice] = useState(
    location.state?.featureNotice === 'notes-unavailable',
  );
  const consumedNotice = useRef(false);
  useEffect(() => {
    if (location.state?.featureNotice !== 'notes-unavailable' || consumedNotice.current) return;
    consumedNotice.current = true;
    setFeatureNotice(true);
    navigate('/', { replace: true, state: null });
  }, [location.state, navigate]);
  const { scenarioTick } = useWorkspace();
  const stateKey = isDemo && getScenario() === 'home-new' ? 'home:new-user' : 'home';
  const activeKey = useRef(stateKey);
  const saved = useRef(readStore(stateKey, initial, true));
  const [draft, setDraft] = useState(normalizeQuickSearch(saved.current.draft)),
    [validation, setValidation] = useState(''),
    [selected, setSelected] = useState(saved.current.concept);
  const [records, setRecords] = useState<HomeReading[]>(() =>
      homeService.records().map((record) => ({ record, status: 'checking' })),
    ),
    [readingError, setReadingError] = useState(''),
    [readingLoading, setReadingLoading] = useState(true),
    [readingRetry, setReadingRetry] = useState(0),
    [removeError, setRemoveError] = useState(false);
  const revision = JSON.stringify(
    records.map((r) => [r.record.documentId, r.record.identity, r.document?.version, r.status]),
  );
  const library = useGraphRead((signal) => {
    void signal;
    return service.documents({ name: '', sort: 'updated', page: 1, pageSize: 1 });
  }, String(scenarioTick));
  const concepts = useGraphRead(
    (signal) => homeService.concepts(records, signal),
    JSON.stringify([revision, scenarioTick]),
    !readingLoading,
  );
  const handoff = useRef(false),
    interacted = useRef(false),
    positioned = useRef(false);
  const state = useRef(saved.current);
  state.current = { draft, scroll: state.current.scroll, concept: selected };
  useEffect(() => {
    if (activeKey.current === stateKey) return;
    writeStore(activeKey.current, state.current, true);
    activeKey.current = stateKey;
    saved.current = readStore(stateKey, initial, true);
    state.current = { ...saved.current };
    setDraft(normalizeQuickSearch(saved.current.draft));
    setSelected(saved.current.concept);
    positioned.current = false;
    interacted.current = false;
  }, [stateKey]);
  useEffect(() => {
    document.title = '我的知识空间 · Neural Garden';
    const scroll = () => {
      state.current.scroll = window.scrollY;
      writeStore(activeKey.current, state.current, true);
    };
    const touch = () => {
      interacted.current = true;
    };
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('wheel', touch, { passive: true });
    window.addEventListener('touchstart', touch, { passive: true });
    window.addEventListener('keydown', touch);
    window.addEventListener('pointerdown', touch, { passive: true });
    return () => {
      writeStore(activeKey.current, state.current, true);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('wheel', touch);
      window.removeEventListener('touchstart', touch);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('pointerdown', touch);
    };
  }, []);
  useEffect(() => {
    writeStore(activeKey.current, state.current, true);
  }, [draft, selected]);
  useEffect(() => {
    let active = true;
    const latest = homeService.records();
    setRecords(latest.map((record) => ({ record, status: 'checking' })));
    setReadingLoading(true);
    setReadingError('');
    homeService
      .validate(latest)
      .then((items) => {
        if (active) setRecords(items);
      })
      .catch(() => {
        if (active) {
          setRecords(latest.map((record) => ({ record, status: 'unknown' })));
          setReadingError('阅读资料暂不可确认，记录仍已保留。');
        }
      })
      .finally(() => {
        if (active) setReadingLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scenarioTick, readingRetry]);
  useLayoutEffect(() => {
    if (
      positioned.current ||
      readingLoading ||
      concepts.loading ||
      (!concepts.data && !concepts.error)
    )
      return;
    if (interacted.current) {
      positioned.current = true;
      return;
    }
    const frame = requestAnimationFrame(() => {
      positioned.current = true;
      if (!interacted.current) window.scrollTo(0, saved.current.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [readingLoading, concepts.loading, concepts.data]);
  function submit() {
    if (handoff.current) return;
    const query = draft.trim();
    if (!query || query.length > 200) {
      setValidation('请输入 1～200 个字符，空白内容不能提交。');
      return;
    }
    handoff.current = true;
    setValidation('');
    navigate('/search', {
      state: { homeSubmission: { id: crypto.randomUUID(), query, mode: 'search' } },
    });
  }
  const chosen =
    concepts.data?.items.find((c) => c.concept.id === selected) ?? concepts.data?.items[0];
  const openReading = (item: HomeReading, label: string, css = 'text-button') => (
    <Link
      className={css}
      to={`/documents/${item.record.documentId}`}
      state={{ from: '/', restoreReading: item.record, expectedReading: item.record }}
    >
      {label}
      <ArrowRight size={16} />
    </Link>
  );
  const remove = (item: HomeReading) => {
    setRemoveError(!homeService.remove(item.record));
    setRecords(records.filter((r) => r.record.identity !== item.record.identity));
  };
  return (
    <div className={`home-page ${capabilities.notes ? '' : 'home-without-notes'}`}>
      {featureNotice && (
        <Status action={<button onClick={() => setFeatureNotice(false)}>知道了</button>}>
          此功能在当前版本暂未开放
        </Status>
      )}
      <header className="home-heading">
        <h1>我的知识空间</h1>
        <form
          className="home-quick-search"
          aria-label="首页搜索"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="quick-search-input">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="首页关键词或问题"
              aria-invalid={!!validation}
              aria-describedby={validation ? 'home-query-error' : undefined}
              type="text"
              placeholder="搜索知识库"
              value={draft}
              onChange={(e) => setDraft(normalizeQuickSearch(e.target.value))}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (!/[\r\n]/.test(text)) return;
                e.preventDefault();
                const input = e.currentTarget;
                const start = input.selectionStart ?? draft.length;
                const end = input.selectionEnd ?? start;
                const pasted = normalizeQuickSearch(text);
                setDraft(draft.slice(0, start) + pasted + draft.slice(end));
                requestAnimationFrame(() =>
                  input.setSelectionRange(start + pasted.length, start + pasted.length),
                );
              }}
              onKeyDown={(e) => {
                if (
                  shouldSubmitKey({
                    key: e.key,
                    shiftKey: e.shiftKey,
                    isComposing: e.nativeEvent.isComposing,
                    keyCode: e.nativeEvent.keyCode,
                  })
                ) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          </div>
          <button className="primary" type="submit">
            搜索
            <ArrowRight size={17} />
          </button>
          {validation && (
            <p id="home-query-error" role="alert">
              {validation}
            </p>
          )}
        </form>
        {capabilities.notes && (
          <Link className="button home-new-note" to="/notes/new">
            <Plus size={17} />
            新建笔记
          </Link>
        )}
      </header>
      {(storageUnavailable() || getScenario() === 'storage') && (
        <Status>当前环境无法保存阅读记录与偏好，仍可继续查找和阅读。</Status>
      )}
      {library.error && (
        <Status error action={<button onClick={library.retry}>重试资料列表</button>}>
          资料列表暂未载入，请重试。
        </Status>
      )}
      {library.data?.total === 0 && (
        <Status action={<button onClick={library.retry}>刷新知识库</button>}>
          知识库还是空的。通过已有导入流程添加资料后，就可以开始检索和阅读。
        </Status>
      )}
      <div className="home-content">
        <section className="home-reading" aria-label="继续阅读">
          <div className="section-heading">
            <h2>继续阅读</h2>
            <Link to="/library?tab=recent">
              查看最近阅读 <ArrowRight size={15} />
            </Link>
          </div>
          {readingError && (
            <Status
              action={<button onClick={() => setReadingRetry((n) => n + 1)}>重新核查</button>}
            >
              {readingError}
            </Status>
          )}
          {removeError && <Status>本次已移除，但当前环境无法保存这项变更。</Status>}
          {!records.length ? (
            <div className="home-onboarding">
              <BookOpen size={24} />
              <div>
                <h3>从知识库开始阅读</h3>
                <p>还没有阅读记录，选一篇感兴趣的资料开始。</p>
              </div>
              <Link className="text-button" to="/library">
                浏览知识库 <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="reading-overview">
              {records.slice(0, 4).map((item, i) =>
                i === 0 ? (
                  <article className="main-reading-card" key={item.record.identity}>
                    <div className="reading-card-kicker">
                      <BookOpen size={17} />
                      最近一次阅读 <Bookmark size={27} />
                    </div>
                    <h3>
                      {item.status === 'invalid'
                        ? item.record.title
                        : (item.document?.title ?? item.record.title)}
                    </h3>
                    <p className="reading-chapter">
                      <Bookmark size={16} />
                      {chapterText(item)}
                    </p>
                    <div className="reading-card-footer">
                      <time dateTime={new Date(item.record.openedAt).toISOString()}>
                        <Clock3 size={14} />
                        {new Date(item.record.openedAt).toLocaleString(undefined, {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                      {item.status === 'invalid' ? (
                        <button className="text-button" onClick={() => remove(item)}>
                          从最近阅读移除
                        </button>
                      ) : (
                        openReading(item, '继续阅读')
                      )}
                    </div>
                  </article>
                ) : (
                  <article className="compact-reading-row" key={item.record.identity}>
                    <FileText size={20} />
                    <div>
                      <h3>
                        {item.status === 'invalid'
                          ? item.record.title
                          : (item.document?.title ?? item.record.title)}
                      </h3>
                      <p>{chapterText(item)}</p>
                      <time>
                        {new Date(item.record.openedAt).toLocaleString(undefined, {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
                    {item.status === 'invalid' ? (
                      <button className="text-button" onClick={() => remove(item)}>
                        移除记录
                      </button>
                    ) : (
                      openReading(item, '继续阅读')
                    )}
                  </article>
                ),
              )}
            </div>
          )}
        </section>
        {capabilities.notes && <HomeNotes />}
        <section className="home-concepts" aria-label="探索概念">
          <div className="section-heading">
            <h2>探索概念</h2>
            <Network size={20} />
          </div>
          <p className="muted">来自最近阅读的资料</p>
          {readingLoading || concepts.loading ? (
            <Status>正在整理本文概念…</Status>
          ) : concepts.error ||
            (concepts.data &&
              concepts.data.total > 0 &&
              concepts.data.failed === concepts.data.total) ? (
            <Status error action={<button onClick={concepts.retry}>重试概念</button>}>
              最近资料的概念暂未载入。
            </Status>
          ) : (
            <>
              {!!concepts.data?.failed && (
                <Status action={<button onClick={concepts.retry}>重试概念</button>}>
                  部分资料暂未载入。
                </Status>
              )}
              {chosen ? (
                <>
                  <div className="concept-tags">
                    {concepts.data?.items.map((item) => (
                      <button
                        key={item.concept.id}
                        aria-pressed={chosen.concept.id === item.concept.id}
                        onClick={() => setSelected(item.concept.id)}
                      >
                        {item.concept.name}
                      </button>
                    ))}
                  </div>
                  <div className="concept-preview">
                    <p className="eyebrow">当前概念</p>
                    <h3>{chosen.concept.name}</h3>
                    <p>来自本次最近资料中的 {chosen.articles.length} 篇文章</p>
                    {chosen.articles.slice(0, 2).map((d) => (
                      <Link key={d.identity} to={`/documents/${d.id}`} state={{ from: '/' }}>
                        <BookOpen size={15} />
                        {d.title}
                      </Link>
                    ))}
                    <Link
                      className="button primary"
                      to={graphPath(chosen.concept.id)}
                      state={{ homeEntry: true }}
                    >
                      打开图谱 <ArrowRight size={16} />
                    </Link>
                  </div>
                </>
              ) : (
                <div className="home-concept-empty">
                  <Network size={24} />
                  <p>
                    {!records.length
                      ? '先阅读一篇文章，或直接查找概念。'
                      : readingError
                        ? '暂时无法确认最近资料的概念，请稍后重新核查。'
                        : '最近阅读的资料暂无关联概念。'}
                  </p>
                </div>
              )}
            </>
          )}
          <Link className="text-button" to="/graph" state={{ homeEntry: true }}>
            查找其他概念 <ArrowRight size={15} />
          </Link>
        </section>
      </div>
    </div>
  );
}
