// Клиент REST API Task Hub и типы ответов.

export type Part = "morning" | "day" | "evening";
export type State = "backlog" | "planned" | "done" | "carry" | "archived";

export interface Waiting { id: number; title: string; hard: boolean }
export interface ChainRef { id: number; name: string; pos: number; total: number; label: string | null }
export interface ChecklistSummary { done: number; total: number; hermes: number; left_min: number }

export interface TaskBrief {
  id: number; title: string; kind: "task" | "idea"; state: State; day: string | null; until_day: string | null;
  part: Part | null; time: string | null; estimate_min: number | null; tag: string | null;
  type: { id: number; name: string } | null; chain: ChainRef | null; carried_from: string | null; carry_count: number;
  checklist: ChecklistSummary | null; waiting: Waiting[]; created_at: string; done_at: string | null; sort: number;
}

export interface Item {
  id: number; text: string; done: boolean; estimate_min: number | null; done_note: string | null;
  assignee: "me" | "hermes"; hermes_can: boolean; pos: number; children?: Item[]; progress?: [number, number] | null;
}
export interface Hint { text: string; source: "own" | "type"; type: string | null; version: number | null; latest?: number }
export interface Rel { id: number; title: string; state: State; hard: boolean; link_id: number }
export interface Step {
  id: number; pos: number; title: string; label: string; state: State; status: string; day: string | null;
  until_day: string | null; part: Part | null; checklist: ChecklistSummary | null; waiting: Waiting[];
}
export interface TaskFull extends TaskBrief {
  hint: Hint | null; own_hint: string | null; items: Item[];
  comments: { id: number; author: string; text: string; at: string }[];
  blocked_by: Rel[]; blocks: Rel[]; chain_steps: Step[]; history_count: number; freed?: { id: number; title: string }[];
}
export interface DayPlan {
  day: string; today: string; items: TaskBrief[]; now_id: number | null;
  counts: Record<"all" | "morning" | "day" | "evening" | "waiting" | "done", number>;
  carry: TaskBrief[]; parts: Record<Part, [string, string]>;
}
export interface Counts {
  today: string; day_open: number; backlog: number; ideas: number; archive: number; carry: number; chains: number; templates: number;
  types: number; hermes_today: { today: number; undone_today: number }; proposals: number;
}

// ---------- чат с Гермесом, «Подтвердить», уведомления, дайджесты ----------
export interface ProposalChange { label: string; tool: string; estimate_min: number | null; editable: string | null }
export interface Proposal {
  id: number; title: string; task_id: number | null; state: "pending" | "accepted" | "rejected"; source: string;
  created_at: string; decided_at: string | null; group_id: string | null; error: string | null; changes: ProposalChange[];
}
export type ChatItem =
  | { kind: "msg"; role: "me" | "hermes"; text: string; at: string | null; tools?: string[] }
  | { kind: "act"; at: string; group: Group }
  | { kind: "proposal"; at: string; proposal: Proposal }
  | { kind: "notice"; at: string; text: string; sent_at: string | null; error: string | null; due_at: string | null };
export interface ChatState { configured: boolean; error: string | null; items: ChatItem[]; busy: boolean; pending: string | null }
/** События хода из /api/chat/stream. */
export type RunEvent =
  | { t: "start"; run_id: string } | { t: "delta"; text: string } | { t: "tool"; id: string; text: string }
  | { t: "tool_done"; id: string | null; ok: boolean; text?: string }
  | { t: "approval"; text: string; command?: string; choices: string[] } | { t: "approved"; choice: string }
  | { t: "done"; ok: boolean; error?: string; stopped?: boolean };
