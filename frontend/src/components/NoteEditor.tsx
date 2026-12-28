import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import type { Note, Source } from '../types';
import { service, ServiceError, isDemo } from '../services';
import { useWorkspace } from '../context';
import { canSave, validateNote, type SaveStatus } from '../lib/logic';
import { initialNoteSource, noteDetailPath, notesPage } from '../lib/notes';
import { Markdown } from './Markdown';
import { OpenSource, Status, Drawer } from './ui';
import { SourceBadge } from './SourceBadge';
export function NoteEditor({
  initial,
  source,
  onSaved,
  onDeleted,
}: {
  initial?: Note;
  source?: Source;
  onSaved?: (n: Note) => void;
  onDeleted?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? ''),
    [body, setBody] = useState(initial?.body ?? ''),
    [link, setLink] = useState(() => initialNoteSource(initial, source)),
    [saved, setSaved] = useState(initial),
    [status, setStatus] = useState<SaveStatus>(initial ? 'saved' : 'idle'),
    [message, setMessage] = useState(''),
    [preview, setPreview] = useState(false),
    [deleting, setDeleting] = useState(false),
    [busy, setBusy] = useState(false),
    [remote, setRemote] = useState<Note>(),
    [compare, setCompare] = useState(false);
  const baseline = useRef(
    JSON.stringify({
      title: initial?.title ?? '',
      body: initial?.body ?? '',
      source: initialNoteSource(initial, source),
    }),
  );
  const dirty = baseline.current !== JSON.stringify({ title, body, source: link });
  const key = useRef(crypto.randomUUID()),
    saving = useRef(false);
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;
  const { setGuard } = useWorkspace();
  const nav = useNavigate();
  const location = useLocation();
  const save = useCallback(async () => {
    if (saving.current) return false;
    if (status === 'conflict') return false;
    const error = validateNote(title, body);
    if (error) {
      setMessage(error);
      setStatus('error');
      return false;
    }
    saving.current = true;
    setStatus('saving');
    setMessage('');
    try {
      const note = await service.saveNote(
        { title, body, source: link },
        saved?.id,
        saved?.version,
        key.current,
      );
      baseline.current = JSON.stringify({
        title: note.title,
        body: note.body,
        source: note.source,
      });
      setTitle(note.title);
      setBody(note.body);
      setLink(note.source);
      setSaved(note);
      setStatus('saved');
      key.current = crypto.randomUUID();
      savedCallback.current?.(note);
      return true;
    } catch (e) {
      setStatus(e instanceof ServiceError && e.code === 'conflict' ? 'conflict' : 'error');
      setMessage((e as Error).message);
      return false;
    } finally {
      saving.current = false;
    }
  }, [title, body, link, saved, status]);
  useEffect(() => {
    setGuard({
      dirty,
      save,
      discard: () => {
        baseline.current = JSON.stringify({ title, body, source: link });
        setStatus('idle');
      },
    });
    return () => setGuard(null);
  }, [dirty, save, setGuard, title, body, link]);
  const edit = () => {
    if (status !== 'conflict') {
      setStatus('idle');
      setMessage('');
    }
  };
  const loadRemote = async () => {
    if (!saved) {
      setMessage('新建笔记尚无已保存版本，请退出冲突场景后重试。');
      return;
    }
    setBusy(true);
    try {
      setRemote(await service.note(saved.id));
      setCompare(true);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="note-editor">
      <div className="editor-meta">
        <span>
          {status === 'saving'
            ? '正在保存…'
            : status === 'saved' && !dirty
              ? '笔记已保存'
              : dirty
                ? '有未保存的修改'
                : '写下新的想法'}
        </span>
        <span>{body.length}/10000</span>
      </div>
      {isDemo && <p className="local-note">演示笔记仅保存在此浏览器，不会保存到后端。</p>}
      <label>
        标题
        <input
          value={title}
          disabled={status === 'saving'}
          onChange={(e) => {
            setTitle(e.target.value);
            edit();
          }}
          placeholder="给这个想法起个名字"
        />
      </label>
      <div className="editor-label">
        <label htmlFor="note-body">内容</label>
        <button className="text-button" onClick={() => setPreview((v) => !v)}>
          {preview ? '继续编辑' : 'Markdown 预览'}
        </button>
      </div>
      {preview ? (
        <div className="markdown note-preview">
          <Markdown text={body || '还没有内容。'} />
        </div>
      ) : (
        <textarea
          id="note-body"
          value={body}
          disabled={status === 'saving'}
          onChange={(e) => {
            setBody(e.target.value);
            edit();
          }}
          placeholder="用自己的语言，写下理解与想法…"
          rows={12}
        />
      )}
      {link && (
        <div className="note-source">
          <small>关联来源</small>
          <strong>{link.title}</strong>
          <SourceBadge state="unknown" />
          <OpenSource source={link}>返回原文</OpenSource>
          <button
            disabled={status === 'saving'}
            className="text-button muted"
            onClick={() => {
              setLink(undefined);
              edit();
            }}
          >
            移除关联
          </button>
        </div>
      )}
      {message && (
        <Status
          error
          action={
            status === 'conflict' ? (
              <button disabled={busy} onClick={loadRemote}>
                加载已保存版本
              </button>
            ) : undefined
          }
        >
          {message}
          {status === 'conflict' && <p>输入仍保留在编辑器中，请先比较两个版本。</p>}
        </Status>
      )}
      <div className="editor-actions">
        {saved && (
          <button
            className="danger ghost"
            disabled={status === 'saving'}
            onClick={() => setDeleting(true)}
          >
            删除笔记
          </button>
        )}
        <button className="primary" disabled={!canSave(status, dirty)} onClick={save}>
          {status === 'saving' ? '保存中…' : status === 'error' ? '重试保存' : '保存笔记'}
        </button>
      </div>
      {saved && (
        <Link
          className="text-button"
          to={noteDetailPath(
            saved.id,
            location.pathname.startsWith('/notes') ? notesPage(location.search) : 1,
          )}
        >
          在我的笔记中查看 ↗
        </Link>
      )}
      {deleting && (
        <Drawer
          title="删除笔记"
          onClose={() => {
            if (!busy) setDeleting(false);
          }}
        >
          <p>确定删除「{saved?.title}」？此操作无法撤销。</p>
          <div className="button-row">
            <button disabled={busy} onClick={() => setDeleting(false)}>
              取消
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await service.deleteNote(saved!.id, saved!.version);
                  baseline.current = JSON.stringify({ title, body, source: link });
                  setGuard(null);
                  setDeleting(false);
                  onDeleted?.();
                  if (!onDeleted) nav('/notes');
                } catch (e) {
                  setMessage((e as Error).message);
                  setDeleting(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? '正在删除…' : '确认删除'}
            </button>
          </div>
        </Drawer>
      )}
      {compare && remote && (
        <Drawer title="比较已保存版本" onClose={() => setCompare(false)}>
          <Status>
            本地输入仍在编辑器中。你可以保留本地输入，以当前版本为基础再次保存，或明确放弃本地修改。
          </Status>
          <h3>{remote.title}</h3>
          <pre className="remote-note">{remote.body}</pre>
          <div className="button-row">
            <button
              onClick={() => {
                setSaved(remote);
                setStatus('idle');
                setMessage('已加载版本信息，本地输入未被替换。请检查后保存。');
                setCompare(false);
              }}
            >
              保留本地输入
            </button>
            <button
              onClick={() => {
                setTitle(remote.title);
                setBody(remote.body);
                setLink(remote.source);
                setSaved(remote);
                baseline.current = JSON.stringify({
                  title: remote.title,
                  body: remote.body,
                  source: remote.source,
                });
                setStatus('saved');
                setMessage('');
                setCompare(false);
              }}
            >
              使用已保存内容
            </button>
          </div>
        </Drawer>
      )}
    </div>
  );
}
