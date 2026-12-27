// Клиент REST API Task Hub и типы ответов.
import type { Rule, TaskRepeat } from "./repeat";
import { dropDrafts } from "./util";

export type Part = "morning" | "day" | "evening";
export type State = "backlog" | "planned" | "done" | "carry" | "archived";

export interface Waiting { id: number; title: string; hard: boolean }
export interface ChainRef { id: number; name: string; pos: number; total: number; label: string | null }
export interface ChecklistSummary { done: number; total: number; hermes: number; left_min: number; /** сумма оценок пунктов */ est_min: number }

export interface TaskBrief {
  id: number; title: string; kind: "task" | "idea"; state: State; day: string | null; until_day: string | null;
  part: Part | null; time: string | null; estimate_min: number | null; tag: string | null;
  type: { id: number; name: string } | null; chain: ChainRef | null; carried_from: string | null; carry_count: number;
  checklist: ChecklistSummary | null; waiting: Waiting[]; created_at: string; done_at: string | null; sort: number;
  repeat: TaskRepeat | null; /** пропущено раз подряд */ missed: number; /** «Жду ответа» */ wait: { since: string; who: string | null } | null;
  /** Задача ведёт к вехе цели — значок цели в «Моём дне». */
  goal?: { goal_id: number; goal: string; milestone: string; main: boolean } | null;
  /** Минут на этот день — только в плане дня; null — оценки нет. */
  mins?: number | null;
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
  time?: string | null; done_at?: string | null;
}
export interface TaskFull extends TaskBrief {
  hint: Hint | null; own_hint: string | null; items: Item[];
  comments: { id: number; author: string; text: string; at: string }[];
  blocked_by: Rel[]; blocks: Rel[]; chain_steps: Step[]; history_count: number; freed?: { id: number; title: string }[]; next?: { id: number; day: string } | null;
  /** Шаг цепочки перенесли: сколько шагов после него можно сдвинуть на столько же дней (ответ на перенос). */
  rest?: { chain_id: number; chain: string; days: number; count: number } | null;
  articles?: ArticleRef[];
}
export interface DayPlan {
  day: string; today: string; items: TaskBrief[]; now_id: number | null;
  counts: Record<"all" | "morning" | "day" | "evening" | "waiting" | "done", number>;
  carry: TaskBrief[]; parts: Record<Part, [string, string]>;
  goal?: GoalStrip | null; goal_proposals?: Proposal[]; hours: DayHours;
}
/** «Часы в дне»: запланировано и доступно, минут; hint — что не помещается и какую задачу можно сдвинуть. */
export interface DayHours {
  parts: Record<Part, { avail: number; planned: number; unrated: number }>; none: { planned: number; unrated: number };
  avail: number; planned: number; unrated: number;
  hint: {
    part: Part | null; over: number; left_avail: number; until: string; cut: boolean;
    task: { id: number; title: string; mins: number } | null; to: Part | null; next_day: string;
  } | null;
}
/** Платёж на день календаря: из любого реестра с «датой с напоминанием». */
export interface CalPay {
  registry_id: number; record_id: number; title: string; amount: string; paid: boolean; late: boolean;
  task_day: string | null; task_set: boolean;
}
/** «Запланированные»: задачи и платежи по дням (пустые дни не приходят) и блок «Впереди». */
export interface Calendar {
  today: string; start: string; end: string;
  days: Record<string, { items: TaskBrief[]; pay: CalPay[] }>;
  ahead: { tomorrow: number; week: number; week_end: string; month: number; month_end: string; total: number;
    pay: (CalPay & { date: string }) | null };
}

export interface Counts {
  today: string; day_open: number; planned_ahead: number; backlog: number; ideas: number; archive: number; carry: number; /** «Жду ответа» */ answers: number; /** «Слежение»: сколько не в порядке */ watch_bad: number; chains: number; templates: number;
  types: number; hermes_today: { today: number; undone_today: number }; proposals: number;
  registries: { id: number; name: string; icon: string; count: number }[]; goals?: number; kb?: number; kb_pending?: number;
}

// ---------- слежение ----------
export type WatchKind = "site" | "port" | "disk" | "units";
export interface WatchItem {
  id: number; kind: WatchKind; name: string; target: string | null; short: string | null;
  state: "ok" | "new" | "trying" | "bad" | "cert" | "paused" | "off"; error: string | null; since: string | null;
  checked_at: string | null; paused_until: string | null; enabled: boolean; word: string | null; cert: boolean; task: boolean; night: boolean;
  warn: number; units: { u: string; n: string }[]; cert_until: string | null; cert_days: number | null;
  value: { pct?: number; free?: number; total?: number; on?: number; down?: string[] } | null; /** 24 часа: 1 — работало, 0 — сбой, null — не следили */ hours: (0 | 1 | null)[];
}
export interface WatchCard extends WatchItem {
  tasks: { id: number; title: string; done: boolean }[];
  events: { id: number; kind: "down" | "cert" | "start"; at: string; ended_at: string | null; text: string; took: string | null }[];
}

