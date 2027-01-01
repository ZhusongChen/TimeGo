import { idRegex, newId, versionId, visibleVersion, writableVersion, writeVersion } from './replica.mjs';
import calendarData from '../calendar-data.json' with { type: 'json' };
import { createLunarCalendar } from '../lunar-calendar.mjs';

const statuses = ['todo', 'doing', 'done'];
const repeats = ['none', 'daily', 'workdays', 'weekly', 'monthly', 'yearly', 'lunar-yearly'];
const lunarCalendar = createLunarCalendar(calendarData);
const colors = ['violet', 'blue', 'green', 'orange', 'pink', 'slate'];
const dayMs = 86_400_000;

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('记录格式无效。');
  return value;
}

function text(value, limit, required = false) {
  if (typeof value !== 'string' || [...value].length > limit || (required && !value.trim())) throw new Error('请检查标题、名称或内容长度。');
  return value.trim();
}

function date(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('日期格式无效。');
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) throw new Error('日期无效。');
  return value;
}

function clock(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('时间格式无效。');
  return value;
}

function timestamp(value, optional = false) {
  if (optional && value == null) return null;
  if (typeof value !== 'string' || !value.includes('T') || !Number.isFinite(Date.parse(value))) throw new Error('记录时间无效。');
  return new Date(value).toISOString();
}

function identifier(value) {
  if (typeof value !== 'string' || !idRegex.test(value)) throw new Error('记录标识无效。');
  return value;
}

export function normalizeRecord(key, value) {
  if (value === null) return null;
  object(value);
  const [section, id, occurrenceDay] = key.split('/');
  identifier(id);
  if (section === 'projects') {
    if (!colors.includes(value.color)) throw new Error('项目颜色无效。');
    return { id, name: text(value.name, 48, true), color: value.color };
  }
  if (section === 'occurrences') {
    if (!statuses.includes(value.status)) throw new Error('重复任务状态无效。');
    const day = date(occurrenceDay);
    if (!day) throw new Error('重复任务日期无效。');
    return { task_id: id, day, status: value.status, completed_at: timestamp(value.completed_at, true) };
  }
  if (section !== 'tasks') throw new Error('记录类型无法识别。');
  const kind = value.kind ?? 'task';
  let status = value.status ?? 'todo';
  let priority = value.priority ?? 'normal';
  let repeat = value.repeat ?? 'none';
  if (!['task', 'note'].includes(kind) || !statuses.includes(status) || !['normal', 'high'].includes(priority) || !repeats.includes(repeat)) throw new Error('任务选项无效。');
  const note = kind === 'note';
  const start = note ? null : date(value.start_date);
  const end = note ? null : date(value.end_date);
  const startTime = note ? null : clock(value.start_time);
  const endTime = note ? null : clock(value.end_time);
  const reminder = note ? null : value.reminder ?? null;
  if (reminder !== null && ![0, 5, 15, 30, 60, 1440].includes(reminder)) throw new Error('提醒选项无效。');
  if (note) {
    status = 'todo';
    priority = 'normal';
    repeat = 'none';
  }
  if (!start && (end || startTime || endTime || repeat !== 'none' || reminder !== null)) throw new Error('请先设置开始日期。');
  if (end && end < start) throw new Error('结束日期不能早于开始日期。');
  if (endTime && (!end || !startTime)) throw new Error('请先设置开始时间和结束日期。');
  if (end === start && endTime && endTime < startTime) throw new Error('结束时间不能早于开始时间。');
  if (repeat !== 'none') {
    status = 'todo';
    if (end && (Date.parse(end) - Date.parse(start)) / dayMs > 366) throw new Error('单次重复事项最多可持续 366 天。');
    if (repeat === 'workdays' && [0, 6].includes(new Date(start).getUTCDay())) throw new Error('工作日重复需要从周一至周五开始。');
    if (repeat === 'lunar-yearly' && !lunarCalendar.dateAt(start)) throw new Error('开始日期超出农历数据范围。');
  }
  const checklist = note ? [] : value.checklist ?? [];
  if (!Array.isArray(checklist) || checklist.length > 40) throw new Error('检查项数量无效。');
  return {
    id, kind, status, priority, repeat, title: text(value.title, 160, true), body: text(value.body ?? '', 30000),
    tags: [...new Set(text(value.tags ?? '', 240).split(/\s+/))].join(' '),
    project_id: value.project_id ? identifier(value.project_id) : null,
    start_date: start, end_date: end, start_time: startTime, end_time: endTime, reminder,
    checklist: checklist.map(item => {
      if (typeof object(item).done !== 'boolean') throw new Error('检查项格式无效。');
      return { title: text(item.title, 160, true), done: item.done };
    }),
    created_at: timestamp(value.created_at), completed_at: status === 'done' ? timestamp(value.completed_at, true) : null,
  };
}

