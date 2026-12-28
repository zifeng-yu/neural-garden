import { useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  Concept,
  GraphReturn,
  Neighborhood,
  Relation,
  RelationEvidence,
} from '../graph-types';
import { evidenceLabels, relationTypeLabel } from '../lib/graph';
import { useGraphRead } from '../lib/useGraphRead';
import { service } from '../services';
import { useWorkspace } from '../context';
import { OpenSource, Status, Pagination } from './ui';
import { SourceBadge } from './SourceBadge';
export function GraphReadStatus({
  read,
}: {
  read: { loading: boolean; slow: boolean; error: string; retry: () => void; stop: () => void };
}) {
  if (read.loading)
    return (
      <Status action={<button onClick={read.stop}>停止等待</button>}>
        {read.slow ? '等待较长，仍在载入…' : '正在载入…'}
      </Status>
    );
  if (read.error)
    return (
      <Status error action={<button onClick={read.retry}>重试</button>}>
        {read.error}
      </Status>
    );
  return null;
}
export function ConceptDetails({
  concept,
  center,
  onCenter,
  context,
}: {
  concept: Concept;
  center: string;
  onCenter: (id: string) => void;
  context: GraphReturn;
}) {
  const [page, setPage] = useState(1);
  const { scenarioTick } = useWorkspace();
  const read = useGraphRead(
    (signal) => service.graph.conceptDocuments(concept.id, page, signal),
    JSON.stringify([concept.id, page, scenarioTick]),
  );
  return (
    <div className="graph-details">
      <p className="eyebrow">概念</p>
      <h3>{concept.name}</h3>
      {concept.aliases.length > 0 && (
        <p className="concept-aliases">别名：{concept.aliases.join('、')}</p>
      )}
      {center === concept.id ? (
        <p className="center-label">当前中心</p>
      ) : (
        <button className="primary" onClick={() => onCenter(concept.id)}>
          以此为中心
        </button>
      )}
      <h4>关联文章</h4>
      <p className="muted">这些文章提到了该概念，不等同于关系证据。</p>
      <GraphReadStatus read={read} />
      {read.data?.items.map((d) => (
        <article className="graph-document" key={d.identity}>
          <h4>{d.title}</h4>
          {d.mention && <p>{d.mention.excerpt}</p>}
          {!d.available ? (
            <span>全文暂不可用</span>
          ) : d.mention ? (
            <OpenSource source={d.mention} graphContext={context}>
              阅读提及原文
            </OpenSource>
          ) : (
            <Link
              className="text-button"
              to={`/documents/${d.id}`}
              state={{ from: context.path, graphReturn: context }}
            >
              阅读文章 →
            </Link>
          )}
        </article>
      ))}
      {read.data && !read.data.items.length && <p className="muted">这个概念暂无关联文章。</p>}
      {read.data && read.data.total > 10 && (
        <Pagination
          page={page}
          total={read.data.total}
          pageSize={10}
          unit="篇文章"
          onChange={setPage}
        />
      )}
    </div>
  );
}
function EvidenceCard({
  item,
  relation,
  context,
}: {
  item: RelationEvidence;
  relation: Relation;
  context: GraphReturn;
}) {
  const [expanded, setExpanded] = useState(false);
  const both = item.roles.includes('both');
  const text = item.source.excerpt;
  return (
    <article className="graph-evidence">
      <h4>{item.source.title}</h4>
      <SourceBadge
        state={item.availability !== 'available' ? 'invalid' : both ? 'available' : 'mentions'}
      />
      <p className="evidence-roles">
        {item.roles
          .map((role) =>
            role === 'both' ? '双方关联来源' : role === 'source' ? '提及起点概念' : '提及终点概念',
          )
          .join(' · ')}
      </p>
      {text ? (
        <blockquote>
          {expanded ? text : text.slice(0, 300)}
          {!expanded && text.length > 300 ? '…' : ''}
        </blockquote>
      ) : (
        <p className="muted">未保留历史原文，无法核查这条证据。</p>
      )}
      {text.length > 300 && (
        <button className="text-button" onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起片段' : '展开片段'}
        </button>
      )}
      {item.truncated && <p className="muted">这里只保留了部分片段。</p>}
      {!both && <p className="mention-warning">该资料仅涉及关系一端，不能单独支持完整关系。</p>}
      {item.availability === 'available' ? (
        <OpenSource source={item.source} graphContext={context}>
          {both ? '打开原文' : '阅读概念提及'}
        </OpenSource>
      ) : (
        <Status>
          {item.reason ??
            (text ? '来源已失效，保留的片段仍可核查。' : '来源已失效，历史原文不可用。')}
          {item.source.identity && item.source.version && (
            <Link
              className="text-button"
              to={`/documents/${item.source.documentId}`}
              state={{ source: item.source, from: context.path, graphReturn: context }}
            >
              检查当前文档
            </Link>
          )}
        </Status>
      )}
      <span className="sr-only">所属关系：{relation.description}</span>
    </article>
  );
}
export function RelationDetails({
  relation,
  graph,
  context,
}: {
  relation: Relation;
  graph: Neighborhood;
  context: GraphReturn;
}) {
  const [page, setPage] = useState(1);
  const { scenarioTick } = useWorkspace();
  const read = useGraphRead(
    (signal) => service.graph.evidence(relation.id, page, signal),
    JSON.stringify([relation.id, page, scenarioTick]),
  );
  const name = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? id;
  const both = read.data?.items.filter((e) => e.roles.includes('both')) ?? [],
    mentions = read.data?.items.filter((e) => !e.roles.includes('both')) ?? [];
  return (
    <div className="graph-details">
      <p className="eyebrow">关系</p>
      <h3>
        {name(relation.source)} <span aria-label="指向">→</span> {name(relation.target)}
      </h3>
      <p className="relation-description">{relation.description}</p>
      <p className="muted">类型：{relationTypeLabel(relation.type)}</p>
      <p
        className={`evidence-state ${read.error ? 'state-unknown' : `state-${read.data?.state ?? 'unknown'}`}`}
      >
        {read.loading
          ? '待核查'
          : read.error
            ? '来源加载失败'
            : evidenceLabels[read.data?.state ?? 'unknown']}
      </p>
      <p className="muted">关系由资料抽取整理，来源可用于核查，连线不代表结论已经验证。</p>
      <GraphReadStatus read={read} />
      {!!both.length && (
        <>
          <h4>关系来源</h4>
          {both.map((e) => (
            <EvidenceCard
              key={JSON.stringify([
                e.source.id,
                e.source.documentId,
                e.source.chunkId,
                e.source.identity,
                e.source.version,
              ])}
              item={e}
              relation={relation}
              context={context}
            />
          ))}
        </>
      )}
      {!!mentions.length && (
        <>
          <h4>概念提及资料</h4>
          {mentions.map((e) => (
            <EvidenceCard
              key={JSON.stringify([
                e.source.id,
                e.source.documentId,
                e.source.chunkId,
                e.source.identity,
                e.source.version,
              ])}
              item={e}
              relation={relation}
              context={context}
            />
          ))}
        </>
      )}
      {read.data && !read.data.total && <p className="muted">暂无关系来源，不代表关系已被证实。</p>}
      {read.data && read.data.total > 5 && (
        <Pagination
          page={page}
          total={read.data.total}
          pageSize={5}
          unit="条来源"
          onChange={setPage}
        />
      )}
    </div>
  );
}
