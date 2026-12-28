import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Search as SearchIcon, ArrowRight, Sparkles, Square } from 'lucide-react';
import type { Answer, SearchResult, Source } from '../types';
import { service, isDemo } from '../services';
import { citationMap, RequestGate, shouldSubmitKey } from '../lib/logic';
import { readStore, writeStore } from '../lib/storage';
import { Drawer, Empty, OpenSource, Status } from '../components/ui';
import { SourcePanel } from '../components/SourcePanel';
import { SourceBadge } from '../components/SourceBadge';
import { consumeHomeSubmission, type HomeSubmission } from '../lib/search-handoff';
type Mode = 'search' | 'ask';
interface Result {
  query: string;
  items?: SearchResult[];
  answer?: Answer;
}
interface Cache {
  input: string;
  search?: Result;
  ask?: Result;
  scroll: number;
}
export function SearchPage() {
  const location = useLocation(),
    navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('mode') === 'ask' ? 'ask' : 'search';
  const [cache, setCache] = useState<Cache>(() =>
    readStore('search', { input: '', scroll: 0 }, true),
  );
  const [input, setInput] = useState(cache.input);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle'),
    [error, setError] = useState(''),
    [long, setLong] = useState(false),
    [source, setSource] = useState<Source>(),
    [expanded, setExpanded] = useState<string[]>([]);
  const [handoffNotice, setHandoffNotice] = useState('');
  const busy = useRef(false);
  const gate = useRef(new RequestGate()),
    abort = useRef<AbortController | undefined>(undefined),
    timers = useRef<ReturnType<typeof setTimeout>[]>([]),
    inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef(cache.scroll);
  const cacheRef = useRef(cache);
  cacheRef.current = { ...cache, input };
  const active = cache[mode];
  useEffect(() => {
    document.title = '搜索与提问 · Neural Garden';
    if (abort.current?.signal.aborted) {
      busy.current = false;
      setState('idle');
    }
    // App resets the new route to the top before this frame runs. Its scroll
    // event must not replace the saved return position that we intend to restore.
    const restoreScroll = cache.scroll;
    const initialFrame = requestAnimationFrame(() => window.scrollTo(0, restoreScroll));
    const scroll = () => {
      scrollRef.current = window.scrollY;
    };
    window.addEventListener('scroll', scroll);
    return () => {
      gate.current.cancel();
      cancelAnimationFrame(initialFrame);
      busy.current = false;
      abort.current?.abort();
      timers.current.forEach(clearTimeout);
      writeStore('search', { ...cacheRef.current, scroll: scrollRef.current }, true);
      window.removeEventListener('scroll', scroll);
    };
  }, []);
  useEffect(() => {
    writeStore('search', { ...cache, input }, true);
  }, [cache, input]);
  const stop = () => {
    gate.current.cancel();
    abort.current?.abort();
    timers.current.forEach(clearTimeout);
    setState('idle');
    setLong(false);
    busy.current = false;
  };
  const submit = async (value = input, selectedMode = mode) => {
    const q = value.trim();
    if (busy.current) return;
    if (!q || q.length > 200) {
      setError('请输入 1～200 个字符，空白内容不能提交。');
      setState('error');
      inputRef.current?.focus();
      return;
    }
    const request = gate.current.next();
    busy.current = true;
    setHandoffNotice('');
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setSource(undefined);
    setExpanded([]);
    setState('loading');
    setError('');
    setLong(false);
    timers.current.forEach(clearTimeout);
    timers.current = [
      setTimeout(() => {
        if (gate.current.current(request)) setLong(true);
      }, 10000),
      setTimeout(() => {
        if (gate.current.current(request)) {
          gate.current.cancel();
          busy.current = false;
          controller.abort();
          setState('error');
          setError('请求超时，输入已保留，请重试。');
        }
      }, 60000),
    ];
    try {
      const result: Result =
        selectedMode === 'search'
          ? {
              query: q,
              items: (await service.search(q, controller.signal))
                .filter(
                  (v, i, a) =>
                    a.findIndex(
                      (s) =>
                        s.documentId === v.documentId &&
                        s.chunkId === v.chunkId &&
                        s.version === v.version,
                    ) === i,
                )
                .slice(0, 5),
            }
          : { query: q, answer: await service.answer(q, controller.signal) };
      if (gate.current.current(request)) {
        setCache((prev) => ({
          ...prev,
          input: value,
          [selectedMode]: result,
          scroll: window.scrollY,
        }));
        setState('idle');
      }
    } catch (e) {
      if (gate.current.current(request)) {
        busy.current = false;
        setError((e as Error).message);
        setState('error');
      }
    } finally {
      if (gate.current.current(request)) {
        timers.current.forEach(clearTimeout);
        busy.current = false;
        setLong(false);
      }
    }
  };
  const submission = location.state?.homeSubmission as HomeSubmission | undefined;
  useEffect(() => {
    if (!submission) return;
    // StrictMode probes effects with setup/cleanup/setup. Consume and start only
    // after that probe, so cleanup cannot abort the one permitted handoff.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (!consumeHomeSubmission(submission)) {
        if (!cache[submission.mode]) {
          if (!cache.input) setInput(submission.query);
          setHandoffNotice('这次提交已处理，输入已保留，可点击搜索或提问重新执行。');
        }
        return;
      }
      setInput(submission.query);
      setCache((prev) => ({ ...prev, input: submission.query, [submission.mode]: undefined }));
      writeStore(
        'search',
        { ...cacheRef.current, input: submission.query, [submission.mode]: undefined },
        true,
      );
      navigate(location.pathname + location.search, {
        replace: true,
        state: { ...location.state, homeSubmission: { ...submission, consumed: true } },
      });
      void submit(submission.query, submission.mode);
    });
    return () => {
      active = false;
    };
  }, [submission?.id]);

  const switchMode = (next: Mode) => {
    stop();
    setSource(undefined);
    setParams(next === 'ask' ? { mode: 'ask' } : {});
    setError('');
  };
  const mapping = active?.answer ? citationMap(active.answer) : undefined;
  useEffect(() => {
    setSource(undefined);
  }, [mode, active]);
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    const resize = () => {
      element.style.height = 'auto';
      element.style.height = `${Math.min(112, Math.max(64, element.scrollHeight))}px`;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [input, source]);
  return (
    <div className={`search-page page ${source ? 'has-source' : ''}`}>
      <header className="search-heading">
        <h1>搜索与提问</h1>
      </header>
      <div className="search-workspace">
        <div className="tabs" aria-label="搜索模式">
          <button
            className={mode === 'search' ? 'active' : ''}
            aria-pressed={mode === 'search'}
            onClick={() => switchMode('search')}
          >
            <SearchIcon size={17} />
            找资料
          </button>
          <button
            className={mode === 'ask' ? 'active' : ''}
            aria-pressed={mode === 'ask'}
            onClick={() => switchMode('ask')}
          >
            <Sparkles size={17} />
            问知识库
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="sr-only" htmlFor="query">
            {mode === 'search' ? '输入关键词或问题' : '输入你的问题'}
          </label>
          <textarea
            id="query"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={state === 'loading'}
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
                void submit();
              }
            }}
            placeholder={
              mode === 'search'
                ? '想找些什么？输入关键词，或描述一个问题…'
                : '向自己的知识库提一个问题…'
            }
            rows={2}
          />
          <div className="search-footer">
            <span className={input.trim().length > 200 ? 'danger-text' : 'muted'}>
              {input.length}/200{' '}
              <span className="keyboard-hint"> · Enter 提交，Shift + Enter 换行</span>
            </span>
            {state === 'loading' ? (
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  stop();
                }}
              >
                <Square size={14} />
                停止等待
              </button>
            ) : (
              <button className="primary" type="submit">
                {mode === 'search' ? '搜索' : '提问'}
                <ArrowRight size={17} />
              </button>
            )}
          </div>
        </form>
      </div>
      {state === 'loading' && (
        <Status>
          {mode === 'search' ? '正在查找资料…' : '正在生成回答…'}
          {long && <p>处理时间较长，你可以继续等待或停止等待。</p>}
        </Status>
      )}
      {handoffNotice && state === 'idle' && <Status>{handoffNotice}</Status>}
      {state === 'error' && (
        <Status error action={<button onClick={() => void submit()}>重试</button>}>
          {error}
        </Status>
      )}
      {!active && state === 'idle' && (
        <>
          <div className="suggestions">
            <span>输入关键词查找资料，或切换到问知识库。以下为示例：</span>
            {['如何构建个人知识库？', '语义检索与关键词检索', 'HashSet 如何判断重复元素？'].map(
              (q) => (
                <button
                  key={q}
                  onClick={() => {
                    setInput(q);
                    inputRef.current?.focus();
                  }}
                >
                  {q}
                  <ArrowUpRight size={13} />
                </button>
              ),
            )}
          </div>
        </>
      )}
      {active && state === 'idle' && (
        <section className="results">
          <div className="section-heading">
            <h2>
              {mode === 'search'
                ? `返回 ${active.items?.length ?? 0} 个相关片段`
                : '来自知识库的回答'}
            </h2>
            <span className="muted">{mode === 'search' ? '按相关程度排列' : '单次提问'}</span>
          </div>
          <p className="result-query">
            {mode === 'ask' ? '你的问题' : '查找内容'}：{active.query}
          </p>
          {mode === 'search' &&
            (active.items?.length ? (
              active.items.map((item) => (
                <article className="result-item" key={item.id}>
                  <h3>
                    <OpenSource source={item} className="title-button" showArrow={false}>
                      {item.title}
                    </OpenSource>
                  </h3>
                  <p className="summary">
                    <span>相关摘要</span>
                    {item.summary}
                  </p>
                  <div className="excerpt">
                    <small>原文片段</small>
                    <p>
                      {highlight(
                        expanded.includes(item.id) ? item.excerpt : item.excerpt.slice(0, 200),
                        active.query,
                      )}
                    </p>
                    {item.excerpt.length > 200 && (
                      <button
                        className="text-button"
                        onClick={() =>
                          setExpanded((a) =>
                            a.includes(item.id)
                              ? a.filter((id) => id !== item.id)
                              : [...a, item.id],
                          )
                        }
                      >
                        {expanded.includes(item.id) ? '收起片段' : '展开片段'}
                      </button>
                    )}
                    <footer className="excerpt-source">
                      <span>{item.title}</span>
                      <SourceBadge state="unknown" />
                    </footer>
                  </div>
                  <div className="result-actions">
                    <OpenSource source={item} />
                    <button className="text-button" onClick={() => setSource(item)}>
                      查看证据
                    </button>
                  </div>
                </article>
              ))
            ) : (
              <Empty title="没有找到相关资料">换一个关键词，或尝试更具体的描述。</Empty>
            ))}
          {mode === 'ask' && active.answer && (
            <div className="answer-area">
              {!mapping?.valid ? (
                <Status error action={<button onClick={() => void submit()}>重试</button>}>
                  引用信息异常，请重试。
                </Status>
              ) : (
                <>
                  {active.answer.status === 'insufficient_evidence' ? (
                    <Empty
                      title="现有资料不足以回答这个问题"
                      action={
                        <button
                          onClick={() => {
                            switchMode('search');
                            setInput(active.query);
                          }}
                        >
                          用这个问题找资料 <ArrowRight size={15} />
                        </button>
                      }
                    />
                  ) : (
                    active.answer.claims.map((c, i) => (
                      <p className="claim" key={i}>
                        {c.text}
                        {c.source_ids.map((id) => (
                          <button
                            className="citation"
                            key={id}
                            aria-label={`引用 ${mapping.map.get(id)!.number}`}
                            onClick={() => setSource(mapping.map.get(id)!.source)}
                          >
                            [{mapping.map.get(id)!.number}]
                          </button>
                        ))}
                      </p>
                    ))
                  )}
                  {active.answer.sources.length > 0 && (
                    <div className="answer-sources">
                      <h3>参考来源</h3>
                      {active.answer.sources.map((s) => (
                        <button key={s.id} onClick={() => setSource(s)}>
                          <span className="source-number">{mapping.map.get(s.id)!.number}</span>
                          <span>{s.title}</span>
                          <ArrowUpRight size={15} />
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="answer-disclaimer">
                    回答由 AI 根据库内资料生成，可点击引用核查。
                    {isDemo ? '当前为演示回答。' : ''}
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      )}
      {source && (
        <Drawer
          desktop
          className="search-source-panel"
          title="参考来源"
          onClose={() => setSource(undefined)}
        >
          <SourcePanel source={source} />
        </Drawer>
      )}
    </div>
  );
}
function highlight(text: string, query: string) {
  const term = query.trim();
  if (!term) return text;
  const index = text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  return index < 0 ? (
    text
  ) : (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  );
}