export function snapshot(state) {
  const result = { projects: [], tasks: [], occurrences: [] };
  for (const key of Object.keys(state.records)) {
    const version = visibleVersion(state, key);
    if (!version?.value) continue;
    const section = key.split('/')[0];
    result[section].push(section === 'tasks' ? { ...version.value, revision: versionId(version) } : version.value);
  }
  const projects = new Set(result.projects.map(project => project.id));
  const tasks = new Set(result.tasks.map(task => task.id));
  for (const task of result.tasks) if (!projects.has(task.project_id)) task.project_id = null;
  result.occurrences = result.occurrences.filter(item => tasks.has(item.task_id));
  result.tasks.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  return result;
}

export function widgetCalendar(data) {
  const tasks = data.tasks.filter(task => task.kind === 'task' && task.start_date && task.status !== 'done')
    .map(task => ({
      taskId: task.id, title: task.title, body: task.body, time: task.start_time || '',
      start: task.start_date, end: task.end_date || task.start_date, repeat: task.repeat,
    }));
  const completed = data.occurrences.filter(item => item.status === 'done').map(item => `${item.task_id}:${item.day}`);
  return { tasks, completed };
}

function occurrenceMatches(task, day) {
  if (!task?.start_date || day < task.start_date) return false;
  const current = new Date(day);
  const first = new Date(task.start_date);
  switch (task.repeat) {
    case 'daily': return true;
    case 'workdays': return ![0, 6].includes(current.getUTCDay());
    case 'weekly': return current.getUTCDay() === first.getUTCDay();
    case 'monthly': return current.getUTCDate() === first.getUTCDate();
    case 'yearly': return day.slice(5) === task.start_date.slice(5);
    case 'lunar-yearly': return lunarCalendar.matches(task.start_date, day);
    default: return false;
  }
}

export function changeRecord(state, path, method, data = {}) {
  const [section, id] = path.split('/');
  if (method === 'DELETE' && id && ['projects', 'tasks'].includes(section)) {
    const key = `${section}/${identifier(id)}`;
    if (writableVersion(state, key)?.value) writeVersion(state, key, null);
    return { ok: true };
  }
  if (method !== 'POST') throw new Error('操作无效。');
  if (section === 'occurrences') {
    const taskId = identifier(data.task_id);
    const day = date(data.day);
    if (!day || !occurrenceMatches(writableVersion(state, `tasks/${taskId}`)?.value, day)) throw new Error('此重复事项已不存在。');
    const key = `occurrences/${taskId}/${day}`;
    const old = writableVersion(state, key)?.value;
    const completed = data.status === 'done' ? old?.completed_at || new Date().toISOString() : null;
    writeVersion(state, key, normalizeRecord(key, { ...data, completed_at: completed }));
    return { ok: true };
  }
  if (section === 'demo') return demo(state, date(data.day));
  if (!['tasks', 'projects'].includes(section)) throw new Error('操作无效。');
  const recordId = data.id ? identifier(data.id) : newId();
  const key = `${section}/${recordId}`;
  const old = writableVersion(state, key);
  if (data.id && !old?.value) throw new Error('这条记录已被删除。');
  if (section === 'tasks') {
    if (old && data.revision !== versionId(old)) throw new Error('这条记录已更新，请重新打开后编辑。');
    if (data.project_id && !visibleVersion(state, `projects/${identifier(data.project_id)}`)?.value) throw new Error('该项目已被删除。');
    data = { ...data, created_at: old?.value.created_at || new Date().toISOString(), completed_at: data.status === 'done' ? old?.value.completed_at || new Date().toISOString() : null };
  }
  writeVersion(state, key, normalizeRecord(key, data));
  return { ok: true, id: recordId };
}