// ---------- справочник ----------
export type ArticleKind = "guide" | "quick";
export interface ArticleRef { id: number; title: string; kind: ArticleKind; version: number; via: "own" | "step" | "type" }
export interface ArticleVersion {
  version: number; note: string; actor: "me" | "hermes"; accepted: boolean; who: string; at: string; title: string; body?: string;
}
export interface ArticleBrief {
  id: number; title: string; kind: ArticleKind; kind_ru: string; section: string; version: number; updated_at: string; pos: number;
  last: ArticleVersion | null; step: string | null;
  /** начало текста — у экспресс-справки в списке */ lead?: string;
}
export interface UsedIn { target: "task" | "type" | "step" | "registry"; id: number; label: string; template_id?: number; pos?: number; state?: string; link_id?: number }
export interface ArticleComment {
  id: number; article_id: number; author: "me" | "hermes"; text: string; task_id: number | null; task_title: string | null; at: string;
  article?: string;
}
export interface Article extends ArticleBrief {
  body: string; minutes: number; created_at: string; versions: ArticleVersion[]; used_in: UsedIn[]; comments: ArticleComment[];
  proposals: Proposal[];
}
export interface KbList { guide: ArticleBrief[]; quick: ArticleBrief[]; pending: number; comments: number; sections: { name: string; count: number }[] }
export interface KbHit extends ArticleBrief { score: number; in_title: boolean; snippet: { before: string; hit: string; after: string } | null }
export interface KbOptions { tasks: { id: number; label: string }[]; types: { id: number; label: string }[]; steps: { id: number; label: string }[]; registries: { id: number; label: string }[] }

// ---------- цели ----------
export type GoalKind = "accum" | "rate" | "level" | "result";
export type SignalLevel = "ok" | "behind" | "red" | "none" | "low" | "done";
export interface GoalSignal { level: SignalLevel; text: string; short: string; days?: number; milestone?: string; overdue?: boolean }
export interface GoalSource {
  type: "manual" | "reg" | "ratio"; registry_id?: number; view_id?: number | null; measure?: "count" | "sum"; field_id?: number;
  date_field_id?: number; num_view_id?: number | null; den_view_id?: number | null; min_den?: number;
}
export interface GoalBar { start: string; label: string; value: number | null; current: boolean; before: boolean; met: boolean }
export interface MsLink {
  type: "chain" | "task" | "template"; id: number; name: string; done: number; total: number; current?: string | null;
  planned?: boolean; state?: string; template?: string; label?: string;
}
export interface MsMeasure {
  value: number | null; target: number; direction: "ge" | "le"; plan: number; met: boolean; lag: number;
  source: GoalSource; low?: boolean; text: string;
}
export interface Milestone {
  id: number; name: string; day: string; note: string; why: string; origin: string; measure: MsMeasure | null;
  links: MsLink[]; done: boolean; done_by: string | null; manual_done: boolean; signal: GoalSignal; start: string; when: string;
}
export interface Goal {
  id: number; name: string; kind: GoalKind; kind_text: string; unit: string; target: number; direction: "ge" | "le";
  deadline: string | null; start_value: number | null; period: "day" | "week" | "month" | null; since: string | null;
  is_main: boolean; state: "active" | "reached" | "closed"; source: GoalSource; rules: string; created_at: string;
  closed_at: string | null; value: number | null; value_text: string; of_text: string; label: string; plan: number;
  plan_text: string; progress: number; plan_progress: number; signal: GoalSignal; own_signal: GoalSignal;
  milestone_signal: GoalSignal | null; next_milestone: { id: number; name: string; day: string; signal: GoalSignal } | null;
  milestones_count: number; milestones_done: number; color: "red" | "amber" | "teal" | "gray"; digest: string; sub: string;
  need_text?: string; gap_text?: string | null; left_days?: number; timeline?: { start: string; end: string };
  bars?: GoalBar[]; done_k?: number; done_m?: number; streak?: number; period_title?: string; below_days?: number;
  milestones?: Milestone[]; source_text?: string; say?: string; values?: { id: number; day: string; value: number; milestone_id: number | null }[];
  proposals?: { id: number; title: string; items: number; at: string; changes: string[] }[]; error?: string;
}
export interface GoalList {
  goals: Goal[]; main_id: number | null; today: string;
  archive: { id: number; name: string; state: "reached" | "closed"; closed_at: string | null; kind: GoalKind; target_text: string }[];
}
export interface GoalSources {
  registries: { id: number; name: string; count: number; views: { id: number; name: string }[];
    numbers: { id: number; name: string; kind: string }[]; dates: { id: number; name: string }[] }[];
  chains: { id: number; name: string }[]; templates: { id: number; name: string }[]; tasks: { id: number; title: string }[];
}
export interface GoalStrip {
  id: number; name: string; progress: number; color: Goal["color"]; signal: GoalSignal; value_text: string; of_text: string;
  kind: GoalKind; label?: string; next_milestone: Goal["next_milestone"];
}

