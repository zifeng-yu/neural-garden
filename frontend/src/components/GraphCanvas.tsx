import { useRef } from 'react';
import type { GraphExploreState, Neighborhood, Relation } from '../graph-types';
import { relationGroups } from '../lib/graph';
export function GraphCanvas({
  graph,
  state,
  onChange,
  onConcept,
  onGroup,
  onClear,
}: {
  graph: Neighborhood;
  state: GraphExploreState;
  onChange: (patch: Partial<GraphExploreState>) => void;
  onConcept: (id: string) => void;
  onGroup: (relations: Relation[]) => void;
  onClear: () => void;
}) {
  const pointer = useRef<{
    id?: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const position = (id: string) => state.positions[id] ?? { x: 500, y: 310 };
  const activate = (action: () => void) => {
    if (!pointer.current?.moved) action();
  };
  return (
    <svg
      ref={svg}
      className={`concept-canvas ${graph.nodes.length > 12 || graph.relations.length > 20 ? 'is-dense' : ''}`}
      viewBox="0 0 1000 620"
      aria-label="一跳概念图，完整键盘操作请使用关系列表"
      role="img"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const node =
          (e.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? undefined;
        const p = node ? position(node) : { x: state.viewport.x, y: state.viewport.y };
        pointer.current = {
          id: node,
          x: e.clientX,
          y: e.clientY,
          startX: p.x,
          startY: p.y,
          panX: state.viewport.x,
          panY: state.viewport.y,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const p = pointer.current;
        if (!p) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const unit = 1000 / rect.width;
        const dx = (e.clientX - p.x) * unit,
          dy = (e.clientY - p.y) * unit;
        if (Math.abs(dx) + Math.abs(dy) > 4) p.moved = true;
        if (!p.moved) return;
        if (!e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.setPointerCapture(e.pointerId);
        if (p.id)
          onChange({
            positions: {
              ...state.positions,
              [p.id]: {
                x: p.startX + dx / state.viewport.zoom,
                y: p.startY + dy / state.viewport.zoom,
              },
            },
          });
        else onChange({ viewport: { ...state.viewport, x: p.panX + dx, y: p.panY + dy } });
      }}
      onPointerUp={(e) => {
        if (pointer.current && !pointer.current.moved && e.target === e.currentTarget) onClear();
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
        setTimeout(() => {
          pointer.current = null;
        }, 0);
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
    >
      <defs>
        <marker
          id="graph-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#8b9c8e" />
        </marker>
        <pattern id="graph-grid" width="28" height="28" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#e1e7df" />
        </pattern>
      </defs>
      <rect width="1000" height="620" fill="url(#graph-grid)" onClick={() => activate(onClear)} />
      <g
        transform={`translate(${state.viewport.x} ${state.viewport.y}) translate(500 310) scale(${state.viewport.zoom}) translate(-500 -310)`}
      >
        {relationGroups(graph.relations).map((group) => {
          const r = group[0],
            a = position(r.source),
            b = position(r.target);
          const dx = b.x - a.x,
            dy = b.y - a.y,
            len = Math.max(1, Math.hypot(dx, dy)),
            start = { x: a.x + (dx / len) * 72, y: a.y + (dy / len) * 34 },
            end = { x: b.x - (dx / len) * 72, y: b.y - (dy / len) * 34 };
          const selected =
            group.some((r) => state.selected?.kind === 'relation' && state.selected.id === r.id) ||
            (state.selected?.kind === 'concept' &&
              group.some(
                (r) => r.source === state.selected?.id || r.target === state.selected?.id,
              ));
          const reverse = group.some((item) => item.source === r.target);
          const selectedRelation = group.some(
            (item) => state.selected?.kind === 'relation' && state.selected.id === item.id,
          );
          return (
            <g
              key={r.id}
              className={`graph-edge ${selected ? 'selected' : ''} ${selectedRelation ? 'label-selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={group.length > 1 ? `${group.length} 条关系，点击选择` : r.description}
              onClick={(e) => {
                e.stopPropagation();
                activate(() => onGroup(group));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onGroup(group);
                }
              }}
            >
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="edge-hit" />
              <line
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                markerEnd="url(#graph-arrow)"
                markerStart={reverse ? 'url(#graph-arrow)' : undefined}
                strokeDasharray={group.length > 1 ? '5 4' : undefined}
              />
              <g className="edge-label">
                <rect
                  x={(a.x + b.x) / 2 - 64}
                  y={(a.y + b.y) / 2 - 13}
                  width="128"
                  height="26"
                  rx="7"
                />
                <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 + 5} textAnchor="middle">
                  {group.length > 1
                    ? `${group.length} 条关系`
                    : r.description.slice(0, 10) + (r.description.length > 10 ? '…' : '')}
                </text>
              </g>
            </g>
          );
        })}
        {graph.nodes.map((node) => {
          const p = position(node.id),
            center = node.id === graph.center,
            selected = state.selected?.kind === 'concept' && state.selected.id === node.id;
          return (
            <g
              key={node.id}
              data-node={node.id}
              transform={`translate(${p.x} ${p.y})`}
              className={`graph-node ${center ? 'is-center' : ''} ${selected ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${node.name}${center ? '，当前中心' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                activate(() => onConcept(node.id));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onConcept(node.id);
                }
              }}
            >
              <title>{node.name}</title>
              <rect
                x={center ? -85 : -73}
                y={center ? -36 : -24}
                width={center ? 170 : 146}
                height={center ? 72 : 48}
                rx={center ? 20 : 24}
              />
              <text textAnchor="middle" y={center ? -2 : 5}>
                {node.name.length > 9 ? node.name.slice(0, 9) + '…' : node.name}
              </text>
              {center && (
                <text className="node-caption" textAnchor="middle" y="20">
                  当前中心
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
