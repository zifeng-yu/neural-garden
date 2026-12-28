import { memo, useEffect, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ImageOff } from 'lucide-react';
import { service } from '../services';
import { headingId, headings } from '../lib/logic';
function Image({
  src,
  alt,
  asset,
  documentId,
}: {
  src?: string;
  alt?: string;
  asset?: string;
  documentId?: string;
}) {
  const [loaded, setLoaded] = useState(false),
    [failed, setFailed] = useState(false),
    [url, setUrl] = useState('');
  const external = !!src && /^https?:\/\//i.test(src);
  useEffect(() => {
    let active = true;
    if (asset && documentId) {
      service
        .asset(documentId, asset)
        .then((value) => {
          if (active) {
            setUrl(value);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    }
    return () => {
      active = false;
    };
  }, [asset, documentId]);
  return (
    <span className="image-placeholder">
      {loaded && !failed && (external || url) ? (
        <img
          src={url || src}
          alt={alt ?? ''}
          onError={() => setFailed(true)}
          referrerPolicy="no-referrer"
        />
      ) : (
        <>
          <ImageOff size={23} />
          <span>
            {alt || '文章图片'}
            <small>
              {failed
                ? '图片加载失败，请稍后重试。'
                : external
                  ? '外部图片尚未加载'
                  : asset
                    ? '正在载入附件…'
                    : '附件暂不可用'}
            </small>
          </span>
          {external && (
            <button
              onClick={() => {
                setFailed(false);
                setLoaded(true);
              }}
            >
              {failed ? '重试' : '加载图片'}
            </button>
          )}
        </>
      )}
    </span>
  );
}
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node)
    return textOf((node.props as { children: ReactNode }).children);
  return '';
}
export const Markdown = memo(function Markdown({
  text,
  documentId,
  assets = [],
}: {
  text: string;
  documentId?: string;
  assets?: { id: string; path: string }[];
}) {
  // Source offsets are stable across StrictMode's repeated render calls. A
  // mutable render counter skips IDs and breaks TOC/citation anchors in that mode.
  const ids = new Map(headings(text).map((h) => [h.offset, h.id]));
  const heading =
    (level: 1 | 2 | 3 | 4 | 5 | 6) =>
    (props: { children?: ReactNode; node?: { position?: { start: { offset?: number } } } }) => {
      const Tag = `h${level}` as 'h1';
      return (
        <Tag
          id={ids.get(props.node?.position?.start.offset) ?? headingId(textOf(props.children), 0)}
        >
          {props.children}
        </Tag>
      );
    };
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      urlTransform={(url) =>
        assets.some((a) => a.path === url)
          ? url
          : /^https?:|^mailto:|^#/.test(url)
            ? defaultUrlTransform(url)
            : ''
      }
      components={{
        h1: heading(1),
        h2: heading(2),
        h3: heading(3),
        h4: heading(4),
        h5: heading(5),
        h6: heading(6),
        img: ({ src, alt }) => (
          <Image
            src={src}
            alt={alt}
            documentId={documentId}
            asset={assets.find((a) => a.path === src)?.id}
          />
        ),
        a: ({ href, children }) =>
          href ? (
            <a
              href={href}
              target={href.startsWith('#') ? undefined : '_blank'}
              rel="noopener noreferrer"
            >
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
        table: ({ children }) => (
          <div className="table-scroll">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
});