// ---------- свои реестры ----------
export type FieldKind = "text" | "number" | "money" | "date" | "reminder" | "status" | "flag" | "url" | "ref" | "tasklink";
export type Color = "gray" | "teal" | "amber" | "red" | "blue" | "violet";
export type Repeat = "none" | "week" | "month" | "quarter" | "year";
export interface StatusValue { v: string; c: Color }
export interface FieldOpts {
  values?: StatusValue[]; registry_id?: number; remind?: number | null; repeat?: Repeat; auto?: "created" | "updated"; sub?: boolean;
  /** Поле баланса в «Оплатах» (balance, threshold, state …): значения пишет Task Hub, в карточке — блок «Баланс». */
  sys?: string;
}
export interface RegField {
  id: number; name: string; kind: FieldKind; kind_ru: string; pos: number; required: boolean; unique: boolean;
  in_table: boolean; opts: FieldOpts; warning: string | null;
}
export interface Reminder { date: string | null; repeat: Repeat; remind: number; task: boolean }
export type Value = string | number | boolean | Reminder | { task: number } | { chain: number } | null;
export interface FilterCond { field_id: number; op: string; value?: unknown }
export interface RegView { id: number; name: string; filters: FilterCond[]; pos: number }
export interface RegBrief { id: number; name: string; icon: string; count: number; pos: number }
export interface PaySummary {
  kind: "pay"; month: number; week: { count: number; amount: number };
  /** Плитка «Ниже порога» — у «Оплат» (system = payments); followed — сколько записей со «Следить за балансом». */
  low: { followed: number; count: number; first: { record_id: number; title: string; balance: number | null; threshold: number | null; unit: string } | null } | null;
  next: { date: string; title: string; amount: number; record_id: number; days: number } | null;
}
export interface StatusSummary {
  kind: "status"; field_id: number; total: number; tiles: { label: string; color: Color; count: number }[];
  free: { label: string; count: number } | null;
}
export interface Registry extends RegBrief {
  opts: {
    note?: string; card_note?: string; tiles?: boolean; avatars?: boolean; board?: { field_id?: number };
    /** Пустое состояние заготовки: заголовок, текст, подписи кнопок, вставка списка, заглушка карточки. */
    empty?: { title?: string; text?: string; add?: string; import?: string; paste?: boolean; card?: string; card_hint?: string };
    /** «payments» — реестр «Оплаты»: у записей бывает «Следить за балансом». */
    system?: string;
  };
  fields: RegField[]; views: RegView[]; pay: { money: number | null; reminder: number; remind_default: number } | null;
  incoming: { field_id: number; registry_id: number; registry: string; name: string }[]; board_field: number | null;
  summary: PaySummary | StatusSummary | null; view_counts: Record<string, number>;
  hermes: { summary: string; group_id: string; at: string; undone: boolean } | null;
  articles?: ArticleRef[];
}
export type Backlinks = Record<string, { id: number; title: string }[]>;
export interface RecordRow {
  id: number; registry_id: number; data: Record<string, Value>; title: string; created_at: string; updated_at: string;
  pay_task_id: number | null; back: Backlinks;
}
export interface RecordList {
  total: number; count: number; titles: Record<string, string>; rows: RecordRow[];
  /** У «Оплат»: записи со «Следить за балансом» (ключ — id записи). */
  balances?: Record<string, BalanceService>;
}
export interface PayRow { at: string; actor: string; source: string; amount: string | null; for: string | null; group_id: string | null;
  /** «topup» — баланс заметно вырос: «пополнено: было → стало». */
  kind?: "topup"; text?: string }
/** Строка общей «Истории оплат»; record_id: null — запись с тех пор удалили, sum — рубли для итога месяца. */
export interface PayLogRow { record_id: number | null; title: string; at: string; actor: string; source: string; amount: string | null; sum: number; kind?: "topup"; text?: string }
export interface RecordCard extends Omit<RecordRow, "back"> {
  registry: RegBrief; titles: Record<string, string>; back: Backlinks;
  tasks: { id: number; title: string; state: State; day: string | null; why: string }[];
  chains: { id: number; name: string; field: string; total: number; done: number }[];
  payments: PayRow[];
  /** «Следить за балансом» включено — баланс, порог, ключ (только последние 4 знака) и показания. */
  balance: (BalanceService & { readings: { at: string; value: number }[] }) | null;
  history: { at: string; actor: string; source: string; summary: string; group_id: string; undone: boolean; tool: string | null }[];
}
export interface RegMeta {
  items: RegBrief[]; templates: { key: string; name: string; icon: string; fields: string[]; exists: boolean }[];
  kinds: { kind: FieldKind; ru: string }[]; colors: Color[]; repeats: Record<Repeat, string>; ops: Record<string, string>;
}
export interface ImportPreview {
  delimiter: string; header: boolean; total: number; rows: string[][];
  columns: { index: number; name: string; field_id: number | null }[];
}
export interface ImportResult { created: number; updated: number; skipped: number; errors: { line: number; error: string }[]; group_id: string | null }

// ---------- чат с Гермесом, «Подтвердить», уведомления, дайджесты ----------
export interface DiffPiece { before: string; del: string; ins: string; after: string; missing?: boolean }
export interface ProposalChange {
  label: string; tool: string; estimate_min: number | null; editable: string | null; why?: string | null; diff?: DiffPiece[] | null;
  /** Что внутри нового шаблона или типа: шаги, подсказка, чек-лист. */
  inside?: string | null;
}
export interface Proposal {
  id: number; title: string; task_id: number | null; goal_id?: number | null; article_id?: number | null; outcome?: string | null;
  state: "pending" | "accepted" | "rejected"; source: string;
  created_at: string; decided_at: string | null; group_id: string | null; error: string | null; changes: ProposalChange[];
}
export type ChatItem =
  | { kind: "msg"; role: "me" | "hermes"; text: string; at: string | null; tools?: string[]; run?: string }
  | { kind: "act"; at: string; group: Group }
  | { kind: "proposal"; at: string; proposal: Proposal }
  | { kind: "notice"; at: string; text: string; sent_at: string | null; error: string | null; due_at: string | null };