export interface HermesInfo {
  configured: boolean; can_notify: boolean; ok: boolean; version: string | null; pinned: string; error: string | null;
  digests: { ok: boolean | null; at: number | null; error: string | null; jobs: { name: string; id: string; next_run_at: string | null }[] };
}
export interface ChainInfo {
  id: number; name: string; template: { id: number; name: string } | null; params: Record<string, unknown>;
  archived: boolean; created_at: string; done: number; total: number; current: string | null; carry_total: number;
  steps?: Step[];
}
export interface TypeChecklistItem { text: string; estimate_min: number | null; hermes_can: boolean }
export interface TaskType {
  id: number; name: string; default_title: string; hint: string; hint_version: number; checklist: TypeChecklistItem[];
  estimate_min: number | null; part: Part | null; updated_at: string;
  used_in: { template_id: number; template: string; step: number }[]; single_tasks: number;
}
export interface TplStep {
  id?: number; pos?: number; type_id: number | null; type?: string | null; title: string; short: string;
  day_offset: number; duration_days: number; part: Part | null; link_hard: boolean; estimate_min?: number | null;
  has_hint?: boolean; checklist_len?: number;
}
export interface Template { id: number; name: string; description: string; runs: number; steps: TplStep[] }
export interface Change { entity: string; entity_id: string; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
export interface Group {
  group_id: string; at: string; actor: "me" | "hermes" | "system"; source: string; summary: string; detail: string | null;
  tool: string | null; count: number; task_ids: number[]; undone_by: string | null; undo_of: string | null; changes: Change[];
}
export interface Conflict { entity: string; id: string; field: string | null; message: string }
export type Settings = Record<string, any>;
export interface Meta { mcp: { token_set: boolean; tools: number; last_call: string | null }; dev: boolean }

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, data: any) {
    super(data?.error || `Ошибка ${status}`);
    this.status = status;
    this.data = data;
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data);
  notify();
  return data as T;
}

// Подписка на любые изменения: навигация и панель Гермеса обновляют счётчики после каждого запроса.
const listeners = new Set<() => void>();
let pending = 0;
/** Экраны перечитывают данные (после своих правок и когда Гермес закончил дело). */
export function notify() {
  if (pending) return;
  pending = window.setTimeout(() => {
    pending = 0;
    listeners.forEach((f) => f());
  }, 30);
}
export function onChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

const qs = (p: Record<string, unknown>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const t = s.toString();
  return t ? "?" + t : "";
};

const get = <T,>(url: string) => fetch(url).then(async (r) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, d);
  return d as T;
});

export type HermesState = "think" | "write" | "work" | "wait" | "error" | "done";
export interface HermesJob {
  id: string; state: HermesState; source: "chat" | "telegram" | "schedule" | "api" | "cli"; what: string;
  task_id: number | null; task_title: string | null; started_at: string; state_at: string; link: string | null;
  can_stop: boolean; stop_note: string; groups: string[];
}
export interface HermesStatus {
  connected: boolean; now: string; jobs: HermesJob[]; seen_at: string | null;
  last: { summary: string; at: string; group_id: string } | null;
}

