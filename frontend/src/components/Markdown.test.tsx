import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from './Markdown';
import { documents } from '../services/fixtures';
import { headings } from '../lib/logic';
describe('Markdown 安全与内容渲染', () => {
  it('不执行原始 HTML，也不输出危险链接', () => {
    const html = renderToStaticMarkup(
      <Markdown
        text={
          '# 文章\n\n<script>alert(1)</script>\n\n[危险](javascript:alert(1))\n\n![文件](file:///etc/passwd)'
        }
      />,
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('file:///');
    expect(html).not.toContain('<img');
  });
  it('目录与正文标题使用同一组唯一锚点', () => {
    const d = documents[0];
    const html = renderToStaticMarkup(<Markdown text={d.markdown} />);
    for (const h of headings(d.markdown)) expect(html).toContain(`id="${h.id}"`);
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('代码、表格、图片占位均可渲染，外部图片不会自动请求', () => {
    const html = renderToStaticMarkup(<Markdown text={documents[0].markdown} />);
    expect(html).toContain('<pre>');
    expect(html).toContain('table-scroll');
    expect(html).toContain('加载图片');
    expect(html).toContain('附件暂不可用');
    expect(html).not.toContain('<img');
  });
});

it('内联格式、Setext 标题和引用块内标题的目录锚点与渲染相同', () => {
  const text = '# **强调**与 `代码`\n\n第二个标题\n==========\n\n> ## 引用中的标题\n';
  const html = renderToStaticMarkup(<Markdown text={text} />);
  const list = headings(text);
  expect(list).toHaveLength(3);
  for (const item of list) expect(html).toContain(`id="${item.id}"`);
});