/** Какой это чат: общий чат дня, раздел или объект. label — «Общий чат», «Цели», «Цель»; name — дата или имя. */
export interface ChatScope { scope: string; label: string; name: string | null; link: string; task_id: number | null; bar: string }
/** Разговор = сессия Hermes; прошлые — только для чтения. msgs — сообщений (null — разговор до этапа 6). */
export interface ChatThreadInfo { id: number; label: string; title: string; msgs: number | null; day: string | null; created_at: string; last_at: string | null; current: boolean }
export interface ChatState {
  configured: boolean; error: string | null; items: ChatItem[]; busy: boolean; pending: string | null;
  scope: ChatScope; thread: ChatThreadInfo | null; read_only: boolean; past: boolean;
}
/** События хода из /api/chat/stream. */
export type RunEvent =
  | { t: "start"; run_id: string } | { t: "delta"; text: string } | { t: "tool"; id: string; text: string }
  | { t: "tool_done"; id: string | null; ok: boolean; text?: string }
  | { t: "approval"; text: string; command?: string; choices: string[] } | { t: "approved"; choice: string }
  | { t: "done"; ok: boolean; error?: string; stopped?: boolean };
/** Последний дайджест: дошёл ли в Telegram и если нет — почему. */
export interface DigestLast { at: string; ok: boolean; error: string | null }
export interface HermesInfo {
  configured: boolean; can_notify: boolean; ok: boolean; version: string | null; pinned: string; error: string | null;
  /** goals — задание Гермеса «Цели»; ok: null — ещё не запускалось. */
  digests: {
    morning: DigestLast | null; evening: DigestLast | null;
    goals: { on: boolean; ok: boolean | null; at: string | null; error: string | null; next: string | null };
  };
}
export interface ChainInfo {
  id: number; name: string; template: { id: number; name: string } | null; params: Record<string, unknown>;
  archived: boolean; created_at: string; done: number; total: number; current: string | null; carry_total: number;
  steps?: Step[];
  /** Вехи действующих целей, к которым ведёт цепочка, и записи реестров, привязанные к ней. */
  milestones?: { id: number; name: string; goal_id: number; goal: string; day: string; done: boolean }[];
  records?: { registry_id: number; registry: string; field_id: number; count: number }[];
}
/** Сдвиг цепочки: что и куда переедет. late — вехи, к которым она не успевает, error — почему так нельзя. */
export interface ShiftPlan {
  chain: { id: number; name: string }; days: number; count: number; from: number; min_days: number; error: string | null;
  late: { id: number; name: string; day: string; over: number }[];
  steps: { id: number; pos: number; title: string; state: State; moves: boolean; day: string | null; until_day: string | null; new_day: string | null; new_until: string | null }[];
}
interface StepDays { day_offset: number; duration_days: number }
/** Шаблон из цепочки, ещё не созданный: дни «как вышло» и «как планировали», что идёт с собой. */
export interface ChainDraft {
  chain: { id: number; name: string }; done: boolean; prefer: "fact" | "plan"; fact_days: number; plan_days: number;
  n: { value: string; /** с этим числом цепочку запускали */ sure: boolean } | null;
  steps: { pos: number; title: string; title_n: string; fact: StepDays; plan: StepDays; items: number; subitems: boolean; hint: boolean; article: string | null; type: string | null; new_type: boolean }[];
}
/** Невыполненная веха — выбор при запуске шаблона; templates — какие шаблоны она ждёт. */
export interface OpenMilestone { id: number; name: string; day: string; goal_id: number; goal: string; templates: number[] }
export interface TypeChecklistItem { text: string; estimate_min: number | null; hermes_can: boolean }
export interface TaskType {
  id: number; name: string; default_title: string; hint: string; hint_version: number; checklist: TypeChecklistItem[];
  estimate_min: number | null; part: Part | null; updated_at: string;
  used_in: { template_id: number; template: string; step: number }[]; single_tasks: number;
  article?: { id: number; title: string } | null; article_id?: number | null;
}
export interface TplStep {
  id?: number; pos?: number; type_id: number | null; type?: string | null; title: string; short: string;
  day_offset: number; duration_days: number; part: Part | null; link_hard: boolean; estimate_min?: number | null;
  has_hint?: boolean; checklist_len?: number; article_id?: number | null; article?: { id: number; title: string } | null;
}
export interface Template { id: number; name: string; description: string; runs: number; steps: TplStep[] }
export interface Change { entity: string; entity_id: string; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
export interface Group {
  group_id: string; at: string; actor: "me" | "hermes" | "system"; source: string; summary: string; detail: string | null;
  tool: string | null; count: number; task_ids: number[]; undone_by: string | null; undo_of: string | null; changes: Change[];
}
export interface Conflict { entity: string; id: string; field: string | null; message: string }
export type Settings = Record<string, any>;
export interface Meta {
  mcp: { token_set: boolean; tools: number; last_call: string | null }; dev: boolean; version: string;
  public: boolean; auth: { required: boolean };
}
/** Копии базы: последняя ночная, что не вышло, какая копия на ПК (null — ПК её не забирал). */
export interface Backup {
  last: { at: string; size: number } | null; kept: number; late: boolean;
  error: { at: string; text: string } | null; pc: { at: string; days: number; late: boolean } | null;
}
export interface AuthStatus { required: boolean; configured: boolean; logged_in: boolean; trusted_device: boolean }
export interface AuthDevice { id: number; label: string; created_at: string; last_seen: string; current: boolean }
export interface SetupInfo { secret: string; uri: string; qr: string; min_password: number; replaces: boolean }

/** Сессия кончилась (401 с login) — показать вход: слушает main.tsx. */
export const LOGIN_EVENT = "th-login";
function needLogin(status: number, data: any) {
  if (status === 401 && data?.login) window.dispatchEvent(new Event(LOGIN_EVENT));
}

/** Как подключить Гермеса: в установленном Task Hub — ярлык в «Пуске», на ПК разработки — скрипт из build/. */
export const connectStep = (dev: boolean | undefined, devTail = "") =>
  dev === false ? "Запустите «Пуск → Task Hub → Подключить Гермеса»" : `Запустите build/hermes-connect.mjs${devTail}`;

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, data: any) {
    super(data?.error || `Ошибка ${status}`);
    this.status = status;
    this.data = data;
  }
}

