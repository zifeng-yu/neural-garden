import type { Scenario } from '../types';
import { capabilities } from '../capabilities';
export const scenarios: [Scenario, string][] = [
  ['normal', '正常流程'],
  ['zero', '检索零结果'],
  ['insufficient', '问答证据不足'],
  ['network', '网络连接失败'],
  ['server', '服务执行失败'],
  ['timeout', '请求超时（60 秒）'],
  ['slow', '慢请求（12 秒）'],
  ['empty', '空知识库'],
  ['missing', '全文缺失'],
  ['invalid', '来源失效'],
  ['identity-reused', '文档 ID 复用（身份变化）'],
  ['updated', '文档版本更新'],
  ['save-failure', '笔记保存 / 删除失败'],
  ['conflict', '笔记编辑冲突'],
  ['storage', '浏览器存储不可用'],
  ['many-notes', '大列表 · 55 条笔记'],
  ['graph-large', '图谱 · 超过上限'],
  ['graph-empty', '图谱 · 无概念'],
  ['graph-slow', '图谱 · 慢请求（12 秒）'],
  ['graph-timeout', '图谱 · 超时（30 秒）'],
  ['graph-failure', '图谱 · 请求失败'],
  ['graph-detail-failure', '图谱 · 详情失败'],
  ['graph-invalid-edge', '图谱 · 无效关系端点'],
  ['graph-invalid-source', '图谱 · 来源身份不符'],
  ['graph-source-changed', '图谱 · 来源版本变化'],
  ['graph-removed', '图谱 · 中心已移除'],
  ['graph-relation-removed', '图谱 · 关系已移除'],
  ['graph-render-failure', '图谱 · 画布不可用'],
  ['home-common', '首页 · 四篇最近阅读'],
  ['home-new', '首页 · 首次使用'],
  ['home-empty', '首页 · 空知识库'],
  ['home-notes', '首页 · 只有笔记'],
  ['home-invalid', '首页 · 失效阅读记录'],
  ['home-partial', '首页 · 部分概念失败'],
  ['home-concepts-failure', '首页 · 概念全部失败'],
  ['home-notes-failure', '首页 · 笔记加载失败'],
  ['home-long', '首页 · 长标题与独立笔记'],
];

const noteOnly: Scenario[] = [
  'save-failure',
  'conflict',
  'many-notes',
  'home-notes',
  'home-notes-failure',
];
export const availableScenarios: [Scenario, string][] = scenarios
  .filter(([id]) => capabilities.notes || !noteOnly.includes(id))
  .map(([id, label]) => [
    id,
    !capabilities.notes && id === 'home-long' ? '首页 · 长文档标题' : label,
  ]);
