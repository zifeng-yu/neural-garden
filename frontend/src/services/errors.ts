export interface ErrorDetails {
  status?: number;
  backendCode?: string;
  requestId?: string;
  backendMessage?: string;
}

export class ServiceError extends Error {
  constructor(
    public code: string,
    message: string,
    public details: ErrorDetails = {},
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

// Backend error codes are not enumerated in the V5 contract. Recognize explicit
// identity/version codes, retain the original code and message for diagnostics,
// and leave ambiguous conflicts as conflicts rather than guessing an identity.
export function responseError(status: number, body: unknown, notes: boolean) {
  const data = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const backendCode = typeof data.code === 'string' ? data.code : undefined;
  const message = typeof data.message === 'string' && data.message.trim() ? data.message : '';
  const details: ErrorDetails = {
    status,
    backendCode,
    requestId: typeof data.requestId === 'string' ? data.requestId : undefined,
  };
  if (status === 409 && backendCode === 'graph_outdated')
    return new ServiceError('graph-outdated', '资料已更新，图谱尚未同步，请稍后重试。', {
      ...details,
      backendMessage: message || undefined,
    });
  let code = status === 404 ? 'not-found' : status === 422 ? 'validation' : 'server';
  let fallback =
    status === 404
      ? '内容已不可用'
      : status === 422
        ? '请求参数有误，请检查后重试。'
        : '请求失败，请稍后重试。';
  if (status === 409 || status === 412) {
    code = 'conflict';
    fallback = notes
      ? '笔记已在其他位置更新，请加载已保存版本。'
      : '来源身份或版本已变化，请重新核查。';
    if (!notes) {
      const hint =
        backendCode && /identity|version|chunk|hash/i.test(backendCode) ? backendCode : message;
      if (/identity|身份/i.test(hint) && !/version|版本/i.test(hint)) {
        code = 'invalid-source';
        fallback = '来源身份已变化，无法确认原文。';
      } else if (/version|版本/i.test(hint) && !/identity|身份/i.test(hint)) {
        code = 'version-changed';
        fallback = '文档已更新，原引用位置可能发生变化。';
      } else if (/chunk|hash|片段/i.test(hint)) {
        code = 'invalid-source';
        fallback = '原文片段已变化，请重新检索。';
      }
    }
  }
  return new ServiceError(code, message || fallback, details);
}