// ---------- связь ----------
// Сеть не ответила или вместо Task Hub ответил nginx (502–504 без JSON: служба перезапускается). На телефоне об этом
// говорит полоса «Нет связи»; понятный текст ошибки записи — на любом экране.
export class NetError extends Error {}
let netDown = false;
let netAt = 0;
const netSubs = new Set<() => void>();
function setNet(down: boolean) {
  if (!down) netAt = Date.now();
  if (down === netDown) return;
  netDown = down;
  netSubs.forEach((f) => f());
}
export const net = {
  down: () => netDown,
  /** Время последнего ответа — «данные на 09:41». */
  at: () => netAt,
  on: (f: () => void) => {
    netSubs.add(f);
    return () => void netSubs.delete(f);
  },
};
async function call(url: string, init?: RequestInit): Promise<Response> {
  const lost = () => {
    setNet(true);
    return new NetError(init?.method ? "Нет связи, не сохранилось. Повторите позже" : "Нет связи с Task Hub");
  };
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    throw lost();
  }
  if (r.status >= 502 && r.status <= 504 && !(r.headers.get("content-type") || "").includes("json")) throw lost();
  setNet(false);
  return r;
}

async function req<T>(method: string, url: string, body?: unknown, quiet = false): Promise<T> {
  const r = await call(url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    needLogin(r.status, data);
    throw new ApiError(r.status, data);
  }
  if (!quiet) {
    own = Math.max(own, Number(r.headers.get("x-th-rev")) || 0);
    did = r.headers.get("x-th-did");
    notify();
  }
  return data as T;
}

// Подписка на любые изменения: навигация и панель Гермеса обновляют счётчики после каждого запроса.
const listeners = new Set<(soft: boolean) => void>();
let pending = 0, hard = false;
let own = 0;
let did: string | null = null;
/** Что сделала последняя правка с этой страницы: номер действия в журнале. */
export const lastDid = () => did;
/** Номер изменений базы, который экраны уже учли своей правкой. */
export const ownRev = () => own;
/** Экраны перечитывают данные: после своих правок и когда Гермес закончил дело. soft — изменилось где-то ещё (live.ts): экран
 * меняется, только если пришло другое. */
export function notify(soft = false) {
  if (!soft) hard = true;
  if (pending) return;
  pending = window.setTimeout(() => {
    const s = !hard;
    pending = 0;
    hard = false;
    listeners.forEach((f) => f(s));
  }, 30);
}
export function onChange(f: (soft: boolean) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

const qs = (p: Record<string, unknown>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const t = s.toString();
  return t ? "?" + t : "";
};

// Какие GET-адреса загрузчик запросил сразу, до первого await: по ним useData находит свой прошлый ответ.
let tracked: string[] | null = null;
export function trackGets<T>(f: () => T): [T, string[]] {
  const prev = tracked;
  const mine: string[] = [];
  tracked = mine;
  try {
    return [f(), mine];
  } finally {
    tracked = prev;
  }
}

const get = <T,>(url: string) => {
  tracked?.push(url);
  return call(url).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      needLogin(r.status, d);
      throw new ApiError(r.status, d);
    }
    return d as T;
  });
};

export type HermesState = "think" | "write" | "work" | "wait" | "error" | "done";
export interface HermesJob {
  id: string; state: HermesState; source: "chat" | "telegram" | "schedule" | "api" | "cli"; what: string;
  task_id: number | null; task_title: string | null; started_at: string; state_at: string; link: string | null;
  can_stop: boolean; stop_note: string; groups: string[]; chat_label?: string | null;
}
export interface HermesStatus {
  /** Номер изменений базы, день и версия Task Hub — по ним экран обновляется сам (live.ts). */
  rev: number; today: string; version: string;
  connected: boolean; now: string; jobs: HermesJob[]; seen_at: string | null;
  last: { summary: string; at: string; group_id: string } | null;
}

export type Provider = "aitunnel" | "kie" | "elysium" | "custom" | "manual";
export interface BalanceService {
  record_id: number; name: string; provider: Provider; provider_ru: string;
  url: string | null; header: string | null; prefix: string | null; path: string | null;
  /** Сам ключ Task Hub не отдаёт никогда — только «задан» и последние 4 знака. */
  key_set: boolean; key_hint: string | null; key_set_at: string | null;
  checked_at: string | null; ok_at: string | null; error: string | null; fails: number;
  balance: number | null; unit: string; budget: number | null; threshold: number | null; days_threshold: number | null;
  days_left: number | null; checked: string | null; state: string | null; topup: string | null; approx: string | null;
  alert_task_id: number | null; low: boolean;
}
export interface BalanceOverview {
  available: boolean; registry_id: number | null;
  providers: { key: Provider; ru: string; unit: string; topup: string | null }[]; items: BalanceService[];
}
export interface BalanceBody {
  name?: string; provider?: Provider; key?: string; url?: string; header?: string; prefix?: string; path?: string;
  unit?: string; threshold?: number | null; days_threshold?: number | null; topup?: string; balance?: number | null;
}

