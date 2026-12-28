import type { Document, Source, Note } from '../types';
import { headings } from '../lib/logic';
const intro = `# 构建可以生长的个人知识库

知识的价值不只在于收藏，更在于下一次需要它时，能够重新找到、理解并使用它。

> 把资料变成自己的知识，需要一条从问题回到原文的路径。

## 从收集到连接

一个好的个人知识库，应当让收集、检索、阅读与思考形成循环。笔记不是资料的副本，而是理解发生过的痕迹。

我们可以先用一个具体问题开始：这段内容与我已经知道的东西有什么关系？记录连接，比追求数量更重要。

## 检索与证据

检索摘要用于帮助判断相关性，原文片段用于核查证据。摘要不能代替原文；回答中的每个引用，都应该能回到明确的文档版本和段落。

语义检索能找到意思相近的表达，但相近不代表完全相同。阅读上下文，才能判断资料是否真的支持一个结论。

### 一个最小示例

\`\`\`typescript
interface Evidence {
  documentId: string;
  version: string;
  excerpt: string;
}
const verify = (source: Evidence) => source.excerpt.length > 0;
\`\`\`

| 阶段 | 关注点 | 建议动作 |
| --- | --- | --- |
| 收集 | 是否值得保留 | 记录来源 |
| 检索 | 是否与问题相关 | 比较摘要与原文 |
| 阅读 | 是否真的理解 | 查阅上下文 |
| 笔记 | 能否再次使用 | 写下自己的解释 |

## 在阅读中思考

不要急着把一整篇文章压缩成几句话。先找到真正触动自己的段落，写清楚为什么它有用、可以用在哪里。

![知识流转示意图](https://example.com/knowledge-cycle.png)

![知识循环示意图](./assets/cycle.svg)

![缺失附件示意](./assets/knowledge-map.png)

## 在阅读中思考

重复的标题也需要独立的位置。再次回到这里时，应当恢复你上次正在读的这一节。

把笔记写成可以独立理解的文字，同时保留来源。当原文发生变化时，过去引用的片段依然有助于回顾当时的想法。

## 让知识持续生长

每周选择一个真实问题，重新查找、核查资料，再写下一条新的理解。这种轻量的循环，比一次性整理所有资料更容易持续。

更多阅读：[Markdown 基础](https://commonmark.org/help/)。

<script>alert('unsafe')</script>

[不安全链接](javascript:alert(1))
`;
export const documents: Document[] = [
  {
    id: 'knowledge-garden',
    identity: 'demo-doc-garden',
    title: '构建可以生长的个人知识库',
    version: 'garden-v1',
    updatedAt: '2026-10-15T08:30:00Z',
    available: true,
    markdown: intro,
    assets: [{ id: 'cycle', path: './assets/cycle.svg' }],
  },
  {
    id: 'java-collections',
    identity: 'demo-doc-java',
    title: 'Java 集合：HashSet 如何判断重复',
    version: 'java-v1',
    updatedAt: '2026-10-14T07:20:00Z',
    available: true,
    markdown:
      '# Java 集合：HashSet 如何判断重复\n\n理解集合的行为，需要从元素的相等性开始。\n\n## hashCode 与 equals\n\nHashSet 先通过 hashCode 确定存储位置，再使用 equals 判断元素是否相等。相等的对象必须具有相同的 hashCode；相同 hashCode 的对象不一定相等。\n\n```java\nSet<String> names = new HashSet<>();\nnames.add("Garden");\nnames.add("Garden");\nSystem.out.println(names.size()); // 1\n```\n\n## 实践建议\n\n自定义对象需要同时重写 equals 与 hashCode。对象加入集合后，不要修改参与相等性判断的字段。',
  },
  {
    id: 'retrieval',
    identity: 'demo-doc-retrieval',
    title: '语义检索与关键词检索',
    version: 'retrieval-v1',
    updatedAt: '2026-10-12T11:00:00Z',
    available: true,
    markdown:
      '# 语义检索与关键词检索\n\n理解两种方法各自擅长的场景。\n\n## 两种互补的方法\n\n关键词检索匹配实际出现的文字，语义检索关注意思相近的表达。检索结果只是候选证据，仍然需要核查原文。\n\n| 方法 | 适合场景 |\n| --- | --- |\n| 关键词 | 精确术语、名称 |\n| 语义 | 问题表达不同但含义相近 |\n\n## 引用需要稳定身份\n\n引用必须保存文档稳定标识、内容版本与片段标识。不能把来源数组的位置当作来源 ID。',
  },
  {
    id: 'archived',
    identity: 'demo-doc-archived',
    title: '旧资料：阅读与长期记忆',
    version: 'archive-v1',
    updatedAt: '2026-10-10T09:00:00Z',
    available: false,
    markdown: '',
  },
  ...Array.from({ length: 21 }, (_, i) => ({
    id: `reading-${i + 1}`,
    identity: `demo-doc-reading-${i + 1}`,
    title: `阅读札记 ${String(i + 1).padStart(2, '0')} · ${['理解与表达', '问题驱动的学习', '连接与回顾'][i % 3]}`,
    version: 'v1',
    updatedAt: `2026-09-${String(28 - i).padStart(2, '0')}T08:00:00Z`,
    available: true,
    markdown: `# 阅读札记 ${i + 1}\n\n每次阅读，都从一个值得追问的问题开始。\n\n## 记录自己的理解\n\n用自己的语言复述观点，保留原文来源，并在下一次实践中验证。\n\n## 回顾\n\n让笔记与新的经验建立联系。`,
  })),
];
export function sourceFor(id: string, section = 1): Source {
  const d = documents.find((d) => d.id === id)!;
  const h = headings(d.markdown)[section];
  const start = d.markdown.indexOf('\n', d.markdown.indexOf(h?.text ?? '')) + 1;
  const excerpt =
    id === 'archived'
      ? '主动回顾与间隔重复可以帮助我们重新建立知识之间的联系。'
      : (d.markdown
          .slice(start)
          .split('\n\n')
          .find((s) => s.trim() && !s.startsWith('#'))
          ?.trim() ?? '');
  return {
    id: `source-${id}-${section}`,
    documentId: id,
    identity: d.identity,
    version: d.version,
    chunkId: `chunk-${section}`,
    hash: `demo-${id}-${section}`,
    title: d.title,
    excerpt,
    anchor: h?.id ?? '',
  };
}
export const sources = [
  sourceFor('knowledge-garden', 2),
  sourceFor('retrieval'),
  sourceFor('java-collections'),
];
export const initialNotes: Note[] = [
  {
    id: 'welcome-note',
    title: '让笔记成为理解的痕迹',
    body: '收藏之后，留一点时间写下自己的解释。\n\n下次检索时，先核查原文，再判断它是否适合当前的问题。',
    source: sourceFor('knowledge-garden', 1),
    version: 1,
    createdAt: '2026-10-15T08:30:00Z',
    updatedAt: '2026-10-15T08:30:00Z',
  },
];

// Separate large-list dataset: normal demo notes and their storage stay untouched.
export const largeListNotes: Note[] = Array.from({ length: 55 }, (_, index) => {
  const number = String(index + 1).padStart(2, '0');
  const timestamp = new Date(Date.UTC(2026, 9, 15, 12, 0, -index)).toISOString();
  return {
    id: `bulk-note-${number}`,
    title: `阅读札记 ${number} · ${index < 24 ? '集合与相等性' : '知识连接'}`,
    body: `第 ${number} 条阅读思考。保留来源，用自己的语言记录理解。`,
    source: sourceFor(index < 24 ? 'java-collections' : 'knowledge-garden', 1),
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
});