export const api = {
  hermesStatus: () => get<HermesStatus>("/api/hermes/status"),
  hermesStop: (id: string) => req<{ ok: boolean }>("POST", `/api/hermes/jobs/${encodeURIComponent(id)}/stop`, {}),
  hermesDismiss: (id: string) => req<{ ok: boolean }>("POST", `/api/hermes/jobs/${encodeURIComponent(id)}/dismiss`, {}),
  hermesInfo: () => get<HermesInfo>("/api/hermes/info"),
  chat: (taskId?: number) => get<ChatState>("/api/chat" + qs({ task_id: taskId })),
  chatSend: (taskId: number | undefined, text: string) => req<{ ok: true }>("POST", "/api/chat", { task_id: taskId ?? null, text }),
  chatStop: (taskId?: number) => req<{ ok: true }>("POST", "/api/chat/stop", { task_id: taskId ?? null }),
  chatApproval: (taskId: number | undefined, choice: string) => req<{ ok: true }>("POST", "/api/chat/approval", { task_id: taskId ?? null, choice }),
  chatStreamUrl: (taskId?: number) => "/api/chat/stream" + qs({ task_id: taskId }),
  proposals: (p: { state?: string; task_id?: number } = {}) => get<Proposal[]>("/api/proposals" + qs(p)),
  accept: (id: number, skip: number[] = [], edits: Record<number, string> = {}) => req<Proposal>("POST", `/api/proposals/${id}/accept`, { skip, edits }),
  reject: (id: number) => req<Proposal>("POST", `/api/proposals/${id}/reject`, {}),
  toHermes: (itemId: number) => req<{ ok: true }>("POST", `/api/items/${itemId}/to-hermes`, {}),
  digest: (kind: "morning" | "evening") => get<{ kind: string; day: string; text: string }>(`/api/digest/${kind}`),
  digestSync: () => req<HermesInfo["digests"]>("POST", "/api/digest/sync", {}),
  noticeTest: () => req<{ ok: true; sent_at: string }>("POST", "/api/notices/test", {}),
  counts: () => get<Counts>("/api/counts"),
  meta: () => get<Meta>("/api/meta"),
  day: (d?: string) => get<DayPlan>("/api/day" + qs({ d })),
  tasks: (p: { state?: State; kind?: string; q?: string; chain_id?: number }) => get<TaskBrief[]>("/api/tasks" + qs(p)),
  task: (id: number) => get<TaskFull>(`/api/tasks/${id}`),
  createTask: (b: Record<string, unknown>) => req<TaskFull>("POST", "/api/tasks", b),
  patchTask: (id: number, b: Record<string, unknown>) => req<TaskFull>("PATCH", `/api/tasks/${id}`, b),
  complete: (id: number, force = false) => req<TaskFull>("POST", `/api/tasks/${id}/complete`, { force }),
  reopen: (id: number) => req<TaskFull>("POST", `/api/tasks/${id}/reopen`),
  plan: (id: number, day: string, part?: Part | null) => req<TaskFull>("POST", `/api/tasks/${id}/plan`, { day, part }),
  backlog: (id: number) => req<TaskFull>("POST", `/api/tasks/${id}/backlog`),
  archive: (id: number) => req<TaskFull>("POST", `/api/tasks/${id}/archive`),
  deleteTask: (id: number) => req<{ ok: true }>("DELETE", `/api/tasks/${id}`),
  resolveAll: (to: "today" | "backlog") => req<{ moved: number }>("POST", "/api/carry/resolve-all", { to }),
  addItem: (taskId: number, b: { text: string; parent_id?: number | null; estimate_min?: number | null }) =>
    req<TaskFull>("POST", `/api/tasks/${taskId}/items`, b),
  patchItem: (id: number, b: Record<string, unknown>) => req<TaskFull>("PATCH", `/api/items/${id}`, b),
  checkItem: (id: number, done: boolean) => req<TaskFull>("POST", `/api/items/${id}/check`, { done }),
  deleteItem: (id: number) => req<TaskFull>("DELETE", `/api/items/${id}`),
  addComment: (taskId: number, text: string) => req<TaskFull>("POST", `/api/tasks/${taskId}/comments`, { text }),
  link: (blocker_id: number, blocked_id: number, hard = true) => req<{ id: number }>("POST", "/api/links", { blocker_id, blocked_id, hard }),
  unlink: (id: number) => req<{ ok: true }>("DELETE", `/api/links/${id}`),
  types: () => get<TaskType[]>("/api/types"),
  createType: (b: Partial<TaskType>) => req<TaskType>("POST", "/api/types", b),
  patchType: (id: number, b: Partial<TaskType>) => req<TaskType>("PATCH", `/api/types/${id}`, b),
  deleteType: (id: number) => req<{ ok: true }>("DELETE", `/api/types/${id}`),
  hintVersions: (id: number) => get<{ version: number; text: string; at: string; current: boolean }[]>(`/api/types/${id}/hints`),
  templates: () => get<Template[]>("/api/templates"),
  createTemplate: (b: { name: string; description?: string; steps: TplStep[] }) => req<Template>("POST", "/api/templates", b),
  putTemplate: (id: number, b: { name?: string; description?: string; steps?: TplStep[] }) => req<Template>("PUT", `/api/templates/${id}`, b),
  deleteTemplate: (id: number) => req<{ ok: true }>("DELETE", `/api/templates/${id}`),
  preview: (id: number, start: string, n?: string) =>
    get<{ pos: number; title: string; short: string; day: string; until_day: string | null; part: Part | null }[]>(
      `/api/templates/${id}/preview` + qs({ start, n })),
  runTemplate: (id: number, b: { start: string; name: string; n?: string | number | null }) => req<ChainInfo>("POST", `/api/templates/${id}/run`, b),
  chains: (archived = false) => get<ChainInfo[]>("/api/chains" + qs({ archived })),
  chain: (id: number) => get<ChainInfo>(`/api/chains/${id}`),
  createChain: (name: string, task_ids: number[]) => req<ChainInfo>("POST", "/api/chains", { name, task_ids }),
  archiveChain: (id: number, archived: boolean) => req<ChainInfo>("POST", `/api/chains/${id}/archive`, { archived }),
  journal: (p: { actor?: string; source?: string; task_id?: number; days?: number }) => get<Group[]>("/api/journal" + qs(p)),
  undo: (group: string, force = false) => req<{ group_id: string }>("POST", `/api/journal/${group}/undo`, { force }),
  settings: () => get<Settings>("/api/settings"),
  patchSettings: (b: Settings) => req<Settings>("PATCH", "/api/settings", b),
};
