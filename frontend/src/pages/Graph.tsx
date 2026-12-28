import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Network,
  Search,
  ArrowLeft,
  Minus,
  Plus,
  Maximize2,
  RotateCcw,
  List,
  X,
} from 'lucide-react';
import type {
  GraphExploreState,
  Neighborhood,
  Relation,
  ArticleOrigin,
  GraphReturn,
} from '../graph-types';
import { service, getScenario } from '../services';
import { useWorkspace } from '../context';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useGraphRead } from '../lib/useGraphRead';
import {
  boundNeighborhood,
  evidenceLabels,
  filteredGraph,
  graphPath,
  initialPositions,
  relationTypeLabel,
} from '../lib/graph';
import { rememberGraph, restoreGraph, graphSelection } from '../lib/graph-session';
import { shouldSubmitKey } from '../lib/logic';
import { Drawer, Empty, Status } from '../components/ui';
import { ConceptDetails, RelationDetails, GraphReadStatus } from '../components/GraphDetails';
import { GraphCanvas } from '../components/GraphCanvas';
import { GraphCanvasBoundary } from '../components/GraphCanvasBoundary';
import { GraphOverview } from '../components/GraphOverview';
import { readStore, writeStore } from '../lib/storage';
interface RouteState {
  graphRestore?: GraphExploreState;
  graphPrevious?: string[];
  articleOrigin?: ArticleOrigin;
  homeEntry?: boolean;
}
const defaultView = () =>
  window.matchMedia('(max-width:1023px)').matches ? ('list' as const) : ('graph' as const);
