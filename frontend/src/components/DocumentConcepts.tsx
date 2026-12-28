import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Document, Reading } from '../types';
import type { GraphReturn } from '../graph-types';
import { service } from '../services';
import { useWorkspace } from '../context';
import { useGraphRead } from '../lib/useGraphRead';
import { graphPath } from '../lib/graph';
import { GraphReadStatus } from './GraphDetails';
import { Pagination } from './ui';
export function DocumentConcepts({
  doc,
  getReading,
}: {
  doc: Document;
  getReading: () => Reading | undefined;
}) {
  const [name, setName] = useState(''),
    [draft, setDraft] = useState(''),
    [page, setPage] = useState(1);
  const { scenarioTick } = useWorkspace();
  const location = useLocation(),
    navigate = useNavigate();
  const read = useGraphRead(
    (signal) =>
      service.graph.documentConcepts(doc.id, doc.identity, doc.version, name, page, signal),
    JSON.stringify([doc.id, doc.identity, doc.version, name, page, scenarioTick]),
  );
  return (
    <div className="document-concepts">
      <p className="muted">来自《{doc.title}》中提到的概念，继续探索。</p>
      <form
        className="inline-search"
        onSubmit={(e) => {
          e.preventDefault();
          setName(draft.trim());
          setPage(1);
        }}
      >
        <input
          aria-label="筛选本文概念"
          placeholder="按概念名称筛选"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button>查找</button>
      </form>
      <GraphReadStatus read={read} />
      {read.data?.items.map((c) => (
        <button
          className="document-concept"
          key={c.id}
          onClick={() => {
            const previous = (location.state?.graphReturn as GraphReturn | undefined)?.state
              ?.origin;
            navigate(graphPath(c.id), {
              state: {
                articleOrigin: previous ?? {
                  path: location.pathname,
                  title: doc.title,
                  identity: doc.identity,
                  version: doc.version,
                  reading: getReading(),
                },
              },
            });
          }}
        >
          <strong>{c.name}</strong>
          <span>探索图谱 →</span>
        </button>
      ))}
      {read.data && !read.data.items.length && (
        <p>{name ? '没有匹配的本文概念。' : '这篇文章暂无关联概念。'}</p>
      )}
      {read.data && read.data.total > 20 && (
        <Pagination page={page} total={read.data.total} unit="个概念" onChange={setPage} />
      )}
    </div>
  );
}
