import { useEffect, useState } from 'react';
import { Check, RefreshCw, Trash2 } from 'lucide-react';
import { isDemo, service } from '../services';
import { useWorkspace } from '../context';
import { clearReadings } from '../lib/storage';
import { Drawer, Status } from '../components/ui';
import { homeService } from '../services/home';
export function SettingsPage() {
  const { font, setFont } = useWorkspace();
  const [clear, setClear] = useState(false),
    [cleared, setCleared] = useState(false),
    [storageError, setStorageError] = useState(false),
    [status, setStatus] = useState('idle'),
    [error, setError] = useState('');
  useEffect(() => {
    document.title = '设置 · Neural Garden';
  }, []);
  async function check() {
    setStatus('loading');
    setError('');
    try {
      await service.health();
      setStatus('ok');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  }
  return (
    <div className="page settings-page">
      <div className="page-kicker">MAKE YOURSELF AT HOME</div>
      <header className="page-heading">
        <div>
          <h1>设置</h1>
          <p>让工作台更适合你的阅读习惯。</p>
        </div>
      </header>
      <section className="settings-section">
        <div>
          <h2>阅读字号</h2>
          <p>原文阅读的默认字号。</p>
          <p>选择后立即应用到文章正文，可在下方预览。</p>
          <div className="reading-font-preview" role="group" aria-label="原文阅读字号预览">
            <span className="eyebrow" aria-live="polite">
              正文预览 · {font}px
            </span>
            <p style={{ fontSize: font }}>
              知识的价值，在于下一次需要时，能重新找到、理解并使用它。
            </p>
          </div>
        </div>
        <div className="segmented">
          {([16, 18] as const).map((n) => (
            <button
              aria-pressed={font === n}
              className={font === n ? 'selected' : ''}
              onClick={() => setFont(n)}
              key={n}
            >
              {n}px {font === n && <Check size={14} />}
            </button>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <div>
          <h2>本机阅读记录</h2>
          <p>最近阅读与阅读位置仅保存在当前浏览器。</p>
          {cleared && (
            <span className="success" role="status">
              本机阅读记录已清除
            </span>
          )}
          {storageError && <Status error>当前环境无法清除浏览器记录。</Status>}
        </div>
        <button onClick={() => setClear(true)}>
          <Trash2 size={15} />
          清除记录
        </button>
      </section>
      <section className="settings-section">
        <div>
          <h2>API 连接</h2>
          <p>
            {isDemo
              ? '当前为演示模式，未连接真实 API。'
              : '检查 API 是否响应，不代表所有依赖服务均可用。'}
          </p>
          {status === 'ok' && (
            <span className="success" role="status">
              {isDemo ? '演示连接检查成功 · 未访问真实 API' : 'API 已连接'}
            </span>
          )}
          {status === 'error' && <Status error>{error}</Status>}
        </div>
        <button disabled={status === 'loading'} onClick={check}>
          <RefreshCw size={15} />
          {status === 'loading' ? '正在检查…' : '检查连接'}
        </button>
      </section>
      <p className="settings-footnote">Neural Garden V5 · 让知识在连接中生长</p>
      {clear && (
        <Drawer title="清除本机阅读记录" onClose={() => setClear(false)}>
          <p>仅清除此浏览器的阅读历史和位置。</p>
          <div className="button-row">
            <button onClick={() => setClear(false)}>取消</button>
            <button
              className="primary"
              onClick={() => {
                const ok = clearReadings() && homeService.clearDemoRecords();
                setCleared(ok);
                setStorageError(!ok);
                setClear(false);
              }}
            >
              确认清除
            </button>
          </div>
        </Drawer>
      )}
    </div>
  );
}
