/* agent-bff 访问层：AI 调度助手与 AGH daemon 之间的 HTTP/SSE 桥（agent-bff/server.mts）。
 * 本机（loopback）页面默认直连 127.0.0.1:4178（agent-bff 对 loopback 源开放 CORS），
 * 不依赖同源 /agent-api 反代——start-demo.sh 的 python http.server 没有代理能力；
 * 非本机部署回退同源 /agent-api（由前置反代转发）。
 * 可用 ?bff= 或 localStorage 'fjsp.agentBff' 覆盖，与 api/index.js 相同的本机信任规则。
 * 鉴权（P0）：业务端点一律携带 business-service JWT（Authorization: Bearer，与
 * api/index.js 同一 localStorage key）；EventSource 不能带请求头，SSE 先换限时
 * ticket（POST /stream-ticket）再以 ?ticket= 连接，ticket 过期断开后再取新票重连。
 * 类型契约（2.C）：HTTP/SSE 线协议类型全部由 agent-bff/contract/types.ts 派生
 * （import type，构建期擦除、零运行时成本），本文件不再手写协议类型；事件名运行时
 * 清单 STREAM_EVENTS 与契约注册表的一致性由 agent-bff/test-contract-api.mts 强制。 */
import type {
  RagQueryRequest, AgentHealth, AgentPageContext, ChatAccepted, ApprovalInfo,
  AgentStreamEvents, AgentEventName, StreamTicket, ConversationSnapshot, ConversationSummary,
} from '../../../agh-integration/agent-bff/contract/types';

export type {
  AgentHealth, AgentPageContext, ChatAccepted, ApprovalInfo,
  AgentStreamEvents, AgentEventName, StreamTicket, ConversationSnapshot, ConversationSummary,
};
export type AgentEventHandlers = {
  [K in AgentEventName]?: (data: AgentStreamEvents[K], eventId: number) => void;
} & {
  onOpen?: () => void;
  onError?: () => void;
  /* 未登录/登录失效（换票 401 或本地无 token）时回调，给助手一个明确提示而非静默断开 */
  onAuthError?: (message: string) => void;
};

function trustedBffBase(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
        || url.search || url.hash || url.pathname !== '/agent-api') return null;
    if (url.origin === location.origin
        || (loopback(location.hostname) && loopback(url.hostname))) return url.href;
  } catch { /* 无效 URL 不作为 BFF 地址 */ }
  return null;
}

export const AGENT_API_BASE = trustedBffBase(new URLSearchParams(location.search).get('bff'))
  || localStorage.getItem('fjsp.agentBff')
  || (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    ? 'http://127.0.0.1:4178/agent-api'
    : '/agent-api');

export class AgentApiError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/* token 直接读 localStorage（与 api/index.js、stores/auth.js 同一 key），避免模块循环依赖 */
const TOKEN_KEY = 'fjsp.token';
const AUTH_MESSAGE = '未登录或登录已过期，请重新登录后再使用 AI 调度助手';
function currentToken(): string | null { return localStorage.getItem(TOKEN_KEY); }
export function agentAuthHeaders(): Record<string, string> {
  const t = currentToken();
  return t ? { Authorization: 'Bearer ' + t } : {};
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(AGENT_API_BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...agentAuthHeaders() },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AgentApiError('network', '无法连接智能体服务（agent-bff），请确认 agent-bff 已启动');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AgentApiError('unauthorized', AUTH_MESSAGE);
  if (!res.ok) throw new AgentApiError(data.error || String(res.status), data.detail || data.error || '请求失败');
  return data as T;
}

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(AGENT_API_BASE + path, { headers: { ...agentAuthHeaders() } });
  } catch {
    throw new AgentApiError('network', '无法连接智能体服务（agent-bff），请确认 agent-bff 已启动');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AgentApiError('unauthorized', AUTH_MESSAGE);
  if (!res.ok) throw new AgentApiError(data.error || String(res.status), data.detail || data.error || '请求失败');
  return data as T;
}

export async function recognizeAlarmScreenshot(file: File, signal: AbortSignal): Promise<{
  machineId: string | null; occurredAt: string | null; repairDurationMinutes: number | null; note: string | null;
}> {
  let response: Response;
  try {
    response = await fetch(AGENT_API_BASE + '/alarms/recognize', {
      method: 'POST', body: file, headers: agentAuthHeaders(),
      signal: AbortSignal.any([signal, AbortSignal.timeout(75000)]),
    });
  } catch {
    throw new AgentApiError('network', '识别服务连接失败或超时，请稍后重试。');
  }
  const data = await response.json().catch(() => null);
  if (response.status === 401) throw new AgentApiError('unauthorized', AUTH_MESSAGE);
  if (!response.ok || !data) throw new AgentApiError(data?.error || 'vision_failed', data?.detail || '识别服务未返回结果，请稍后重试。');
  return data;
}

export function queryExperience(context: RagQueryRequest) {
  return post('/rag/experience-query', context);
}