export function GraphPage() {
  const location = useLocation(),
    navigate = useNavigate();
  const { scenarioTick, setReaderPanelOpen } = useWorkspace();
  const params = new URLSearchParams(location.search),
    routeCenter = params.get('center') ?? '',
    routeRelation = params.get('relation') ?? '';
  const showingOverview = !routeCenter;
  const routeState = (location.state ?? {}) as RouteState;
  const [graph, setGraph] = useState<Neighborhood>(),
    [explore, setExplore] = useState<GraphExploreState>(),
    [query, setQuery] = useState(() => readStore('graph-query', '', true)),
    [submitted, setSubmitted] = useState(''),
    [validation, setValidation] = useState(''),
    [message, setMessage] = useState(''),
    [group, setGroup] = useState<Relation[]>(),
    [loading, setLoading] = useState(false),
    [slow, setSlow] = useState(false),
    [error, setError] = useState(''),
    [layoutMs, setLayoutMs] = useState<number>();
  const gate = useRef(0),
    controller = useRef<AbortController | null>(null),
    live = useRef({ graph, explore, location });
  live.current = { graph, explore, location };
  const loaded = useRef(''),
    startLayout = useRef(0);
  const requested = useRef<{ id: string; push: boolean } | undefined>(undefined);
  const wide = useMediaQuery('(min-width:1440px)');
  const search = useGraphRead(
    (signal) => service.graph.concepts(submitted, signal),
    JSON.stringify([submitted, scenarioTick]),
    !!submitted,
  );
  useEffect(() => {
    document.title = '知识图谱 · Neural Garden';
  }, []);
  const currentPath = explore ? graphPath(explore.center, graphSelection(explore)) : '/graph';
  useEffect(() => {
    if (explore && graph && graph.center === routeCenter)
      rememberGraph(location.key, explore, routeState.graphPrevious);
  }, [explore, location.key, graph, routeCenter]);
  useEffect(() => {
    setReaderPanelOpen(!showingOverview && (!!explore?.selected || !!group));
    return () => setReaderPanelOpen(false);
  }, [explore?.selected, group, showingOverview, setReaderPanelOpen]);
  function cancel() {
    gate.current++;
    controller.current?.abort();
    setLoading(false);
    setSlow(false);
    setError('已停止等待，可重新加载。');
    const current = live.current;
    if (
      !showingOverview &&
      current.explore &&
      new URLSearchParams(current.location.search).get('center') !== current.explore.center
    )
      navigate(graphPath(current.explore.center, graphSelection(current.explore)), {
        replace: true,
        state: { ...current.location.state, graphRestore: current.explore },
      });
  }
  const load = useCallback(
    async (id: string, push = false) => {
      const serial = ++gate.current;
      requested.current = { id, push };
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const old = live.current;
      const hadCenter = !!new URLSearchParams(old.location.search).get('center');
      setLoading(true);
      setSlow(false);
      setError('');
      setGroup(undefined);
      const hint = setTimeout(() => {
        if (serial === gate.current) setSlow(true);
      }, 10000);
      const timeout = setTimeout(() => {
        if (serial === gate.current) {
          gate.current++;
          abort.abort();
          setLoading(false);
          setSlow(false);
          setError('等待已超过 30 秒，请重试。');
          if (
            old.explore &&
            hadCenter &&
            new URLSearchParams(old.location.search).get('center') !== old.explore.center
          )
            navigate(graphPath(old.explore.center, graphSelection(old.explore)), {
              replace: true,
              state: { ...old.location.state, graphRestore: old.explore },
            });
        }
      }, 30000);
      try {
        const data = boundNeighborhood(await service.graph.neighborhood(id, abort.signal));
        if (data.center !== id) throw new Error('返回的中心概念不匹配，请重新查找。');
        if (serial !== gate.current) return;
        startLayout.current = performance.now();
        const target = push
          ? undefined
          : (restoreGraph(live.current.location.key, id) ??
            (live.current.location.state as RouteState)?.graphRestore);
        const selectedRelation = push
          ? ''
          : new URLSearchParams(live.current.location.search).get('relation');
        const selected = selectedRelation
          ? data.relations.some((r) => r.id === selectedRelation)
            ? { kind: 'relation' as const, id: selectedRelation }
            : undefined
          : target?.selected;
        const next: GraphExploreState = {
          filter: 'all',
          view: defaultView(),
          viewport: { x: 0, y: 0, zoom: 1 },
          ...target,
          center: id,
          positions: {
            ...initialPositions(data.nodes, id),
            ...(target?.graphVersion === data.version ? target.positions : {}),
          },
          graphVersion: data.version,
          selected,
          origin: (live.current.location.state as RouteState)?.homeEntry
            ? undefined
            : (target?.origin ??
              (push && hadCenter ? old.explore?.origin : undefined) ??
              (live.current.location.state as RouteState)?.articleOrigin),
        };
        if (
          next.selected &&
          !data.nodes.some((n) => next.selected?.kind === 'concept' && n.id === next.selected.id) &&
          !data.relations.some(
            (r) => next.selected?.kind === 'relation' && r.id === next.selected.id,
          )
        )
          next.selected = undefined;
        setMessage(selectedRelation && !selected ? '这条关系已不可用，已保留当前中心。' : '');
        setGraph(data);
        setExplore(next);
        loaded.current = id;
        if (push) {
          if (old.explore && hadCenter)
            rememberGraph(
              old.location.key,
              old.explore,
              (old.location.state as RouteState)?.graphPrevious,
            );
          const previous = (old.location.state as RouteState)?.graphPrevious ?? [];
          navigate(graphPath(id), {
            state: {
              graphPrevious:
                old.explore && hadCenter ? [...previous, old.location.key].slice(-10) : [],
              articleOrigin: next.origin,
              homeEntry: (old.location.state as RouteState)?.homeEntry,
            },
          });
        } else if (selectedRelation && !selected)
          navigate(graphPath(id), { replace: true, state: live.current.location.state });
      } catch (e) {
        if (serial !== gate.current) return;
        setError((e as Error).message);
        if (!push && old.graph && old.explore && id !== old.graph.center) {
          loaded.current = old.graph.center;
          navigate(graphPath(old.explore.center, graphSelection(old.explore)), {
            replace: true,
            state: { ...old.location.state, graphRestore: old.explore },
          });
        }
      } finally {
        clearTimeout(hint);
        clearTimeout(timeout);
        if (serial === gate.current) {
          setLoading(false);
          setSlow(false);
        }
      }
    },
    [navigate],
  );
  useEffect(() => {
    if (!routeCenter) return;
    if (loaded.current === routeCenter && graph?.center === routeCenter) {
      const saved =
        restoreGraph(location.key, routeCenter) ?? (location.state as RouteState)?.graphRestore;
      if (saved) setExplore(saved);
      return;
    }
    void load(routeCenter);
  }, [routeCenter, location.key]);
  const previousScenario = useRef(scenarioTick);
  useEffect(() => {
    if (previousScenario.current !== scenarioTick) {
      previousScenario.current = scenarioTick;
      if (routeCenter) void load(routeCenter);
    }
  }, [scenarioTick]);
  useEffect(
    () => () => {
      gate.current++;
      controller.current?.abort();
    },
    [],
  );
  useLayoutEffect(() => {
    if (!graph || loading) return;
    const frame = requestAnimationFrame(() => setLayoutMs(performance.now() - startLayout.current));
    return () => cancelAnimationFrame(frame);
  }, [graph, loading]);
  function update(patch: Partial<GraphExploreState>) {
    if (loading) return;
    setExplore((s) => (s ? { ...s, ...patch } : s));
  }
  function select(kind: 'concept' | 'relation', id: string) {
    if (loading) return;
    setGroup(undefined);
    const next = { ...explore!, selected: { kind, id } };
    setExplore(next);
    navigate(graphPath(next.center, kind === 'relation' ? id : undefined), {
      replace: true,
      state: { ...routeState, graphRestore: next },
    });
  }
  function clear() {
    setGroup(undefined);
    if (!explore) return;
    const next = { ...explore, selected: undefined };
    setExplore(next);
    navigate(graphPath(next.center), {
      replace: true,
      state: { ...routeState, graphRestore: next },
    });
  }
  function center(id: string) {
    if (id === explore?.center) {
      if (showingOverview) {
        navigate(graphPath(id), { state: { graphRestore: explore } });
        return;
      }
      if (loading) {
        cancel();
        setError('');
      }
      return;
    }
    void load(id, true);
  }
  function overview() {
    gate.current++;
    controller.current?.abort();
    setLoading(false);
    setSlow(false);
    setError('');
    setMessage('');
    setGroup(undefined);
    setValidation('');
    setSubmitted('');
    navigate('/graph?view=overview');
  }
  const visible = graph && explore ? filteredGraph(graph, explore.filter) : undefined;
  const context: GraphReturn | undefined = explore
    ? {
        path: currentPath,
        state: explore,
        routeState: location.state,
        historyIndex: window.history.state?.idx,
      }
    : undefined;
  const selectedConcept =
    explore?.selected?.kind === 'concept'
      ? graph?.nodes.find((n) => n.id === explore.selected?.id)
      : undefined;
  const selectedRelation =
    explore?.selected?.kind === 'relation'
      ? graph?.relations.find((r) => r.id === explore.selected?.id)
      : undefined;
  function zoom(factor: number) {
    if (explore)
      update({
        viewport: {
          ...explore.viewport,
          zoom: Math.min(2.5, Math.max(0.45, explore.viewport.zoom * factor)),
        },
      });
  }
  function fit() {
    if (!visible || !explore) return;
    const points = visible.nodes.map((n) => explore.positions[n.id]);
    const minX = Math.min(...points.map((p) => p.x)) - 100,
      maxX = Math.max(...points.map((p) => p.x)) + 100,
      minY = Math.min(...points.map((p) => p.y)) - 55,
      maxY = Math.max(...points.map((p) => p.y)) + 55;
    const z = Math.max(0.45, Math.min(2, 900 / (maxX - minX), 530 / (maxY - minY)));
    update({
      viewport: { zoom: z, x: (500 - (minX + maxX) / 2) * z, y: (310 - (minY + maxY) / 2) * z },
    });
  }
  return (
    <div
      className={`graph-page ${!showingOverview && wide && (explore?.selected || group) ? 'with-details' : ''}`}
      data-layout-ms={layoutMs?.toFixed(1)}
    >
      <header className="graph-page-heading">
        <div>
          <p className="page-kicker">FOLLOW THE CONNECTIONS</p>
          <h1>知识图谱</h1>
          <p>从一个概念出发，让理解慢慢相连。</p>
        </div>
        {routeState.homeEntry && (
          <Link className="text-button" to="/">
            ← 返回我的知识空间
          </Link>
        )}
        {!showingOverview && (
          <button className="text-button" onClick={overview}>
            <Network size={16} /> 全局预览
          </button>
        )}
        {!showingOverview && explore?.origin && (
          <Link
            className="text-button"
            to={explore.origin.path}
            state={{
              from: currentPath,
              restoreReading: explore.origin.reading,
              graphReturn: context,
            }}
          >
            ← 返回原文章
          </Link>
        )}
      </header>
      <form
        className="concept-search"
        onSubmit={(e) => {
          e.preventDefault();
          const text = query.trim();
          if (!text || text.length > 100) {
            setValidation('请输入 1～100 个字符的概念名称或别名。');
            return;
          }
          setValidation('');
          setSubmitted(text);
          search.retry();
        }}
      >
        <Search size={19} />
        <input
          aria-label="查找概念或别名"
          placeholder="查找概念或别名，例如：知识检索"
          value={query}
          maxLength={120}
          onChange={(e) => {
            setQuery(e.target.value);
            writeStore('graph-query', e.target.value, true);
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !shouldSubmitKey({
                key: e.key,
                shiftKey: e.shiftKey,
                isComposing: e.nativeEvent.isComposing,
                keyCode: e.nativeEvent.keyCode,
              })
            ) {
              e.preventDefault();
            }
          }}
        />
        <button className="primary">查找</button>
      </form>
      {validation && <Status error>{validation}</Status>}
      {!!submitted && (
        <section className="concept-candidates" aria-label="概念查找结果">
          <header>
            <span>“{submitted}” 的查找结果</span>
            <button
              className="icon-button"
              aria-label="收起查找结果"
              onClick={() => setSubmitted('')}
            >
              <X size={16} />
            </button>
          </header>
          <GraphReadStatus read={search} />
          {search.data?.items.map((c) => (
            <button
              key={c.id}
              className="concept-candidate"
              onClick={() => {
                setSubmitted('');
                center(c.id);
              }}
            >
              <span>
                <strong>{c.name}</strong>
                {c.aliases.filter((a) =>
                  a.toLocaleLowerCase().includes(submitted.toLocaleLowerCase()),
                ).length > 0 && (
                  <small>
                    别名：
                    {c.aliases
                      .filter((a) => a.toLocaleLowerCase().includes(submitted.toLocaleLowerCase()))
                      .join('、')}
                  </small>
                )}
              </span>
              {c.documentCount !== undefined && <small>{c.documentCount} 篇关联文章</small>}
            </button>
          ))}
          {search.data && !search.data.items.length && (
            <p>
              {search.data.empty ? '知识库暂无概念。' : '没有找到这个概念，试试其他名称或别名。'}
            </p>
          )}
          {search.data?.hasMore && <p>仅显示前 10 个候选，请缩小关键词范围。</p>}
        </section>
      )}
      {error && (
        <Status
          error
          action={
            <button
              onClick={() =>
                void load(requested.current?.id ?? routeCenter, requested.current?.push ?? false)
              }
            >
              重试
            </button>
          }
        >
          {error}
        </Status>
      )}
      {message && !showingOverview && <Status>{message}</Status>}
      {showingOverview && <GraphOverview onConcept={center} />}
      {(showingOverview || !graph) && loading && (
        <Status action={<button onClick={cancel}>停止等待</button>}>
          {slow ? '等待较长，仍在载入图谱…' : '正在载入图谱…'}
        </Status>
      )}
      {!showingOverview && graph && explore && visible && (
        <>
          <div className="graph-toolbar">
            <div className="graph-center">
              <Network size={18} />
              <strong>中心：{graph.nodes.find((n) => n.id === graph.center)?.name}</strong>
              {!!routeState.graphPrevious?.length && (
                <button className="text-button" onClick={() => navigate(-1)}>
                  <ArrowLeft size={15} />
                  上一中心
                </button>
              )}
            </div>
            <div className="graph-filters">
              <label>
                关系类型
                <select
                  aria-label="关系类型"
                  value={explore.filter}
                  onChange={(e) => {
                    update({ filter: e.target.value });
                  }}
                >
                  <option value="all">全部</option>
                  {[...new Set(graph.relations.map((r) => r.type || '未分类'))].sort().map((t) => (
                    <option key={t} value={t}>
                      {relationTypeLabel(t)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="segmented" aria-label="探索视图">
                <button
                  aria-pressed={explore.view === 'graph'}
                  className={explore.view === 'graph' ? 'active' : ''}
                  onClick={() => update({ view: 'graph' })}
                >
                  <Network size={15} />
                  图谱
                </button>
                <button
                  aria-pressed={explore.view === 'list'}
                  className={explore.view === 'list' ? 'active' : ''}
                  onClick={() => update({ view: 'list' })}
                >
                  <List size={15} />
                  列表
                </button>
              </div>
            </div>
          </div>
          <p className="graph-count" aria-live="polite">
            当前显示 {visible.nodes.length} 个概念、{visible.relations.length} 条关系{' '}
            <span>· 仅筛选当前子图</span>
          </p>
          {graph.truncated && (
            <Status>当前仅展示部分一跳关系，可查找相邻概念并以其为中心继续探索。</Status>
          )}
          <div className="graph-stage" aria-busy={loading}>
            <div inert={loading}>
              {explore.view === 'graph' && getScenario() !== 'graph-render-failure' ? (
                <>
                  <GraphCanvasBoundary
                    key={graph.center + scenarioTick}
                    onList={() => update({ view: 'list' })}
                  >
                    <GraphCanvas
                      graph={visible}
                      state={explore}
                      onChange={update}
                      onConcept={(id) => select('concept', id)}
                      onGroup={(items) =>
                        items.length === 1 ? select('relation', items[0].id) : setGroup(items)
                      }
                      onClear={clear}
                    />
                  </GraphCanvasBoundary>
                  <div className="canvas-controls">
                    <button
                      aria-label="缩小图谱"
                      onClick={() => zoom(1 / 1.2)}
                      disabled={explore.viewport.zoom <= 0.45}
                    >
                      <Minus size={17} />
                    </button>
                    <span>{Math.round(explore.viewport.zoom * 100)}%</span>
                    <button
                      aria-label="放大图谱"
                      onClick={() => zoom(1.2)}
                      disabled={explore.viewport.zoom >= 2.5}
                    >
                      <Plus size={17} />
                    </button>
                    <button onClick={fit}>
                      <Maximize2 size={16} />
                      适应画布
                    </button>
                    <button
                      onClick={() =>
                        update({
                          positions: initialPositions(graph.nodes, graph.center),
                          viewport: { x: 0, y: 0, zoom: 1 },
                        })
                      }
                    >
                      <RotateCcw size={16} />
                      重置布局
                    </button>
                  </div>
                </>
              ) : explore.view === 'graph' ? (
                <Empty
                  title="图谱显示失败，可切换列表继续查看"
                  action={<button onClick={() => update({ view: 'list' })}>切换列表</button>}
                />
              ) : (
                <div className="relation-list" aria-label="关系列表">
                  {visible.relations.map((r) => (
                    <article key={r.id} className={selectedRelation?.id === r.id ? 'selected' : ''}>
                      <div className="relation-endpoints">
                        <button onClick={() => select('concept', r.source)}>
                          {graph.nodes.find((n) => n.id === r.source)?.name}
                        </button>
                        <span aria-label="指向">→</span>
                        <button onClick={() => select('concept', r.target)}>
                          {graph.nodes.find((n) => n.id === r.target)?.name}
                        </button>
                      </div>
                      <button className="relation-open" onClick={() => select('relation', r.id)}>
                        {r.description}
                        <span>
                          {relationTypeLabel(r.type)} · {evidenceLabels[r.evidenceState]}
                        </span>
                        <strong>查看关系 →</strong>
                      </button>
                      <button
                        className="text-button"
                        disabled={r.target === graph.center}
                        onClick={() => center(r.target)}
                      >
                        以“{graph.nodes.find((n) => n.id === r.target)?.name}”为中心
                      </button>
                    </article>
                  ))}
                </div>
              )}
              {!visible.relations.length && (
                <div className="graph-empty">
                  <p>
                    {explore.filter === 'all'
                      ? '这个概念暂无一跳关系，仍可查看关联文章。'
                      : '当前类型没有匹配关系。'}
                  </p>
                  <button
                    onClick={() =>
                      explore.filter === 'all'
                        ? select('concept', graph.center)
                        : update({ filter: 'all' })
                    }
                  >
                    {explore.filter === 'all' ? '查看中心概念' : '清除筛选'}
                  </button>
                </div>
              )}
            </div>
            {loading && (
              <div className="graph-loading">
                <Status action={<button onClick={cancel}>停止等待</button>}>
                  {slow ? '等待较长，仍在载入新中心…' : '正在载入新中心…'}
                </Status>
              </div>
            )}
          </div>
          <p className="graph-disclaimer">
            关系由资料抽取整理，来源可用于核查，连线不代表结论已经验证。节点位置和距离不表示相关程度。
          </p>
        </>
      )}
      {!showingOverview && context && graph && (selectedConcept || selectedRelation || group) && (
        <Drawer
          desktop
          title={group ? '选择关系' : selectedConcept ? '概念详情' : '关系详情'}
          className="graph-detail-panel"
          onClose={clear}
        >
          {group ? (
            <div className="relation-choices">
              <p>这些概念间有 {group.length} 条独立关系，请选择要核查的一条。</p>
              {group.map((r) => (
                <button key={r.id} onClick={() => select('relation', r.id)}>
                  <strong>
                    {graph.nodes.find((n) => n.id === r.source)?.name} →{' '}
                    {graph.nodes.find((n) => n.id === r.target)?.name}
                  </strong>
                  <span>{r.description}</span>
                  <small>{relationTypeLabel(r.type)}</small>
                </button>
              ))}
            </div>
          ) : selectedConcept ? (
            <ConceptDetails
              key={selectedConcept.id}
              concept={selectedConcept}
              center={graph.center}
              onCenter={center}
              context={context}
            />
          ) : selectedRelation ? (
            <RelationDetails
              key={selectedRelation.id}
              relation={selectedRelation}
              graph={graph}
              context={context}
            />
          ) : null}
        </Drawer>
      )}
    </div>
  );
}
