import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Search, List, LayoutGrid } from 'lucide-react';
import type { DocumentItem, Page, Reading } from '../types';
import { service } from '../services';
import { readingService } from '../services/readings';
import { readingMatchesDocument, recentReadings } from '../lib/readings';
import { readings, readStore, writeStore } from '../lib/storage';
import { useWorkspace } from '../context';
import { date, timezone, Empty, Pagination, Status } from '../components/ui';
interface LibraryEntry {
  document?: DocumentItem;
  record?: Reading;
  invalid?: boolean;
}
export function LibraryPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1),
    tab = params.get('tab') === 'recent' ? 'recent' : 'all',
    sort = params.get('sort') === 'name' ? 'name' : 'updated';
  const [name, setName] = useState(() => readStore('library-name', '', true)),
    [draft, setDraft] = useState(name),
    [data, setData] = useState<Page<LibraryEntry>>(),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [view, setView] = useState<'list' | 'cards'>(() => readStore('library-view', 'list')),
    [viewError, setViewError] = useState(false);
  const { scenarioTick } = useWorkspace();
  const latest = useRef(0);
  const scrollKey = 'library-scroll';
  useEffect(() => {
    document.title = '知识库 · Neural Garden';
    return () => {
      writeStore(scrollKey, window.scrollY, true);
    };
  }, []);
  useEffect(() => {
    const id = ++latest.current;
    setData(undefined);
    setError('');
    const request: Promise<Page<LibraryEntry>> =
      tab === 'recent'
        ? readingService.recent(name, page).then((result) => ({
            ...result,
            items: result.items.map((entry) => ({
              document: entry.document,
              record: entry.record,
              invalid: entry.status === 'invalid',
            })),
          }))
        : service.documents({ name, sort, page, pageSize: 20 }).then((result) => ({
            ...result,
            items: result.items.map((document) => ({
              document,
              record: document.available
                ? recentReadings(readings(), 20).find((record) =>
                    readingMatchesDocument(record, document),
                  )
                : undefined,
            })),
          }));
    request
      .then((value) => {
        if (id === latest.current) {
          if (tab === 'recent' && page > Math.max(1, Math.ceil(value.total / 20))) {
            const next = new URLSearchParams(params);
            next.set('page', '1');
            setParams(next, { replace: true });
            return;
          }
          setData(value);
          requestAnimationFrame(() => {
            if (id === latest.current) window.scrollTo(0, readStore(scrollKey, 0, true));
          });
        }
      })
      .catch((e) => {
        if (id === latest.current) setError(e.message);
      });
    return () => {
      latest.current++;
    };
  }, [name, sort, page, tab, retry, scenarioTick]);
  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    Object.entries(values).forEach(([k, v]) => next.set(k, v));
    setParams(next);
    writeStore(scrollKey, 0, true);
  }
  return (
    <div className="page library-page">
      <div className="page-kicker">YOUR READING SHELF</div>
      <header className="page-heading">
        <div>
          <h1>知识库</h1>
          <p>值得保留的资料，值得再次阅读。</p>
        </div>
        <BookOpen className="heading-symbol" size={30} />
      </header>
      <div className="library-toolbar">
        <div className="tabs compact">
          <button
            aria-pressed={tab === 'all'}
            className={tab === 'all' ? 'active' : ''}
            onClick={() => update({ tab: 'all', page: '1' })}
          >
            全部文档
          </button>
          <button
            aria-pressed={tab === 'recent'}
            className={tab === 'recent' ? 'active' : ''}
            onClick={() => update({ tab: 'recent', page: '1' })}
          >
            最近阅读
          </button>
        </div>
        <form
          className="inline-search"
          onSubmit={(e) => {
            e.preventDefault();
            setName(draft.trim());
            writeStore('library-name', draft.trim(), true);
            update({ page: '1' });
          }}
        >
          <Search size={16} />
          <input
            aria-label="按文档名称查找"
            placeholder="按文档名称查找"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit">查找</button>
        </form>
        <select
          aria-label="文档排序"
          value={sort}
          onChange={(e) => update({ sort: e.target.value, page: '1' })}
          disabled={tab === 'recent'}
        >
          <option value="updated">更新时间 ↓</option>
          <option value="name">文档名称 ↑</option>
        </select>
      </div>
      <div className="library-view-toggle segmented" aria-label="文档视图">
        {(['list', 'cards'] as const).map((v) => (
          <button
            key={v}
            aria-pressed={view === v}
            className={view === v ? 'active' : ''}
            onClick={() => {
              setView(v);
              setViewError(!writeStore('library-view', v));
            }}
          >
            {v === 'list' ? <List size={16} /> : <LayoutGrid size={16} />}
            {v === 'list' ? '列表' : '卡片'}
          </button>
        ))}
      </div>
      {viewError && <Status>当前视图已切换，此环境无法保存视图偏好。</Status>}
      <section className="document-list">
        {error ? (
          <Status error action={<button onClick={() => setRetry((n) => n + 1)}>重试</button>}>
            {error}
          </Status>
        ) : !data ? (
          <Status>正在载入文档…</Status>
        ) : data.items.length === 0 ? (
          <Empty
            title={
              name
                ? '没有找到这个名称的文档'
                : tab === 'recent'
                  ? '还没有阅读记录'
                  : '知识库中还没有文档'
            }
            action={
              name ? (
                <button
                  onClick={() => {
                    setName('');
                    setDraft('');
                    writeStore('library-name', '', true);
                  }}
                >
                  清除筛选
                </button>
              ) : (
                <button onClick={() => setRetry((n) => n + 1)}>刷新</button>
              )
            }
          >
            {!name && tab === 'all' ? '请通过后端导入 Markdown 后刷新。' : undefined}
          </Empty>
        ) : (
          <>
            {view === 'list' && (
              <div className="document-table-head">
                <span>文档名称</span>
                <span title={`${tab === 'recent' ? '最近阅读' : '入库更新时间'} · ${timezone}`}>
                  {tab === 'recent' ? '最近阅读' : '更新时间'}
                </span>
                <span />
              </div>
            )}
            <div className={view === 'cards' ? 'document-shelf' : 'document-rows'}>
              {data.items.map((entry) => {
                const document = entry.invalid ? undefined : entry.document;
                const record = entry.record;
                const title = document?.title ?? record!.title;
                const className = `${view === 'cards' ? 'document-book-card' : 'document-row'}${entry.invalid ? ' is-unavailable' : ''}`;
                const key = record?.identity ?? document!.identity;
                const timestamp =
                  (tab === 'recent' || entry.invalid) && record
                    ? new Date(record.openedAt).toISOString()
                    : document!.updatedAt;
                const content = (
                  <>
                    <div>
                      <span className="document-icon">
                        <BookOpen size={18} />
                      </span>
                      <span>
                        <strong>{title}</strong>
                        <small>
                          {entry.invalid
                            ? '原资料已失效，无法继续阅读。'
                            : `Markdown 文档${!document?.available ? ' · 全文暂不可用' : ''}${record && document?.version !== record.version ? ' · 文档已更新' : ''}`}
                        </small>
                      </span>
                    </div>
                    <time title={`${tab === 'recent' ? '最近阅读' : '入库更新时间'} · ${timezone}`}>
                      {date(timestamp)}
                    </time>
                    <span className="row-action">
                      {entry.invalid ? '资料暂不可用' : record ? '继续阅读' : '打开'}
                      {!entry.invalid && <ArrowUpRight size={15} />}
                    </span>
                  </>
                );
                return entry.invalid ? (
                  <article className={className} key={key} aria-label={`${title}，资料暂不可用`}>
                    {content}
                  </article>
                ) : (
                  <Link
                    className={className}
                    key={key}
                    to={`/documents/${document!.id}`}
                    onClick={() => writeStore(scrollKey, window.scrollY, true)}
                    state={{
                      from: '/library' + location.search,
                      ...(record ? { restoreReading: record, expectedReading: record } : {}),
                    }}
                  >
                    {content}
                  </Link>
                );
              })}
            </div>
          </>
        )}
        {data && (
          <Pagination
            page={page}
            total={data.total}
            onChange={(n) => update({ page: String(n) })}
          />
        )}
      </section>
      <p className="small-muted">阅读记录保存在此浏览器，最多保留最近打开的 20 篇文档。</p>
    </div>
  );
}
