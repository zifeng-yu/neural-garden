import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, NotebookPen, Plus } from 'lucide-react';
import { service } from '../services';
import { useWorkspace } from '../context';
import { useGraphRead } from '../lib/useGraphRead';
import { noteDateGroup, notePreview } from '../lib/home';
import { OpenSource, Status } from './ui';

// Retained for isolated legacy tests and a separately planned restoration.
// V5 never mounts this component.
export function HomeNotes() {
  const { scenarioTick } = useWorkspace();
  const notes = useGraphRead(() => service.notes('', 1), String(scenarioTick));
  const list =
    notes.data?.items
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .slice(0, 4) ?? [];
  const groups = ['今天', '昨天', '较早'];
  return (
    <section className="home-notes" aria-label="最近笔记">
      <div className="section-heading">
        <h2>最近笔记</h2>
        <Link className="home-inline-new" to="/notes/new">
          <Plus size={16} />
          新建笔记
        </Link>
      </div>
      {notes.loading ? (
        <Status>正在载入最近笔记…</Status>
      ) : notes.error ? (
        <Status error action={<button onClick={notes.retry}>重试最近笔记</button>}>
          {notes.error}
        </Status>
      ) : !list.length ? (
        <div className="home-note-empty">
          <NotebookPen size={22} />
          <p>给刚刚想到的，留一个位置。</p>
          <Link to="/notes/new" className="text-button">
            写下第一条笔记 →
          </Link>
        </div>
      ) : (
        <div className="note-timeline">
          {groups.map((group) => {
            const items = list.filter((n) => noteDateGroup(n) === group);
            return (
              items.length > 0 && (
                <section key={group}>
                  <h3>{group}</h3>
                  <ul>
                    {items.map((n) => (
                      <li key={n.id}>
                        <Link className="timeline-title" to={`/notes/${n.id}?page=1`}>
                          {n.title}
                        </Link>
                        <p className="timeline-preview">{notePreview(n.body)}</p>
                        <div className="timeline-meta">
                          <time dateTime={n.updatedAt}>
                            {new Date(n.updatedAt).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                          {new Date(n.createdAt).getTime() !== new Date(n.updatedAt).getTime() && (
                            <span>已修改</span>
                          )}
                        </div>
                        {n.source && (
                          <OpenSource
                            source={n.source}
                            className="timeline-source"
                            showArrow={false}
                          >
                            <BookOpen size={14} />
                            {n.source.title}
                          </OpenSource>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )
            );
          })}
        </div>
      )}
      <Link to="/notes" className="text-button home-all-notes">
        全部笔记 <ArrowRight size={15} />
      </Link>
    </section>
  );
}