export function applyWidgetActions(state, actions) {
  const acknowledged = [];
  let changed = false;
  const completedActions = new Set(state.widgetActions || []);
  for (const action of actions) {
    const { token, taskId, day, at } = action;
    if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token) || !idRegex.test(taskId) || typeof day !== 'string' || (day && !/^\d{4}-\d{2}-\d{2}$/.test(day))) continue;
    if (completedActions.has(token)) {
      acknowledged.push(token);
      continue;
    }
    const taskKey = `tasks/${taskId}`;
    if (action.type === 'add') {
      acknowledged.push(token);
      completedActions.add(token);
      if (state.records[taskKey]) continue;
      let task;
      try {
        const start_date = date(day);
        if (!start_date) continue;
        task = normalizeRecord(taskKey, {
          title: action.title, body: action.body, start_date, start_time: action.time, repeat: action.repeat,
          reminder: action.time ? 0 : null, created_at: new Date(at).toISOString(),
        });
      } catch {
        continue;
      }
      writeVersion(state, taskKey, task);
      changed = true;
      continue;
    }
    const key = day ? `occurrences/${taskId}/${day}` : taskKey;
    if ((state.records[taskKey] || []).length > 1 || (state.records[key] || []).length > 1) continue;
    const task = visibleVersion(state, taskKey)?.value;
    const previous = visibleVersion(state, key)?.value;
    acknowledged.push(token);
    completedActions.add(token);
    if (!task || task.kind !== 'task' || previous?.status === 'done') continue;
    if (day ? (!Number.isFinite(Date.parse(day)) || !occurrenceMatches(task, day)) : task.repeat !== 'none') continue;
    const clicked = new Date(at);
    const completed_at = Number.isFinite(clicked.getTime()) ? clicked.toISOString() : new Date().toISOString();
    const record = day ? { task_id: taskId, day } : task;
    writeVersion(state, key, normalizeRecord(key, { ...record, status: 'done', completed_at }));
    changed = true;
  }
  state.widgetActions = [...completedActions];
  return { acknowledged, changed };
}

function demo(state, day) {
  if (!day || snapshot(state).tasks.length) throw new Error('工作区已有记录或日期无效。');
  const project = changeRecord(state, 'projects', 'POST', { name: '产品上线', color: 'violet' }).id;
  const later = new Date(Date.parse(day) + 3 * dayMs).toISOString().slice(0, 10);
  changeRecord(state, 'tasks', 'POST', { title: '整理发布检查清单', project_id: project, start_date: day, end_date: later });
  changeRecord(state, 'tasks', 'POST', { title: '项目同步', project_id: project, start_date: day, start_time: '10:00' });
  changeRecord(state, 'tasks', 'POST', { title: '项目启动记录', project_id: project, kind: 'note', body: '记录发布范围和验收标准。' });
  return { ok: true };
}

export function importSnapshot(state, incoming) {
  object(incoming);
  let imported = 0;
  for (const section of ['projects', 'tasks', 'occurrences']) {
    if (!Array.isArray(incoming[section])) throw new Error('文件不是有效的 TimeGO 数据。');
    for (const record of incoming[section]) {
      object(record);
      const key = section === 'occurrences' ? `${section}/${identifier(record.task_id)}/${date(record.day)}` : `${section}/${identifier(record.id)}`;
      if (state.records[key]) continue;
      writeVersion(state, key, normalizeRecord(key, record));
      imported++;
    }
  }
  return imported;
}
