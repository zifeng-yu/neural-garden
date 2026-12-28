import { useEffect, useState } from 'react';
import type { Source } from '../types';
import { sourceMatches } from '../services/answerAdapter';
import { service, ServiceError } from '../services';
import { useWorkspace } from '../context';
import { OpenSource, Status } from './ui';
import { SourceBadge } from './SourceBadge';
export function SourcePanel({ source, hideOpen = false }: { source: Source; hideOpen?: boolean }) {
  const [state, setState] = useState('loading'),
    [retry, setRetry] = useState(0);
  const { scenarioTick } = useWorkspace();
  useEffect(() => {
    let active = true;
    setState('loading');
    service
      .chunk(source)
      .then((actual) => {
        if (active)
          setState(
            sourceMatches(source, actual)
              ? 'ok'
              : source.identity === actual.identity && source.version !== actual.version
                ? '文档已更新，原引用位置可能发生变化'
                : '来源已失效，无法确认原文身份或版本',
          );
      })
      .catch((e) => {
        if (active)
          setState(
            e instanceof ServiceError &&
              e.code === 'version-changed' &&
              !e.message.startsWith('文档已更新')
              ? `文档已更新，${e.message}`
              : e.message,
          );
      });
    return () => {
      active = false;
    };
  }, [source, retry, scenarioTick]);
  return (
    <div className="source-panel">
      <p className="eyebrow">原文证据</p>
      <h3>{source.title}</h3>
      <SourceBadge
        state={
          state === 'ok'
            ? 'available'
            : state === 'loading' || state.includes('失败')
              ? 'unknown'
              : 'invalid'
        }
        label={state.includes('失败') ? '来源加载失败' : undefined}
      />
      {source.excerpt ? (
        <blockquote>{source.excerpt}</blockquote>
      ) : (
        <p className="muted">此笔记关联整篇文档，没有引用具体片段。</p>
      )}
      {source.excerpt && <p className="muted">保留本次引用时的原文片段。</p>}
      {state === 'loading' ? (
        <Status>正在核查来源…</Status>
      ) : state === 'ok' ? (
        !hideOpen && <OpenSource source={source}>打开全文</OpenSource>
      ) : (
        <Status error action={<button onClick={() => setRetry((x) => x + 1)}>重新检查</button>}>
          {state}。原片段仍可查看。
          {!hideOpen && (
            <OpenSource source={source}>
              {state.startsWith('文档已更新') ? '查看当前版本' : '查看当前文档'}
            </OpenSource>
          )}
        </Status>
      )}
    </div>
  );
}