export const api = {
  balances: () => get<BalanceOverview>("/api/balances"),
  watch: () => get<{ items: WatchItem[]; every: number; bad: number }>("/api/watch"),
  watchCard: (id: number) => get<WatchCard>(`/api/watch/${id}`),
  watchUnits: () => get<{ items: { u: string; n: string; on: boolean }[] }>("/api/watch/units"),
  watchCreate: (b: Record<string, unknown>) => req<WatchCard>("POST", "/api/watch", b),
  watchPatch: (id: number, b: Record<string, unknown>) => req<WatchCard>("PATCH", `/api/watch/${id}`, b),
  watchDelete: (id: number) => req<{ ok: true }>("DELETE", `/api/watch/${id}`),
  watchCheck: (id: number) => req<WatchCard>("POST", `/api/watch/${id}/check`),
  watchCheckAll: () => req<{ items: WatchItem[]; bad: number }>("POST", "/api/watch/check"),
  watchPause: (id: number, hours: number) => req<WatchCard>("POST", `/api/watch/${id}/pause`, { hours }),
  balanceCreate: (b: BalanceBody) => req<BalanceService>("POST", "/api/balances", b),
  balancePatch: (id: number, b: BalanceBody) => req<BalanceService>("PATCH", `/api/balances/${id}`, b),
  balanceFollow: (recId: number, b: BalanceBody) => req<BalanceService>("POST", `/api/records/${recId}/balance`, b),
  balanceUnfollow: (recId: number) => req<{ ok: true }>("DELETE", `/api/records/${recId}/balance`),
  balanceKeyDelete: (id: number) => req<BalanceService>("DELETE", `/api/balances/${id}/key`),
  balanceCheck: (id: number) => req<BalanceService>("POST", `/api/balances/${id}/check`, {}),
  balanceReadings: (id: number) => get<{ items: { at: string; value: number }[] }>(`/api/balances/${id}/readings`),
  hermesStatus: () => get<HermesStatus>("/api/hermes/status"),
  hermesStop: (id: string) => req<{ ok: boolean }>("POST", `/api/hermes/jobs/${encodeURIComponent(id)}/stop`, {}),
  hermesDismiss: (id: string) => req<{ ok: boolean }>("POST", `/api/hermes/jobs/${encodeURIComponent(id)}/dismiss`, {}),
  hermesInfo: () => get<HermesInfo>("/api/hermes/info"),
  chat: (scope: string, thread?: number) => get<ChatState>("/api/chat" + qs({ scope, thread })),
  chatThreads: (scope: string) => get<{ scope: string; threads: ChatThreadInfo[] }>("/api/chat/threads" + qs({ scope })),
  chatNew: (scope: string) => req<{ ok: true; closed: number | null }>("POST", "/api/chat/new", { scope }),
  chatSend: (scope: string, text: string) => req<{ ok: true }>("POST", "/api/chat", { scope, text }),
  chatStop: (scope: string) => req<{ ok: true }>("POST", "/api/chat/stop", { scope }),
  chatApproval: (scope: string, choice: string) => req<{ ok: true }>("POST", "/api/chat/approval", { scope, choice }),
  chatStreamUrl: (scope: string) => "/api/chat/stream" + qs({ scope }),
  proposals: (p: { state?: string; task_id?: number } = {}) => get<Proposal[]>("/api/proposals" + qs(p)),
  accept: (id: number, skip: number[] = [], edits: Record<number, string> = {}) => req<Proposal>("POST", `/api/proposals/${id}/accept`, { skip, edits }),
  reject: (id: number) => req<Proposal>("POST", `/api/proposals/${id}/reject`, {}),
  toHermes: (itemId: number) => req<{ ok: true }>("POST", `/api/items/${itemId}/to-hermes`, {}),
  digest: (kind: "morning" | "evening") => get<{ kind: string; day: string; text: string }>(`/api/digest/${kind}`),
  digestSync: () => req<{ ok: boolean; error: string | null }>("POST", "/api/digest/sync", {}),
  noticeTest: () => req<{ ok: true; sent_at: string }>("POST", "/api/notices/test", {}),
  counts: () => get<Counts>("/api/counts"),
  health: () => get<{ ok: boolean }>("/api/health"),
  meta: () => get<Meta>("/api/meta"),
  backup: () => get<Backup>("/api/backup"),
  backupNow: () => req<Backup>("POST", "/api/backup", {}),
  authStatus: () => get<AuthStatus>("/api/auth/status"),
  login: (password: string, code: string) => req<{ ok: boolean }>("POST", "/api/auth/login", { password, code }, true),
  logout: () => req<{ ok: boolean }>("POST", "/api/auth/logout", {}, true).then((r) => { dropDrafts(); return r; }),
  setupStart: (token: string) => req<SetupInfo>("POST", "/api/auth/setup/start", { token }, true),
  setupFinish: (token: string, password: string, code: string) =>
    req<{ ok: boolean }>("POST", "/api/auth/setup/finish", { token, password, code }, true),
  authDevices: () => get<{ configured: boolean; required: boolean; devices: AuthDevice[] }>("/api/auth/devices"),
  forgetDevice: (id: number) => req<{ ok: boolean; self: boolean }>("DELETE", `/api/auth/devices/${id}`, undefined, true),
  logoutAll: () => req<{ ok: boolean }>("POST", "/api/auth/logout-all", {}, true),
  changePassword: (current: string, next: string, code: string) =>
    req<{ ok: boolean }>("POST", "/api/auth/password", { current, new: next, code }, true),
  day: (d?: string) => get<DayPlan>("/api/day" + qs({ d })),
  calendar: (start: string, end: string) => get<Calendar>("/api/calendar" + qs({ start, end })),
  repeat: (id: number, repeat: Rule | null) => req<TaskFull>("POST", `/api/tasks/${id}/repeat`, { repeat }),
  skip: (id: number) => req<TaskFull>("POST", `/api/tasks/${id}/skip`),
  wait: (id: number, until: string, who: string) => req<TaskFull>("POST", `/api/tasks/${id}/wait`, { until, who }),
  answered: (id: number) => req<TaskFull>("POST", `/api/tasks/${id}/answered`),
  tasks: (p: { state?: State; kind?: string; q?: string; chain_id?: number; /** «Жду ответа» */ answer?: number }) => get<TaskBrief[]>("/api/tasks" + qs(p)),
  task: (id: number) => get<TaskFull>(`/api/tasks/${id}`),
  createTask: (b: Record<string, unknown>) => req<TaskFull>("POST", "/api/tasks", b),
  createTasks: (tasks: Record<string, unknown>[]) => req<{ ids: number[] }>("POST", "/api/tasks/bulk", { tasks }),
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
  type: (id: number) => get<TaskType>(`/api/types/${id}`),
  createType: (b: Partial<TaskType>) => req<TaskType>("POST", "/api/types", b),
  patchType: (id: number, b: Partial<TaskType>) => req<TaskType>("PATCH", `/api/types/${id}`, b),
  deleteType: (id: number) => req<{ ok: true }>("DELETE", `/api/types/${id}`),
  hintVersions: (id: number) => get<{ version: number; text: string; at: string; current: boolean }[]>(`/api/types/${id}/hints`),
  templates: () => get<Template[]>("/api/templates"),
  template: (id: number) => get<Template>(`/api/templates/${id}`),
  createTemplate: (b: { name: string; description?: string; steps: TplStep[] }) => req<Template>("POST", "/api/templates", b),
  putTemplate: (id: number, b: { name?: string; description?: string; steps?: TplStep[] }) => req<Template>("PUT", `/api/templates/${id}`, b),
  deleteTemplate: (id: number) => req<{ ok: true }>("DELETE", `/api/templates/${id}`),
  preview: (id: number, start: string, n?: string) =>
    get<{ pos: number; title: string; short: string; day: string; until_day: string | null; part: Part | null }[]>(
      `/api/templates/${id}/preview` + qs({ start, n })),
  runTemplate: (id: number, b: { start: string; name: string; n?: string | number | null; milestone_id?: number | null }) => req<ChainInfo>("POST", `/api/templates/${id}/run`, b),
  chains: (archived = false) => get<ChainInfo[]>("/api/chains" + qs({ archived })),
  chain: (id: number) => get<ChainInfo>(`/api/chains/${id}`),
  createChain: (name: string, task_ids: number[]) => req<ChainInfo>("POST", "/api/chains", { name, task_ids }),
  renameChain: (id: number, name: string) => req<ChainInfo>("PATCH", `/api/chains/${id}`, { name }),
  addToChain: (id: number, task_id: number) => req<ChainInfo>("POST", `/api/chains/${id}/add`, { task_id }),
  shiftPlan: (id: number, from: number, days: number) => get<ShiftPlan>(`/api/chains/${id}/shift` + qs({ from, days })),
  shiftChain: (id: number, b: { from?: number; after?: number; days: number; /** действие, к которому присоединить */ join?: string | null }) => req<ShiftPlan>("POST", `/api/chains/${id}/shift`, b),
  chainDraft: (id: number) => get<ChainDraft>(`/api/chains/${id}/template`),
  chainTemplate: (id: number, b: { name: string; days: "fact" | "plan"; titles: string[]; n: boolean }) => req<Template>("POST", `/api/chains/${id}/template`, b),
  archiveChain: (id: number, archived: boolean) => req<ChainInfo>("POST", `/api/chains/${id}/archive`, { archived }),
  journal: (p: { actor?: string; source?: string; task_id?: number; days?: number }) => get<Group[]>("/api/journal" + qs(p)),
  undo: (group: string, force = false) => req<{ group_id: string }>("POST", `/api/journal/${group}/undo`, { force }),
  regMeta: () => get<RegMeta>("/api/registries"),
  registry: (id: number) => get<Registry>(`/api/registries/${id}`),
  createRegistry: (name: string, fields: Partial<RegField>[]) => req<Registry>("POST", "/api/registries", { name, fields }),
  fromTemplate: (key: string) => req<Registry>("POST", "/api/registries/template", { key }),
  patchRegistry: (id: number, b: { name?: string; icon?: string; opts?: Record<string, unknown> }) => req<Registry>("PATCH", `/api/registries/${id}`, b),
  deleteRegistry: (id: number) => req<{ ok: true }>("DELETE", `/api/registries/${id}`),
  addField: (rid: number, b: Partial<RegField>) => req<RegField>("POST", `/api/registries/${rid}/fields`, b),
  patchField: (id: number, b: Partial<RegField>) => req<RegField>("PATCH", `/api/fields/${id}`, b),
  deleteField: (id: number) => req<{ ok: true }>("DELETE", `/api/fields/${id}`),
  reorderFields: (rid: number, ids: number[]) => req<{ ok: true }>("POST", `/api/registries/${rid}/fields/reorder`, { ids }),
  kindPreview: (id: number, kind: FieldKind) => get<{ ok: number; bad: number; examples: string[] }>(`/api/fields/${id}/kind-preview` + qs({ kind })),
  records: (rid: number, p: { view?: number; q?: string; sort?: number; desc?: boolean; filters?: FilterCond[] }) =>
    get<RecordList>(`/api/registries/${rid}/records` + qs({ view: p.view, q: p.q, sort: p.sort, desc: p.desc || undefined,
      filters: p.filters?.length ? JSON.stringify(p.filters) : undefined })),
  record: (id: number) => get<RecordCard>(`/api/records/${id}`),
  createRecord: (rid: number, values: Record<string, unknown>) => req<RecordCard>("POST", `/api/registries/${rid}/records`, { values }),
  patchRecord: (id: number, values: Record<string, unknown>) => req<RecordCard>("PATCH", `/api/records/${id}`, { values }),
  bulkRecords: (rid: number, ids: number[], values: Record<string, unknown>) => req<{ updated: number }>("POST", `/api/registries/${rid}/records/bulk`, { ids, values }),
  deleteRecords: (ids: number[]) => req<{ deleted: number }>("POST", "/api/records/delete", { ids }),
  paid: (id: number) => req<RecordCard>("POST", `/api/records/${id}/paid`, {}),
  payLog: (rid: number) => get<{ items: PayLogRow[]; more: boolean }>(`/api/registries/${rid}/payments`),
  createView: (rid: number, name: string, filters: FilterCond[]) => req<RegView>("POST", `/api/registries/${rid}/views`, { name, filters }),
  deleteView: (id: number) => req<{ ok: true }>("DELETE", `/api/views/${id}`),
  importPreview: (rid: number, text: string, header?: boolean) => req<ImportPreview>("POST", `/api/registries/${rid}/import/preview`, { text, header }),
  importRun: (rid: number, b: { text: string; header: boolean; mapping: Record<string, number | null>; source?: string }) =>
    req<ImportResult>("POST", `/api/registries/${rid}/import`, b),
  goals: () => get<GoalList>("/api/goals"),
  goal: (id: number) => get<Goal>(`/api/goals/${id}`),
  goalSources: () => get<GoalSources>("/api/goals/sources"),
  /** Предпросмотр формы — без оповещения экранов: он ничего не меняет. */
  goalPreview: (b: Record<string, unknown>) => req<Goal>("POST", "/api/goals/preview", b, true),
  createGoal: (b: Record<string, unknown>) => req<Goal>("POST", "/api/goals", b),
  patchGoal: (id: number, b: Record<string, unknown>) => req<Goal>("PATCH", `/api/goals/${id}`, b),
  deleteGoal: (id: number) => req<{ ok: true }>("DELETE", `/api/goals/${id}`),
  goalMain: (id: number) => req<Goal>("POST", `/api/goals/${id}/main`, {}),
  goalClose: (id: number, reached: boolean) => req<Goal>("POST", `/api/goals/${id}/close`, { reached }),
  goalReopen: (id: number) => req<Goal>("POST", `/api/goals/${id}/reopen`, {}),
  goalValue: (id: number, b: { value: number | string; day?: string; milestone_id?: number; add?: boolean }) =>
    req<Goal>("POST", `/api/goals/${id}/value`, b),
  goalReplan: (id: number) => req<{ ok: true; state: string }>("POST", `/api/goals/${id}/replan`, {}),
  openMilestones: () => get<OpenMilestone[]>("/api/milestones"),
  createMilestone: (gid: number, b: Record<string, unknown>) => req<Goal>("POST", `/api/goals/${gid}/milestones`, b),
  patchMilestone: (id: number, b: Record<string, unknown>) => req<Goal>("PATCH", `/api/milestones/${id}`, b),
  deleteMilestone: (id: number) => req<Goal>("DELETE", `/api/milestones/${id}`),
  kb: () => get<KbList>("/api/kb"),
  kbSearch: (q: string, kind?: string) => get<KbHit[]>("/api/kb/search" + qs({ q, kind })),
  kbComments: () => get<ArticleComment[]>("/api/kb/comments"),
  kbOptions: () => get<KbOptions>("/api/kb/options"),
  article: (id: number) => get<Article>(`/api/kb/articles/${id}`),
  createArticle: (b: Record<string, unknown>) => req<Article>("POST", "/api/kb/articles", b),
  saveArticle: (id: number, b: Record<string, unknown>) => req<Article>("PATCH", `/api/kb/articles/${id}`, b),
  deleteArticle: (id: number) => req<{ ok: true }>("DELETE", `/api/kb/articles/${id}`),
  articleVersions: (id: number) => get<ArticleVersion[]>(`/api/kb/articles/${id}/versions`),
  revertArticle: (id: number, version: number) => req<Article>("POST", `/api/kb/articles/${id}/revert`, { version }),
  linkArticle: (id: number, target: string, target_id: number) => req<Article>("POST", `/api/kb/articles/${id}/links`, { target, target_id }),
  unlinkArticle: (id: number, target: string, target_id: number) => req<Article>("POST", `/api/kb/articles/${id}/unlink`, { target, target_id }),
  commentArticle: (id: number, b: { text?: string; task_id?: number; comment_id?: number }) => req<Article>("POST", `/api/kb/articles/${id}/comments`, b),
  deleteArticleComment: (id: number) => req<{ ok: true }>("DELETE", `/api/kb/comments/${id}`),
  reorderArticles: (ids: number[]) => req<{ ok: true }>("POST", "/api/kb/reorder", { ids }),
  proposalBody: (pid: number) => get<{ article_id: number; body: string; note: string }>(`/api/kb/proposals/${pid}/body`),
  uploadFile: async (f: Blob, name: string) => {
    const r = await call("/api/kb/files", { method: "POST", body: f, headers: { "X-File-Name": encodeURIComponent(name) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Не загрузилось (${r.status})`);
    return j as { path: string; name: string; size: number; kind: string };
  },
  settings: () => get<Settings>("/api/settings"),
  patchSettings: (b: Settings) => req<Settings>("PATCH", "/api/settings", b),
};
