import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Layers3, Network, Search } from 'lucide-react';
import { service } from '../services';
import { useWorkspace } from '../context';
import { useGraphRead } from '../lib/useGraphRead';
import { GraphReadStatus } from './GraphDetails';
import { Empty, Pagination } from './ui';

const number = (value: number) => value.toLocaleString('zh-CN');
const positive = (value: string | null) =>
  /^\d+$/.test(value ?? '') && Number(value) > 0 ? Math.min(Number(value), 100000) : 1;

export function GraphOverview({ onConcept }: { onConcept: (id: string) => void }) {
  const location = useLocation(),
    navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const group = params.get('group') ?? '',
    name = params.get('name') ?? '';
  const overviewPage = positive(params.get('overviewPage')),
    page = positive(params.get('page'));
  const { scenarioTick } = useWorkspace();
  const [query, setQuery] = useState(name);
  useEffect(() => setQuery(name), [name, group]);
  const overview = useGraphRead(
    (signal) => service.graph.overview(overviewPage, signal),
    JSON.stringify([overviewPage, scenarioTick]),
    !group,
  );
  const detail = useGraphRead(
    (signal) => service.graph.groupConcepts(group, name, page, signal),
    JSON.stringify([group, name, page, scenarioTick]),
    !!group,
  );
  function go(patch: Record<string, string | undefined>) {
    const next = new URLSearchParams(location.search);
    next.set('view', 'overview');
    next.delete('center');
    next.delete('relation');
    for (const [key, value] of Object.entries(patch))
      value ? next.set(key, value) : next.delete(key);
    navigate('/graph?' + next);
  }
  if (group)
    return (
      <section className="graph-overview" aria-label="概念群浏览">
        <button
          className="text-button overview-back"
          onClick={() => go({ group: undefined, name: undefined, page: undefined })}
        >
          <ArrowLeft size={16} /> 返回全局预览
        </button>
        <GraphReadStatus read={detail} />
        {detail.data && (
          <>
            <header className="overview-heading">
              <div>
                <p className="eyebrow">概念群</p>
                <h2>{detail.data.name}</h2>
                <p>
                  {number(detail.data.conceptCount)} 个概念 · {number(detail.data.relationCount)}{' '}
                  条组内关系 · {number(detail.data.documentCount)} 篇关联文章
                </p>
              </div>
            </header>
            <form
              className="concept-search overview-filter"
              onSubmit={(event) => {
                event.preventDefault();
                go({ name: query.trim() || undefined, page: undefined });
              }}
            >
              <Search size={18} />
              <input
                aria-label="在此概念群中查找"
                placeholder="在此概念群中查找名称或别名"
                maxLength={100}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button className="primary">筛选</button>
            </form>
            <p className="overview-hint">
              每页最多 20 个概念。选择一个概念，查看它的一跳关系和原文来源。
            </p>
            <div className="overview-concepts">
              {detail.data.items.map((concept) => (
                <button key={concept.id} onClick={() => onConcept(concept.id)}>
                  <span>
                    <strong>{concept.name}</strong>
                    {concept.aliases.length > 0 && (
                      <small>别名：{concept.aliases.slice(0, 3).join('、')}</small>
                    )}
                  </span>
                  <span className="overview-concept-count">
                    {number(concept.documentCount ?? 0)} 篇文章 <ArrowUpRight size={16} />
                  </span>
                </button>
              ))}
            </div>
            {!detail.data.items.length && (
              <Empty title={name ? '这个概念群中没有匹配项' : '这一页没有概念'}>
                <span>
                  {name ? '试试其他名称，或清空筛选。' : '请返回上一页，或重新选择概念群。'}
                </span>
              </Empty>
            )}
            <Pagination
              page={page}
              total={detail.data.total}
              unit="个概念"
              onChange={(n) => go({ page: String(n) })}
            />
          </>
        )}
      </section>
    );
  return (
    <section className="graph-overview" aria-label="全局预览">
      <GraphReadStatus read={overview} />
      {overview.data && (
        <>
          <div className="overview-statistics" aria-label="全局图谱统计">
            <div>
              <span>概念</span>
              <strong>{number(overview.data.conceptCount)}</strong>
            </div>
            <div>
              <span>概念关系</span>
              <strong>{number(overview.data.relationCount)}</strong>
            </div>
            <div>
              <span>关联文章</span>
              <strong>{number(overview.data.documentCount)}</strong>
            </div>
            <div>
              <span>连接群</span>
              <strong>{number(overview.data.total)}</strong>
            </div>
          </div>
          <header className="overview-heading">
            <div>
              <p className="eyebrow">从全局走进局部</p>
              <h2>知识的连接，分组看更清楚</h2>
              <p>先选一个概念群，或从代表概念开始探索。</p>
            </div>
            <span className="overview-page-label">
              <Layers3 size={16} /> 每页最多 8 个概念群
            </span>
          </header>
          <div className="overview-groups">
            {overview.data.items.map((item, index) => (
              <article key={item.id} className={item.isolated ? 'is-isolated' : ''}>
                <div className="overview-group-top">
                  <span className="overview-group-symbol">
                    <Network size={22} />
                  </span>
                  <span>
                    {item.isolated
                      ? '暂无概念关系'
                      : `连接群 ${String((overviewPage - 1) * 8 + index + 1).padStart(2, '0')}`}
                  </span>
                  <strong>
                    {number(item.conceptCount)} <small>概念</small>
                  </strong>
                </div>
                <button
                  className="overview-group-title"
                  onClick={() => go({ group: item.id, page: undefined, name: undefined })}
                >
                  <h3 title={item.name}>{item.name}</h3>
                  <ArrowUpRight size={19} />
                </button>
                <p>
                  {number(item.relationCount)} 条组内关系 <span>·</span>{' '}
                  {number(item.documentCount)} 篇文章
                </p>
                <div className="overview-representatives" aria-label="代表概念">
                  {item.representatives.map((concept) => (
                    <button
                      key={concept.id}
                      title={concept.name}
                      onClick={() => onConcept(concept.id)}
                    >
                      {concept.name}
                      <ArrowUpRight size={12} />
                    </button>
                  ))}
                </div>
                <button
                  className="text-button overview-group-open"
                  onClick={() => go({ group: item.id, page: undefined, name: undefined })}
                >
                  查看这个概念群 <ArrowUpRight size={15} />
                </button>
              </article>
            ))}
          </div>
          {!overview.data.conceptCount && (
            <Empty title="知识库暂无概念">导入资料后，可在这里浏览概念之间的连接。</Empty>
          )}
          {overview.data.total > 0 && (
            <Pagination
              page={overviewPage}
              total={overview.data.total}
              pageSize={8}
              unit="个概念群"
              onChange={(n) => go({ overviewPage: String(n) })}
            />
          )}
          <p className="overview-hint">
            按概念之间的连接自动分组；组名取自代表概念，不是人工分类。选择概念后再展示局部连线。
            {overview.data.isolatedCount > 0 &&
              `另有 ${number(overview.data.isolatedCount)} 个暂无概念关系的概念，归入“待连接概念”。`}
          </p>
        </>
      )}
    </section>
  );
}