export function agentHealth(): Promise<AgentHealth> {
  return fetch(AGENT_API_BASE + '/health')
    .then((r) => r.json())
    .catch(() => ({ ok: false, daemon: 'unavailable', hint: 'agent-bff 未启动' } as AgentHealth));
}

export function agentChat(opts: { conversationId: string; message: string; context?: AgentPageContext }) {
  return post<ChatAccepted>('/chat', opts);
}

export function agentCancel(conversationId: string) {
  return post<{ ok: boolean }>('/cancel', { conversationId });
}

export function agentPermission(opts: { conversationId: string; requestId: string; verdict: 'allowed-once' | 'rejected' }) {
  return post<{ ok: boolean; verdict: string }>('/permission', opts);
}

/** SSE 限时 ticket（60s）：EventSource 不能带请求头，先换票再以 ?ticket= 连接 */
export function agentStreamTicket(): Promise<StreamTicket> {
  return post('/stream-ticket', {});
}

/** 会话快照（任务 4.1：页面加载/断线重连先取快照，再按 lastEventId/replayFrom 续订 SSE） */
export function agentSnapshot(conversationId: string): Promise<ConversationSnapshot> {
  return get(`/conversations/${encodeURIComponent(conversationId)}/snapshot`);
}

/** 多会话：当前用户的会话列表（最近活动倒序） */
export async function agentConversations(): Promise<ConversationSummary[]> {
  return (await get<{ ok: boolean; conversations: ConversationSummary[] }>('/conversations')).conversations;
}

export function agentRenameConversation(conversationId: string, title: string) {
  return post<{ ok: boolean; title: string }>(`/conversations/${encodeURIComponent(conversationId)}/rename`, { title });
}

/** 从列表删除会话（进行中/有待审批时 BFF 返回 409 conversation_active） */
export function agentDeleteConversation(conversationId: string) {
  return post<{ ok: boolean }>(`/conversations/${encodeURIComponent(conversationId)}/delete`, {});
}

/* SSE 订阅：EventSource 自动重连并带 Last-Event-ID，断线只补增量。
 * handlers 按事件名注册，返回关闭函数。
 * 鉴权：内部先换 ticket 再建连；ticket 过期导致连接被 401 关闭（readyState CLOSED）时
 * 自动重新取票重连；未登录/换票 401 走 onAuthError，不再重试。 */
const STREAM_EVENTS: AgentEventName[] = [
  'user_message', 'turn_start', 'assistant_delta', 'assistant_message',
  'tool_call', 'tool_result', 'permission_request', 'permission_resolved',
  'turn_end', 'turn_error', 'stream_closed', 'resync_required',
  'workflow_update',
];

export function openAgentStream(conversationId: string, handlers: AgentEventHandlers, opts: { sinceId?: number } = {}): () => void {
  let source: EventSource | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSeenEventId = opts.sinceId || 0;
  /* EventSource 自身重连沿用 Last-Event-ID 头；关闭后重新换票会创建新连接，
   * 必须把最新事件 ID 显式放入 sinceId，接续首次快照的游标。 */

  const attach = (es: EventSource) => {
    for (const type of STREAM_EVENTS) {
      const handler = handlers[type] as ((data: unknown, eventId: number) => void) | undefined;
      es.addEventListener(type, (ev) => {
        const evt = ev as MessageEvent & { lastEventId: string };
        const eventId = Number(evt.lastEventId) || 0;
        if (eventId > lastSeenEventId) lastSeenEventId = eventId;
        if (!handler) return;
        let data: unknown = null;
        try { data = JSON.parse(evt.data); } catch { /* 心跳等非 JSON 帧忽略 */ }
        handler(data, eventId);
      });
    }
    if (handlers.onOpen) es.onopen = handlers.onOpen;
    es.onerror = () => {
      handlers.onError?.();
      // 401（ticket 过期/失效）会使 EventSource 置 CLOSED 且不再自动重连：重新取票重连
      if (!closed && es.readyState === EventSource.CLOSED) {
        if (source === es) source = null;
        retryTimer = setTimeout(connectOnce, 3000);
      }
    };
  };

  const connectOnce = () => {
    if (closed) return;
    if (!currentToken()) {
      handlers.onAuthError?.(AUTH_MESSAGE);
      return;
    }
    agentStreamTicket().then(({ ticket }) => {
      if (closed) return;
      const es = new EventSource(
        `${AGENT_API_BASE}/stream?conversationId=${encodeURIComponent(conversationId)}&ticket=${encodeURIComponent(ticket)}`
        + (lastSeenEventId ? `&sinceId=${lastSeenEventId}` : ''),
      );
      source = es;
      attach(es);
    }).catch((e) => {
      if (closed) return;
      if (e instanceof AgentApiError && e.code === 'unauthorized') handlers.onAuthError?.(e.message);
      else {
        handlers.onError?.();
        retryTimer = setTimeout(connectOnce, 3000);
      }
    });
  };

  connectOnce();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    source?.close();
  };
}
