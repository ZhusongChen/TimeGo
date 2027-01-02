import { parseTaskSchedule } from './calendar/task-entry.mjs';
import { createLunarCalendar } from './calendar/lunar-calendar.mjs';
import { matchesRecurrence, monthDistance, recurrenceInterval, recurrenceLabel, reminderLabel, repeatLabels as repeats } from './calendar/recurrence.mjs';

const lunarCalendar = createLunarCalendar(await (await fetch('./calendar/calendar-data.json')).json());

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const installed = window.TimeGOInstalled;
const widget = installed?.widget;
const weekDays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const colors = {violet: "紫色", blue: "蓝色", green: "绿色", orange: "橙色", pink: "粉色", slate: "灰色"};
const statuses = {todo: "待处理", doing: "进行中", done: "已完成"};
const taskFilters = {open: "未完成", all: "全部", ...statuses};
const reminders = {"": "不提醒", 0: "开始时", 5: "提前 5 分钟", 15: "提前 15 分钟", 30: "提前 30 分钟", 60: "提前 1 小时", 1440: "提前 1 天"};
const pages = {calendar: "日历", timeline: "项目排期", today: "今日待办", tasks: "待办事项", notes: "笔记", stats: "数据统计"};
const symbols = {calendar: "▦", timeline: "≡", today: "◉", tasks: "☷", notes: "▤", stats: "▥", search: "⌕", bell: "♧", plus: "+", left: "‹", right: "›", close: "×", menu: "☰", edit: "⋯", check: "✓", arrow: "↗", list: "☰"};

const state = {
  page: "tasks", mode: "month", date: dayKey(new Date()), cursor: dayKey(new Date()),
  project: "", taskFilter: "open", period: 7, sidebar: false, connected: false,
  data: {projects: [], tasks: [], occurrences: []}, previous: "", occurrences: new Map(),
  key: sessionStorage.getItem("planner-key") || "",
};
let quickComposing = false;
let deferredRender = false;
let quickSaving = false;

function dayKey(value) {
  return [String(value.getFullYear()).padStart(4, "0"), String(value.getMonth() + 1).padStart(2, "0"), String(value.getDate()).padStart(2, "0")].join("-");
}

function fromDay(value) {
  return new Date(`${value}T12:00:00`);
}

function addDays(value, count) {
  const day = fromDay(value);
  day.setDate(day.getDate() + count);
  return dayKey(day);
}

function dayDistance(start, end) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
}

function weekStart(value) {
  return addDays(value, -((fromDay(value).getDay() + 6) % 7));
}

function monthKey(value, delta = 0) {
  const day = fromDay(value);
  day.setDate(1);
  day.setMonth(day.getMonth() + delta);
  return dayKey(day);
}

function today() {
  return dayKey(new Date());
}

function shortDay(value) {
  const day = fromDay(value);
  return `${day.getMonth() + 1}月${day.getDate()}日`;
}

function fullDay(value) {
  const day = fromDay(value);
  return `${shortDay(value)} ${weekDays[(day.getDay() + 6) % 7]}`;
}

function escape(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, character => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[character]);
}

function icon(name) {
  return `<span class="icon icon-${name}" aria-hidden="true">${symbols[name] || ""}</span>`;
}

function iconButton(action, name, label, extra = "") {
  return `<button type="button" class="icon-button ${extra}" data-action="${action}" aria-label="${label}" title="${label}">${icon(name)}</button>`;
}

function projectFor(task) {
  return state.data.projects.find(project => project.id === task.project_id);
}

function projectColor(task) {
  return projectFor(task)?.color || "slate";
}

function projectOptions(value, emptyLabel) {
  return `<option value="">${emptyLabel}</option>${state.data.projects.map(project =>
    `<option value="${project.id}" ${project.id === value ? "selected" : ""}>${escape(project.name)}</option>`).join("")}`;
}

function options(values, selected) {
  return Object.entries(values).map(([value, label]) => `<option value="${value}" ${String(selected ?? "") === value ? "selected" : ""}>${label}</option>`).join("");
}

function selectOption(select, value, label) {
  if (!Array.from(select.options).some(option => option.value === value)) select.add(new Option(label, value));
  select.value = value;
}

function reminderValue(reminder) {
  return reminder == null ? "" : JSON.stringify(reminder);
}

function instance(task, day = null) {
  if (!day) return {...task, seriesDay: null};
  const override = state.occurrences.get(`${task.id}:${day}`);
  return {
    ...task, seriesDay: day, start_date: day,
    end_date: task.end_date ? addDays(day, dayDistance(task.start_date, task.end_date)) : null,
    status: override?.status || "todo",
  };
}

function schedule(from, through, project = state.project) {
  const tasks = [];
  for (const task of state.data.tasks) {
    if (!task.start_date || task.kind !== "task" || (project && task.project_id !== project)) continue;
    if (task.repeat === "none") {
      if (task.start_date <= through && (task.end_date || task.start_date) >= from) tasks.push(instance(task));
      continue;
    }
    const duration = task.end_date ? dayDistance(task.start_date, task.end_date) : 0;
    const earliest = addDays(from, -duration);
    for (let day = task.start_date > earliest ? task.start_date : earliest; day <= through; day = addDays(day, 1)) {
      if (matchesRecurrence(task, day, lunarCalendar)) tasks.push(instance(task, day));
    }
  }
  return tasks.sort((a, b) => `${a.start_date} ${a.start_time || ""}`.localeCompare(`${b.start_date} ${b.start_time || ""}`));
}

function onDay(tasks, day) {
  return tasks.filter(task => task.start_date <= day && (task.end_date || task.start_date) >= day)
    .sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));
}

function openTaskAttributes(task) {
  return `data-action="edit-task" data-id="${task.id}" data-day="${task.seriesDay || ""}"`;
}

function taskChip(task, agendaDay) {
  const attributes = agendaDay
    ? `data-action="show-day-tasks" data-day="${agendaDay}" data-id="${task.id}"`
    : openTaskAttributes(task);
  return `<button type="button" class="chip tone-${projectColor(task)} ${task.status === "done" ? "done" : ""}" ${attributes} ${task.repeat === "none" && task.status !== "done" ? "data-draggable" : ""} title="${escape(task.title)}">
    <span class="chip-dot"></span>${task.start_time ? `<span class="chip-time">${task.start_time}</span>` : ""}<span class="truncate">${escape(task.title)}</span></button>`;
}

function taskRow(task, showDate = true) {
  const project = projectFor(task);
  const done = task.status === "done";
  const compactDate = task.start_date ? `${shortDay(task.start_date)}${task.start_time ? ` ${task.start_time}` : ""}` : "";
  const checked = task.checklist.filter(item => item.done).length;
  return `<div class="task-row ${done ? "done" : ""}">
    <button class="task-check ${done ? "checked" : task.status === "doing" ? "in-progress" : ""}" type="button" data-action="toggle-task" data-id="${task.id}" data-day="${task.seriesDay || ""}" aria-label="${done ? "重新打开" : "完成"} ${escape(task.title)}"><span aria-hidden="true">${done ? "✓" : ""}</span></button>
    <button type="button" class="task-copy" ${openTaskAttributes(task)}><span class="task-name">${escape(task.title)}</span><span class="task-meta">
      ${project ? `<span class="project-dot tone-${project.color}"></span>${escape(project.name)}` : ""}
      ${showDate && compactDate ? `<span>${compactDate}</span>` : ""}${!showDate && task.start_time ? `<span>${task.start_time}</span>` : ""}
      ${task.priority === "high" ? `<span class="priority">高优先级</span>` : ""}${task.repeat !== "none" ? "<span>重复</span>" : ""}
      ${task.checklist.length ? `<span>${checked}/${task.checklist.length} 检查项</span>` : ""}
    </span></button></div>`;
}

function sidebar() {
  const todayCount = onDay(schedule(today(), today(), ""), today()).filter(task => task.status !== "done").length;
  const nav = key => `<button type="button" class="nav-item ${state.page === key && !state.project ? "active" : ""}" data-action="navigate" data-page="${key}" ${state.page === key && !state.project ? 'aria-current="page"' : ""}>${icon(key)}<span>${pages[key]}</span>${key === "today" && todayCount ? `<span class="nav-count">${todayCount}</span>` : ""}</button>`;
  return `<div class="brand"><div class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></div><div><strong>TimeGO</strong><span>个人工作区</span></div></div>
    <button type="button" class="quick-trigger" data-action="quick-focus">${icon("plus")}<span>快速录入</span><kbd>N</kbd></button>
    <nav aria-label="视图"><div class="nav-group"><div class="nav-label">待办</div>${nav("tasks")}${nav("today")}${nav("notes")}</div>
    <div class="nav-group"><div class="nav-label">计划</div>${nav("calendar")}${nav("timeline")}${nav("stats")}</div></nav>
    ${widget ? `<div class="nav-group"><button type="button" class="nav-item" data-action="pin-widget">${icon("calendar")}<span>添加桌面小组件</span></button></div>` : ""}
    <div class="nav-group project-nav"><div class="nav-label with-action"><span>项目</span>${iconButton("new-project", "plus", "新建项目")}</div>
    ${state.data.projects.map(project => `<div class="project-nav-row ${state.project === project.id ? "active" : ""}"><button type="button" class="nav-item" data-action="open-project" data-id="${project.id}" ${state.project === project.id ? 'aria-current="page"' : ""}><span class="project-dot tone-${project.color}"></span><span class="truncate">${escape(project.name)}</span></button><button type="button" class="icon-button project-edit" data-action="edit-project" data-id="${project.id}" aria-label="编辑项目 ${escape(project.name)}">${icon("edit")}</button></div>`).join("") || '<button class="text-button first-project" type="button" data-action="new-project">创建第一个项目</button>'}</div>
    <footer class="sidebar-footer"><span class="connection-dot ${state.connected ? "online" : ""}"></span>${installed ? "数据保存在本机" : state.connected ? "工作区已连接" : "正在连接工作区"}</footer>`;
}

function header() {
  return `<div class="breadcrumb"><span class="mobile-brand">TimeGO</span><span class="breadcrumb-home">工作区</span><span class="breadcrumb-divider">/</span><strong>${pages[state.page]}</strong></div>
    <div class="top-actions"><button type="button" class="search-trigger" data-action="search">${icon("search")}<span>搜索</span><kbd>Ctrl K</kbd></button>
    <button type="button" class="icon-button reminder-button" data-action="notifications" title="开启桌面提醒" aria-label="开启桌面提醒"><span class="bell-icon" aria-hidden="true"></span></button>
    <button type="button" class="button compact cloud-trigger" data-action="open-cloud" aria-label="${installed ? "同步与数据" : "导出数据"}">${installed ? "同步" : "导出"}</button>
    <button class="button primary new-button" type="button" data-action="new-task">${icon("plus")}<span>新建${state.page === "notes" ? "笔记" : "任务"}</span></button></div>`;
}

function mobileNav() {
  const tabs = {tasks: "待办", today: "今天", calendar: "日历"};
  return Object.entries(tabs).map(([page, label]) => `<button type="button" class="mobile-tab" data-action="navigate" data-page="${page}" ${state.page === page ? 'aria-current="page"' : ""}>${icon(page)}<span>${label}</span></button>`).join("")
    + `<button type="button" class="mobile-tab" data-action="open-sidebar" aria-controls="sidebar" aria-expanded="${state.sidebar}">${icon("menu")}<span>更多</span></button>`;
}

function heading(title, detail = "", trailing = "") {
  return `<div class="page-heading"><div><h1>${escape(title)}</h1>${detail ? `<p>${escape(detail)}</p>` : ""}</div>${trailing}</div>`;
}

function recognitionInput(input) {
  return `<span class="recognition-input"><span class="recognition-layer" aria-hidden="true"><span></span></span>${input}</span>`;
}

function quickEntry() {
  const placeholder = state.page === "tasks" ? "记一件待办…" : "输入任务，例如：明天下午 3 点 项目评审";
  const input = recognitionInput(`<input id="quick-text" name="text" maxlength="220" placeholder="${placeholder}" autocomplete="off" enterkeyhint="done" aria-describedby="quick-hint" required>`);
  return `<form class="quick-entry" id="quick-entry"><label class="quick-icon" for="quick-text">${icon("plus")}<span class="sr-only">快速录入任务</span></label><div class="quick-field">${input}<small id="quick-hint" hidden></small></div><button type="button" class="text-button" data-action="entry-rules">规则</button><button type="submit" class="button compact" ${quickSaving ? "disabled" : ""}>添加</button></form>`;
}

function dateControls(title) {
  return `<div class="date-controls"><h2>${escape(title)}</h2><div class="date-buttons">${iconButton("previous", "left", "上一个日期范围")}<button type="button" class="button compact today-button" data-action="go-today">今天</button>${iconButton("next", "right", "下一个日期范围")}</div></div>`;
}

function calendarRange() {
  if (state.mode === "week") return {start: weekStart(state.cursor), number: 7};
  const first = monthKey(state.cursor);
  const start = weekStart(first);
  const number = Math.ceil(dayDistance(start, monthKey(first, 1)) / 7) * 7;
  return {start, number};
}

function calendarCell(day, tasks) {
  const selected = day === state.date;
  const current = day === today();
  const outside = state.mode === "month" && day.slice(0, 7) !== state.cursor.slice(0, 7);
  const limit = state.mode === "month" ? 3 : 12;
  const agendaDay = state.mode === "month" && tasks.length > 1 ? day : "";
  const { festival, term, rest, lunarLabel } = lunarCalendar.dayInfo(day);
  const observance = [festival, term].filter(Boolean).join(" · ") || lunarLabel;
  return `<div class="calendar-day ${outside ? "outside" : ""} ${current ? "current-day" : ""} ${selected ? "selected" : ""}" data-drop-date="${day}">
    <div class="day-head"><button class="day-number" type="button" data-action="select-date" data-day="${day}" aria-label="${fullDay(day)}" aria-pressed="${selected}">${fromDay(day).getDate()}</button><button class="icon-button day-add" type="button" data-action="new-task" data-day="${day}" aria-label="在${shortDay(day)}添加任务">${icon("plus")}</button></div>
    ${observance || rest ? `<div class="calendar-observance" title="${escape(observance)}">${rest ? '<span class="calendar-rest">休</span>' : ""}${escape(observance)}</div>` : ""}
    <div class="day-tasks">${tasks.slice(0, limit).map(task => taskChip(task, agendaDay)).join("")}${tasks.length > limit ? `<button type="button" class="more-tasks" data-action="${agendaDay ? "show-day-tasks" : "select-date"}" data-day="${day}" aria-label="还有 ${tasks.length - limit} 项">+${tasks.length - limit}</button>` : ""}</div></div>`;
}

function dayPanel() {
  const day = state.date;
  const tasks = onDay(schedule(day, day), day);
  return `<aside class="day-panel card" aria-label="当日日程"><div class="panel-head"><div><span class="panel-label">当日日程</span><h2>${fullDay(day)}</h2></div><span class="date-tile" aria-hidden="true">${fromDay(day).getDate()}</span></div>
    <div class="agenda-meta"><span>${tasks.length} 项安排</span><button class="text-button" type="button" data-action="new-task" data-day="${day}">${icon("plus")}添加</button></div>
    <div class="agenda-tasks">${tasks.map(task => taskRow(task, false)).join("") || '<p class="empty-agenda">这一天还没有安排。</p>'}</div>
    ${state.connected && !state.data.tasks.length ? '<div class="demo-prompt"><p>可以加载一组示例，查看日历和项目排期如何配合。</p><button class="button compact" type="button" data-action="load-demo">加载示例</button></div>' : ""}</aside>`;
}

function calendarPage() {
  const {start, number} = calendarRange();
  const end = addDays(start, number - 1);
  const tasks = schedule(start, end);
  const cursor = fromDay(state.cursor);
  const monthLabel = `${cursor.getFullYear()}年 ${cursor.getMonth() + 1}月`;
  const dateLabel = state.mode === "month" ? monthLabel : `${shortDay(start)} – ${shortDay(end)}`;
  const calendar = Array.from({length: number}, (_, index) => {
    const day = addDays(start, index);
    return calendarCell(day, onDay(tasks, day));
  }).join("");
  return `${heading("日历", "按日期查看任务和项目安排。")}<div class="calendar-layout"><div class="calendar-main">${quickEntry()}
    <section class="calendar card ${state.mode === "week" ? "week-view" : "month-view"}" aria-label="${dateLabel}日历"><div class="calendar-toolbar">${dateControls(dateLabel)}
    <div class="calendar-tools"><select class="project-filter" id="view-project" aria-label="按项目筛选">${projectOptions(state.project, "全部项目")}</select><div class="segmented" aria-label="日历视图"><button type="button" data-action="calendar-mode" data-mode="month" aria-pressed="${state.mode === "month"}">月</button><button type="button" data-action="calendar-mode" data-mode="week" aria-pressed="${state.mode === "week"}">周</button></div></div></div>
    <div class="weekdays">${weekDays.map(day => `<div>${day}</div>`).join("")}</div><div class="calendar-grid">${calendar}</div></section></div>${dayPanel()}</div>`;
}

function timelinePage() {
  const project = state.data.projects.find(item => item.id === state.project);
  const start = weekStart(state.cursor);
  const length = 14;
  const end = addDays(start, length - 1);
  const days = Array.from({length}, (_, index) => addDays(start, index));
  const tasks = schedule(start, end);
  const backlog = state.data.tasks.filter(task => task.kind === "task" && !task.start_date && task.status !== "done" && (!state.project || task.project_id === state.project));
  const rows = tasks.map(task => {
    const offset = Math.max(0, dayDistance(start, task.start_date));
    const finalDay = Math.min(length - 1, dayDistance(start, task.end_date || task.start_date));
    const range = task.end_date && task.end_date !== task.start_date ? `${shortDay(task.start_date)} – ${shortDay(task.end_date)}` : shortDay(task.start_date);
    return `<div class="timeline-row"><button type="button" class="timeline-name" ${openTaskAttributes(task)}><span class="project-dot tone-${projectColor(task)}"></span><span class="truncate">${escape(task.title)}</span></button>
      <div class="timeline-lane">${days.map((day, index) => `<div class="timeline-slot ${day === today() ? "timeline-current" : ""}" style="grid-column:${index + 1}" data-drop-date="${day}"></div>`).join("")}
      <button type="button" class="timeline-bar tone-${projectColor(task)} ${task.status === "done" ? "done" : ""}" ${openTaskAttributes(task)} ${task.repeat === "none" && task.status !== "done" ? "data-draggable" : ""} style="grid-column:${offset + 1}/${finalDay + 2}" title="${escape(task.title)} · ${range}"><span class="truncate">${escape(task.title)}</span></button></div></div>`;
  }).join("");
  return `${heading(project ? project.name : "项目排期", "查看两周内的任务时间线，拖动任务调整开始日期。", project ? `<button type="button" class="button" data-action="edit-project" data-id="${project.id}">编辑项目</button>` : "")}
    <section class="card timeline" aria-label="两周项目时间线"><div class="calendar-toolbar">${dateControls(`${shortDay(start)} – ${shortDay(end)}`)}<div class="calendar-tools"><select id="view-project" class="project-filter" aria-label="按项目筛选">${projectOptions(state.project, "全部项目")}</select></div></div>
    <div class="timeline-scroll"><div class="timeline-grid"><div class="timeline-row timeline-header"><span class="timeline-name">任务</span><div class="timeline-lane">${days.map((day, index) => `<div class="timeline-date ${day === today() ? "timeline-current" : ""}" style="grid-column:${index + 1}"><span>${weekDays[index % 7].slice(1)}</span><strong>${fromDay(day).getDate()}</strong></div>`).join("")}</div></div>${rows || '<p class="empty-state">这两周还没有已排期的任务。</p>'}</div></div></section>
    ${backlog.length ? `<section class="card list-card backlog"><h2>待排期</h2>${backlog.map(task => taskRow(instance(task))).join("")}</section>` : ""}`;
}

function nextInstance(task) {
  if (task.repeat === "none") return instance(task);
  const base = task.start_date > today() ? task.start_date : today();
  if (task.repeat === "lunar-yearly") {
    const anchor = lunarCalendar.dateAt(task.start_date);
    if (anchor) {
      let date = lunarCalendar.nextDate(anchor.month, anchor.day, base);
      while (date && state.occurrences.get(`${task.id}:${date}`)?.status === "done") {
        date = lunarCalendar.nextDate(anchor.month, anchor.day, addDays(date, 1));
      }
      if (date) return instance(task, date);
    }
    return instance(task, task.start_date);
  }
  const interval = recurrenceInterval(task.repeat);
  if (interval) {
    const [unit, count] = interval;
    const anchor = task.start_date;
    if (unit === "monthly") {
      const first = Number(anchor.slice(0, 4)) * 12 + Number(anchor.slice(5, 7)) - 1;
      for (let offset = Math.ceil(monthDistance(anchor, base) / count) * count; first + offset < 120000; offset += count) {
        const index = first + offset;
        const day = String(Math.floor(index / 12)).padStart(4, "0") + "-" + String(index % 12 + 1).padStart(2, "0") + anchor.slice(7);
        const stamp = new Date(day);
        if (day >= base && Number.isFinite(+stamp) && stamp.toISOString().startsWith(day + "T")
          && state.occurrences.get(`${task.id}:${day}`)?.status !== "done") return instance(task, day);
      }
    } else {
      const days = unit === "weekly" ? count * 7 : count;
      const first = Math.ceil(dayDistance(anchor, base) / days) * days;
      for (let day = addDays(anchor, first); day <= "9999-12-31"; day = addDays(day, days)) {
        if (state.occurrences.get(`${task.id}:${day}`)?.status !== "done") return instance(task, day);
      }
    }
    return instance(task, anchor);
  }
  const last = addDays(base, 366 * 8);
  for (let day = base; day <= last; day = addDays(day, 1)) {
    if (matchesRecurrence(task, day, lunarCalendar) && state.occurrences.get(`${task.id}:${day}`)?.status !== "done") return instance(task, day);
  }
  return instance(task, task.start_date);
}

function listPage() {
  const isToday = state.page === "today";
  const isNotes = state.page === "notes";
  let tasks;
  if (isToday) {
    const current = today();
    const overdue = state.data.tasks.filter(task => task.kind === "task" && task.repeat === "none" && task.start_date && (task.end_date || task.start_date) < current && task.status !== "done" && (!state.project || task.project_id === state.project));
    tasks = [...overdue.map(task => instance(task)), ...onDay(schedule(current, current), current)];
  } else {
    tasks = state.data.tasks.filter(task => task.kind === (isNotes ? "note" : "task") && (!state.project || task.project_id === state.project)).map(nextInstance);
  }
  let filtered = tasks;
  if (!isNotes && state.taskFilter === "open") filtered = tasks.filter(task => task.status !== "done");
  else if (!isNotes && state.taskFilter !== "all") filtered = tasks.filter(task => task.status === state.taskFilter);
  const selector = `<select id="view-project" class="project-filter" aria-label="按项目筛选">${projectOptions(state.project, "全部项目")}</select>`;
  const title = pages[state.page];
  const detail = isToday ? fullDay(today()) : isNotes ? "" : `${tasks.filter(task => task.status !== "done").length} 项未完成`;
  if (isNotes) {
    return `${heading(title, detail, selector)}<div class="notes-grid">${filtered.map(note => `<button type="button" class="card note-card" ${openTaskAttributes(note)}><span class="note-symbol" aria-hidden="true">${icon("notes")}</span><strong>${escape(note.title)}</strong><span class="note-preview">${escape(note.body || "空白笔记")}</span>${projectFor(note) ? `<span class="note-project"><span class="project-dot tone-${projectColor(note)}"></span>${escape(projectFor(note).name)}</span>` : ""}</button>`).join("") || '<div class="empty-state card">还没有笔记。</div>'}</div>`;
  }
  const empty = tasks.length ? "这个筛选下没有任务。" : isToday ? "今天没有安排。" : "还没有待办。输入一件要做的事，即可添加。";
  const sample = state.page === "tasks" && state.connected && !state.data.tasks.length ? '<button class="text-button list-demo" type="button" data-action="load-demo">加载示例</button>' : "";
  return `${heading(title, detail, selector)}<div class="list-quick">${quickEntry()}</div><section class="card list-card"><div class="list-toolbar" aria-label="按状态筛选">${Object.entries(taskFilters).map(([key, label]) => `<button type="button" class="list-tab" data-action="task-filter" data-filter="${key}" aria-pressed="${state.taskFilter === key}">${label}</button>`).join("")}</div>${filtered.map(task => taskRow(task)).join("") || `<div class="empty-state"><p>${empty}</p>${sample}</div>`}</section>`;
}

function statsPage() {
  const tasks = state.data.tasks.filter(task => task.kind === "task");
  const initial = addDays(today(), 1 - state.period);
  const completed = [...tasks, ...state.data.occurrences].filter(item => item.completed_at)
    .map(item => dayKey(new Date(item.completed_at))).filter(day => day >= initial && day <= today());
  const days = Array.from({length: state.period}, (_, index) => {
    const day = addDays(initial, index);
    return {day, count: completed.filter(item => item === day).length};
  });
  const highest = Math.max(1, ...days.map(day => day.count));
  const pending = tasks.filter(task => task.status !== "done");
  const overdue = pending.filter(task => task.repeat === "none" && task.start_date && (task.end_date || task.start_date) < today());
  return `${heading("数据统计", "查看已完成任务和当前待办的分布。", `<div class="segmented">${[7, 30].map(period => `<button type="button" data-action="stats-period" data-period="${period}" aria-pressed="${state.period === period}">近 ${period} 天</button>`).join("")}</div>`)}
    <div class="metric-grid">${[["近期完成", completed.length], ["当前未完成", pending.length], ["已逾期", overdue.length]].map(([label, count]) => `<div class="card metric"><span>${label}</span><strong>${count}</strong></div>`).join("")}</div>
    <section class="card chart-card"><h2>每日完成</h2><div class="bar-chart" role="list" aria-label="每日完成任务数">${days.map(({day, count}, index) => `<div class="chart-column" role="listitem" aria-label="${shortDay(day)}完成 ${count} 项"><div class="chart-track"><span class="chart-bar" style="--height:${count / highest * 100}%" title="${shortDay(day)} · ${count} 项">${count || ""}</span></div><span class="chart-label">${state.period === 7 || index % 5 === 0 || index === days.length - 1 ? `${fromDay(day).getMonth() + 1}/${fromDay(day).getDate()}` : " "}</span></div>`).join("")}</div></section>
    <section class="card chart-card project-stats"><h2>项目待办</h2>${state.data.projects.map(project => `<div><span><span class="project-dot tone-${project.color}"></span>${escape(project.name)}</span><strong>${pending.filter(task => task.project_id === project.id).length} 项</strong></div>`).join("") || '<p class="empty-agenda">添加项目后，此处将显示每个项目的待办数量。</p>'}</section>`;
}

function render() {
  if (quickComposing) {
    deferredRender = true;
    return;
  }
  deferredRender = false;
  const previousQuick = $("#quick-text");
  const text = previousQuick?.value || "";
  const focus = document.activeElement === previousQuick;
  const selection = previousQuick?.selectionStart;
  const scroll = $(".timeline-scroll")?.scrollLeft || 0;
  $("#sidebar").innerHTML = sidebar();
  $("#topbar").innerHTML = header();
  $("#mobile-nav").innerHTML = mobileNav();
  $("#page").innerHTML = state.page === "calendar" ? calendarPage() : state.page === "timeline" ? timelinePage() : state.page === "stats" ? statsPage() : listPage();
  const quick = $("#quick-text");
  if (quick && previousQuick) {
    quick.value = text;
    drawQuickHint(text);
    if (focus) {
      quick.focus({preventScroll: true});
      quick.setSelectionRange(selection, selection);
    }
  }
  if ($(".timeline-scroll")) $(".timeline-scroll").scrollLeft = scroll;
}

function dialogHeader(title, label = "") {
  return `<div class="dialog-header"><div>${label ? `<span class="panel-label">${label}</span>` : ""}<h2>${title}</h2></div>${iconButton("close-dialog", "close", "关闭")}</div>`;
}

function checklistRow(item = {title: "", done: false}) {
  return `<div class="checklist-row"><input type="checkbox" aria-label="标记检查项完成" ${item.done ? "checked" : ""}><input type="text" class="checklist-title" maxlength="160" value="${escape(item.title)}" placeholder="检查项内容" aria-label="检查项内容" required>${iconButton("remove-check", "close", "移除检查项")}</div>`;
}

function openEditor(id, day) {
  const task = state.data.tasks.find(item => item.id === id);
  if (id && !task) return;
  const entry = task || {
    title: "", kind: state.page === "notes" ? "note" : "task", project_id: state.project,
    body: "", status: "todo", priority: "normal", tags: "", checklist: [], repeat: "none", reminder: null,
    start_date: day || (["calendar", "timeline", "today"].includes(state.page) ? (state.page === "today" ? today() : state.date) : ""),
  };
  const occurrence = task && day && task.repeat !== "none" ? instance(task, day) : null;
  const titleInput = `<input name="title" class="title-input" maxlength="160" required autofocus value="${escape(entry.title)}" placeholder="写下要做的事或笔记标题"${task ? "" : ' aria-describedby="task-schedule-hint"'}>`;
  const dialog = $("#editor");
  dialog.innerHTML = `${dialogHeader(task ? "编辑记录" : "新建记录", task ? (task.kind === "note" ? "笔记" : "任务") : "")}
    <form id="task-form" data-id="${task?.id || ""}" data-revision="${task?.revision || ""}">
      <div class="dialog-body">
        ${task ? `<input type="hidden" name="kind" value="${entry.kind}">` : `<fieldset class="kind-picker"><legend class="sr-only">记录类型</legend><label><input type="radio" name="kind" value="task" ${entry.kind === "task" ? "checked" : ""}>任务</label><label><input type="radio" name="kind" value="note" ${entry.kind === "note" ? "checked" : ""}>笔记</label></fieldset>`}
        ${occurrence ? `<div class="occurrence-notice"><span>${fullDay(day)} · ${statuses[occurrence.status]}<small>下方设置适用于整个重复系列</small></span><button type="button" class="button compact" data-action="toggle-task" data-id="${task.id}" data-day="${day}">${occurrence.status === "done" ? "重新打开本次" : "完成本次"}</button></div>` : ""}
        <label>标题${task ? titleInput : recognitionInput(titleInput)}</label>
        ${task ? "" : '<small id="task-schedule-hint" class="reminder-hint" aria-live="polite" hidden></small>'}
        <div class="form-grid"><label>项目<select name="project_id">${projectOptions(entry.project_id, "收集箱 · 未分配")}</select></label><label>标签<input name="tags" maxlength="240" placeholder="用空格分隔" value="${escape(entry.tags)}"></label></div>
        <div class="task-fields" ${entry.kind === "note" ? "hidden" : ""}>
          <div class="form-grid"><label>状态<select name="status" ${entry.repeat !== "none" ? "disabled" : ""}>${options(statuses, entry.status)}</select></label><label>优先级<select name="priority">${options({normal: "普通", high: "高优先级"}, entry.priority)}</select></label></div>
          <div class="form-grid date-fields"><label>开始日期<input type="date" name="start_date" value="${entry.start_date || ""}"></label><label>开始时间<input type="time" name="start_time" value="${entry.start_time || ""}"></label><label>结束日期<input type="date" name="end_date" value="${entry.end_date || ""}"></label><label>结束时间<input type="time" name="end_time" value="${entry.end_time || ""}"></label></div>
          <div class="form-grid"><label>重复<select name="repeat">${options({...repeats, [entry.repeat]: recurrenceLabel(entry.repeat)}, entry.repeat)}</select></label><label>提醒<select name="reminder">${options(Array.isArray(entry.reminder) ? {...reminders, [reminderValue(entry.reminder)]: reminderLabel(entry.reminder)} : reminders, reminderValue(entry.reminder))}</select></label></div>
          <small class="reminder-hint" ${entry.reminder == null ? "hidden" : ""}>全天任务以 09:00 为开始时间。打开工作区时接收提醒。</small>
        </div>
        <label>${entry.kind === "note" ? "正文" : "备注"}<textarea name="body" maxlength="30000" rows="4" placeholder="记录细节、想法或需要跟进的事项">${escape(entry.body)}</textarea></label>
        <div class="checklist" ${entry.kind === "note" ? "hidden" : ""}><div class="checklist-head"><span>检查项</span><button class="text-button" type="button" data-action="add-check">${icon("plus")}添加</button></div><div class="checklist-items">${entry.checklist.map(checklistRow).join("")}</div></div>
        <p class="form-error" role="alert" hidden></p>
      </div>
      <div class="dialog-footer">${task ? `<button type="button" class="text-button danger" data-action="delete-task" data-id="${task.id}">${task.repeat !== "none" ? "删除重复系列" : "删除记录"}</button>` : ""}<div><button type="button" class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit">保存</button></div></div>
    </form>`;
  if (!dialog.open) dialog.showModal();
  $(".title-input", dialog).focus();
}

function openProject(id) {
  const project = state.data.projects.find(item => item.id === id);
  const dialog = $("#project-editor");
  dialog.innerHTML = `${dialogHeader(project ? "编辑项目" : "新建项目")}<form id="project-form" data-id="${project?.id || ""}">
    <div class="dialog-body"><label>项目名称<input name="name" maxlength="48" required value="${escape(project?.name)}" placeholder="例如：产品上线" autofocus></label>
    <fieldset class="color-picker"><legend>项目颜色</legend>${Object.entries(colors).map(([color, label]) => `<label class="color-choice tone-${color}" title="${label}"><input type="radio" name="color" value="${color}" aria-label="${label}" ${(project?.color || "violet") === color ? "checked" : ""}><span class="swatch"></span></label>`).join("")}</fieldset><p class="form-error" role="alert" hidden></p></div>
    <div class="dialog-footer">${project ? `<button class="text-button danger" type="button" data-action="delete-project" data-id="${project.id}">删除项目</button>` : ""}<div><button class="button" type="button" data-action="close-dialog">取消</button><button class="button primary" type="submit">保存项目</button></div></div></form>`;
  dialog.showModal();
}

function askDelete(kind, id) {
  const dialog = $("#confirmation");
  const isProject = kind === "projects";
  const task = state.data.tasks.find(item => item.id === id);
  const title = isProject ? "删除这个项目？" : task?.repeat !== "none" ? "删除整个重复系列？" : "删除这条记录？";
  const detail = isProject ? "项目内的任务和笔记会移到收集箱。" : "删除后无法恢复这条记录。";
  dialog.innerHTML = `${dialogHeader(title)}<form id="delete-form" data-kind="${kind}" data-id="${id}"><div class="dialog-body"><p>${detail}</p><p class="form-error" role="alert" hidden></p></div><div class="dialog-footer"><div><button class="button" type="button" data-action="close-dialog" autofocus>取消</button><button class="button danger-button" type="submit">删除</button></div></div></form>`;
  dialog.showModal();
}

function openSearch() {
  const dialog = $("#search");
  dialog.innerHTML = `${dialogHeader("搜索工作区")}<div class="dialog-body"><label class="sr-only" for="search-input">搜索内容</label><input id="search-input" class="search-input" type="search" placeholder="搜索任务、笔记、标签或项目" autocomplete="off" autofocus><div class="search-results" id="search-results"></div></div>`;
  searchResults("");
  dialog.showModal();
}

function openEntryRules() {
  const dialog = $("#entry-rules");
  dialog.innerHTML = `${dialogHeader("录入规则")}<div class="dialog-body">
    <p>在任务标题里输入日程。高亮的文字会用于设置日程，其余文字会作为标题保存。</p>
    <section><h3>日期和时间</h3><p>明天下午三点开会<br>3/6 上午交材料<br>三月体检</p></section>
    <section><h3>重复任务</h3><p>每2周整理账单<br>每个工作日7点半跑步<br>每月最后一天备份<br>每年农历六月初六是我的生日</p></section>
    <section><h3>提醒</h3><p>周五下午三点开会，提前15分钟<br>明天交材料，提前提醒我<br>1小时30分钟后取快递</p></section>
  </div>`;
  dialog.showModal();
}

function searchResults(value) {
  const terms = value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = state.data.tasks.filter(task => {
    const content = [task.title, task.body, task.tags, projectFor(task)?.name].join(" ").toLocaleLowerCase();
    return terms.every(term => content.includes(term));
  });
  $("#search-results").innerHTML = matches.slice(0, 60).map(task => {
    const found = nextInstance(task);
    return `<button class="search-result" type="button" ${openTaskAttributes(found)}>${icon(task.kind === "note" ? "notes" : "tasks")}<span class="truncate">${escape(task.title)}</span><small>${escape(projectFor(task)?.name || "收集箱")}</small></button>`;
  }).join("") + (matches.length > 60 ? '<p class="empty-agenda">仅显示前 60 条，请继续缩小搜索范围。</p>' : matches.length ? "" : '<p class="empty-agenda">没有找到匹配的记录。</p>');
}

function parseQuick(raw, readPriority = true) {
  const current = today();
  const parsed = parseTaskSchedule(raw, current, lunarCalendar, readPriority, new Date(), state.page === "calendar" ? state.date : "");
  if (parsed.error) return parsed;
  const {date, time, repeat, title, priority, reminder, recognized} = parsed;
  const start = date || (state.page === "calendar" && (repeat !== "none" || !time) ? state.date
    : time || repeat !== "none" || state.page === "today" ? current : "");
  return {title, start_date: start, start_time: time, priority, reminder, repeat, explicitDate: Boolean(date), recognized};
}

function drawRecognition(input, recognized = []) {
  const line = input?.parentElement.querySelector(".recognition-layer > span");
  if (!line) return;
  let end = 0;
  let html = "";
  for (const [start, finish] of recognized) {
    html += escape(input.value.slice(end, start)) + `<mark>${escape(input.value.slice(start, finish))}</mark>`;
    end = finish;
  }
  line.innerHTML = recognized.length ? html + escape(input.value.slice(end)) : "";
  const align = () => { line.style.transform = `translateX(${-input.scrollLeft}px)`; };
  align();
  requestAnimationFrame(align);
}

function repeatHint(repeat) {
  return repeat === "none" ? "" : ` · ${recurrenceLabel(repeat)}`;
}

function reminderHint(reminder) {
  const label = reminderLabel(reminder);
  return label ? ` · ${label}` : "";
}

function drawQuickHint(value) {
  const hint = $("#quick-hint");
  if (!hint) return;
  const parsed = parseQuick(value);
  drawRecognition($("#quick-text"), parsed.recognized);
  hint.hidden = !value.trim() || (!parsed.error && !parsed.start_date);
  hint.textContent = parsed.error || (parsed.start_date ? `${fullDay(parsed.start_date)}${parsed.start_time ? ` ${parsed.start_time}` : " · 全天"}${repeatHint(parsed.repeat)}${reminderHint(parsed.reminder)}` : "");
}

function updateEditorSchedule(form) {
  if (form.dataset.id) return null;
  const draft = new FormData(form);
  const parsed = draft.get("kind") === "task" ? parseQuick(draft.get("title"), false) : null;
  drawRecognition(form.elements.title, parsed?.recognized);
  const date = form.elements.start_date;
  const time = form.elements.start_time;
  const reminder = form.elements.reminder;
  const repeat = form.elements.repeat;
  const detectedRepeat = parsed?.repeat && parsed.repeat !== "none";
  if (!date.dataset.manual) date.value = parsed?.explicitDate ? parsed.start_date : date.defaultValue || (parsed?.start_time || detectedRepeat ? parsed.start_date : "");
  if (!time.dataset.manual) time.value = parsed?.start_time || "";
  if (!reminder.dataset.manual) {
    const value = date.value && (time.value || Array.isArray(parsed?.reminder)) ? parsed?.reminder ?? null : null;
    selectOption(reminder, reminderValue(value), reminderLabel(value));
  }
  if (!repeat.dataset.manual) selectOption(repeat, parsed?.repeat || "none", recurrenceLabel(parsed?.repeat));
  form.elements.status.disabled = repeat.value !== "none";
  $(".reminder-hint", form).hidden = reminder.value === "";
  const hint = $("#task-schedule-hint", form);
  const detected = parsed?.explicitDate || parsed?.start_time || detectedRepeat;
  hint.textContent = parsed?.error || (detected && date.value ? `${fullDay(date.value)}${time.value ? ` ${time.value}` : " · 全天"}${repeatHint(repeat.value)}${reminderHint(reminder.value ? JSON.parse(reminder.value) : null)}` : "");
  hint.hidden = !hint.textContent;
  return parsed;
}

async function api(path, method = "GET", data) {
  if (installed) return installed.api(path, method, data);
  const headers = {};
  if (state.key) headers.Authorization = `Bearer ${state.key}`;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(`/api/${path}`, {method, headers, body: data === undefined ? undefined : JSON.stringify(data)});
  } catch {
    throw new Error("无法连接工作区，请检查服务是否在运行。");
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "请求失败，请稍后重试。");
    error.status = response.status;
    throw error;
  }
  return result;
}

function cloudTime(value) {
  return new Intl.DateTimeFormat("zh-CN", {dateStyle: "medium", timeStyle: "short"}).format(new Date(value));
}

function conflictTitle(conflict) {
  const [kind, , day] = conflict.key.split("/");
  const value = conflict.versions.find(version => version.value)?.value;
  if (kind === "occurrences") return `${state.data.tasks.find(task => task.id === value?.task_id)?.title || "重复任务"} ${day}`;
  return value?.title || value?.name || "已删除记录";
}

function versionSummary(value) {
  if (!value) return "已删除";
  const title = value.title || value.name;
  const body = value.body ? ` · ${value.body.slice(0, 100)}` : "";
  const date = value.start_date ? ` · ${value.start_date}${value.start_time ? ` ${value.start_time}` : ""}` : "";
  return [title, statuses[value.status]].filter(Boolean).join(" · ") + date + body;
}

let cloudView = 0;
async function refreshCloud() {
  if (!installed) return;
  const dialog = $("#cloud");
  const current = ++cloudView;
  const status = await installed.status();
  if (!dialog.open || current !== cloudView) return;
  const line = $("#cloud-status");
  line.textContent = status.running ? "正在同步…" : status.error || (status.connected ? (status.pending ? "有更改等待上传" : "已连接坚果云") : "尚未连接坚果云");
  $("#cloud-last").textContent = status.lastSync ? `最近同步 ${cloudTime(status.lastSync)}` : "";
  $("#cloud-connect").hidden = status.connected || !installed.cloudAvailable;
  $("#cloud-sync-actions").hidden = !status.connected;
  for (const button of $$("[data-action=cloud-sync], [data-action=cloud-disconnect]", dialog)) button.disabled = status.running;
  const user = $("#cloud-user");
  if (!user.value && status.account) user.value = status.account;
  user.readOnly = Boolean(status.account);
  if (status.connected) $("#cloud-password").value = "";
  $("#cloud-conflicts").innerHTML = status.conflicts.length ? `<h3>需要选择版本的记录</h3>${status.conflicts.map(conflict => `<section class="sync-conflict"><strong>${escape(conflictTitle(conflict))}</strong>${conflict.versions.map(version => {
    const id = `${version.writer}:${version.clock[version.writer]}`;
    return `<div class="sync-version"><span>${escape(versionSummary(version.value))}<small>${cloudTime(version.at)} · 设备 ${version.writer.slice(0, 6)}</small></span><button type="button" class="button compact" data-action="cloud-resolve" data-key="${escape(conflict.key)}" data-version="${escape(id)}" data-expected="${escape(conflict.expected)}">保留此版本</button></div>`;
  }).join("")}</section>`).join("")}` : "";
}

async function openCloud() {
  const dialog = $("#cloud");
  dialog.innerHTML = `${dialogHeader(installed ? "同步与数据" : "导出数据")}<div class="dialog-body">
    ${installed ? `<div class="cloud-overview"><strong id="cloud-status" aria-live="polite">正在读取…</strong><small id="cloud-last"></small></div>
    <form id="cloud-connect" class="cloud-form" hidden><p>连接后，本机的待办和笔记会同步到坚果云的 TimeGO 文件夹。</p><label>坚果云账号<input id="cloud-user" name="user" autocomplete="username" required></label><label>坚果云应用密码<input id="cloud-password" type="password" name="password" autocomplete="off" required></label><p class="form-error" role="alert" hidden></p><button type="submit" class="button primary">连接并同步</button></form>
    <div id="cloud-sync-actions" class="cloud-actions" hidden><button type="button" class="button primary" data-action="cloud-sync">立即同步</button><button type="button" class="button" data-action="cloud-disconnect">断开连接</button></div><div id="cloud-conflicts"></div>` : "<p>导出待办、笔记、项目和重复任务记录，供 TimeGO 应用导入。</p>"}
    <div class="cloud-actions cloud-file-actions"><button type="button" class="button" data-action="export-data">导出 JSON</button>${installed ? '<label class="button import-button">导入 JSON<input id="import-data" type="file" accept=".json,application/json" aria-label="导入 JSON"></label>' : ""}</div></div>`;
  dialog.showModal();
  await refreshCloud();
}

async function exportData() {
  const data = await api("state");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = `TimeGO-${today()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let latestSync = 0;
let publishedWidget = "";

async function publishWidget() {
  if (!widget) return;
  const cacheKey = state.previous;
  if (publishedWidget === cacheKey) return;
  await installed.publishWidget(state.data);
  publishedWidget = cacheKey;
}

async function pinWidget() {
  await publishWidget();
  const { requested } = await widget.pin();
  if (!requested) toast("长按桌面空白处，在「小组件」中找到「TimeGO 月历」。");
}

async function activateWidget() {
  await syncQuietly();
  const { route, taskId, day } = await widget.launch();
  if (!route) return;
  if ($("dialog[open]")) return toast("请先完成当前编辑，再从小组件打开任务。");
  if (route === "calendar") {
    state.date = state.cursor = day;
    state.mode = "month";
    navigate("calendar");
    return;
  }
  navigate("tasks");
  if (route === "add") openEditor(null, day);
  if (route === "task") openEditor(taskId, day);
}

async function sync() {
  const requested = ++latestSync;
  const result = await api("state");
  if (requested !== latestSync) return;
  const version = JSON.stringify(result);
  if (!state.connected || version !== state.previous) {
    state.connected = true;
    state.previous = version;
    state.data = result;
    state.occurrences = new Map(result.occurrences.map(item => [`${item.task_id}:${item.day}`, item]));
    if (state.project && !result.projects.some(project => project.id === state.project)) state.project = "";
    render();
  }
  publishWidget().catch(() => {});
}

async function syncQuietly() {
  try {
    await sync();
  } catch (error) {
    if (error.status === 401 && !$("#access").open) {
      const dialog = $("#access");
      dialog.innerHTML = `${dialogHeader("访问工作区")}<form id="access-form"><div class="dialog-body"><label>访问密钥<input name="key" type="password" required autofocus></label><p class="form-error" role="alert" hidden></p></div><div class="dialog-footer"><div><button type="submit" class="button primary">连接</button></div></div></form>`;
      dialog.showModal();
    }
    if (state.connected) {
      state.connected = false;
      $("#sidebar").innerHTML = sidebar();
    }
  }
}

function toast(message, error = false) {
  const item = document.createElement("div");
  item.className = `toast${error ? " error" : ""}`;
  item.textContent = message;
  $("#toasts").append(item);
  setTimeout(() => item.remove(), error ? 8500 : 4300);
}

async function requestNotifications() {
  if (!("Notification" in window)) return toast("此浏览器仍可在页面内显示提醒。");
  const decision = await Notification.requestPermission();
  if (decision === "granted") toast("桌面提醒已开启。请保持工作区页面打开。");
  else toast("工作区会继续显示页面内提醒。");
}

const firedReminders = new Set();
function checkReminders() {
  if (!state.connected) return;
  const current = Date.now();
  const grace = 5 * 60_000;
  for (const task of state.data.tasks) {
    if (task.kind !== "task" || !task.start_date || task.reminder == null || task.status === "done") continue;
    const offsets = Array.isArray(task.reminder) ? task.reminder : [task.reminder];
    for (const offset of offsets) {
      const target = current + offset * 60_000;
      const days = new Set([dayKey(new Date(target - grace)), dayKey(new Date(target))]);
      for (const day of days) {
        if (task.repeat === "none" ? day !== task.start_date : !matchesRecurrence(task, day, lunarCalendar)) continue;
        if (state.occurrences.get(`${task.id}:${day}`)?.status === "done") continue;
        const due = new Date(`${day}T${task.start_time || "09:00"}`).getTime() - offset * 60_000;
        if (current < due || current - due > grace) continue;
        const key = `planner-reminder:${task.id}:${due}${Array.isArray(task.reminder) && offset ? ":" + offset : ""}`;
        if (firedReminders.has(key) || localStorage.getItem(key)) continue;
        firedReminders.add(key);
        localStorage.setItem(key, due);
        toast(`任务提醒：${task.title}`);
        if (window.Notification?.permission === "granted") {
          try {
            new Notification("TimeGO · 任务提醒", {body: task.title, tag: key});
          } catch {
            // The in-page reminder is available on browsers that disallow this constructor.
          }
        }
      }
    }
  }
}

function setSidebar(open) {
  state.sidebar = open;
  $(".workspace").classList.toggle("sidebar-open", open);
  $("#mobile-nav [data-action=open-sidebar]").setAttribute("aria-expanded", String(open));
}

function navigate(page, project = "") {
  state.page = page;
  state.project = project;
  state.taskFilter = "open";
  setSidebar(false);
  render();
  window.scrollTo(0, 0);
}

function shiftRange(direction) {
  if (state.page === "calendar" && state.mode === "month") {
    state.cursor = monthKey(state.cursor, direction);
  } else {
    state.cursor = addDays(state.cursor, direction * (state.page === "timeline" ? 14 : 7));
  }
  state.date = state.cursor;
  render();
}

async function toggleTask(id, day) {
  const task = state.data.tasks.find(item => item.id === id);
  if (!task) return;
  const status = instance(task, day).status === "done" ? "todo" : "done";
  if (day) await api("occurrences", "POST", {task_id: id, day, status});
  else await api("tasks", "POST", {...task, status});
  if ($("#editor").open && day) $("#editor").close();
  await sync();
  toast(status === "done" ? "任务已完成" : "任务已重新打开");
}

async function clickAction(button) {
  const {action, id, page, day, mode, period, filter} = button.dataset;
  switch (action) {
    case "navigate": return navigate(page);
    case "open-project": return navigate("timeline", id);
    case "open-sidebar": return setSidebar(true);
    case "close-sidebar": return setSidebar(false);
    case "quick-focus":
      if (!$("#quick-text")) navigate("tasks");
      setSidebar(false);
      return $("#quick-text").focus();
    case "search": return openSearch();
    case "entry-rules": return openEntryRules();
    case "notifications": return requestNotifications();
    case "pin-widget": return pinWidget();
    case "open-cloud": return openCloud();
    case "export-data": return exportData();
    case "cloud-sync": await installed.sync(); return toast("同步完成");
    case "cloud-disconnect": return installed.disconnect();
    case "cloud-resolve": return installed.resolve(button.dataset.key, button.dataset.version, button.dataset.expected);
    case "new-task": return openEditor(null, day);
    case "edit-task": if ($("#search").open) $("#search").close(); return openEditor(id, day);
    case "new-project": return openProject();
    case "edit-project": return openProject(id);
    case "close-dialog": return button.closest("dialog").close();
    case "delete-task": return askDelete("tasks", id);
    case "delete-project": return askDelete("projects", id);
    case "previous": return shiftRange(-1);
    case "next": return shiftRange(1);
    case "go-today": state.date = state.cursor = today(); return render();
    case "show-day-tasks":
    case "select-date":
      state.date = day;
      if (day.slice(0, 7) !== state.cursor.slice(0, 7)) state.cursor = day;
      render();
      if (action === "show-day-tasks") $(".day-panel")?.scrollIntoView({block: "nearest"});
      return;
    case "calendar-mode": state.mode = mode; state.cursor = state.date; return render();
    case "stats-period": state.period = Number(period); return render();
    case "task-filter": state.taskFilter = filter; return render();
    case "toggle-task": return toggleTask(id, day || null);
    case "add-check": {
      const items = $(".checklist-items");
      if (items.children.length >= 40) return toast("每条任务最多可添加 40 个检查项。", true);
      items.insertAdjacentHTML("beforeend", checklistRow());
      return $(".checklist-title", items.lastElementChild).focus();
    }
    case "remove-check": return button.closest(".checklist-row").remove();
    case "load-demo": await api("demo", "POST", {day: today()}); await sync(); return toast("示例已加载");
  }
}

async function submitForm(form) {
  const data = Object.fromEntries(new FormData(form));
  let message;
  switch (form.id) {
    case "task-form": {
      if (form.dataset.id) {
        data.id = form.dataset.id;
        data.revision = installed ? form.dataset.revision : Number(form.dataset.revision);
      } else if (data.kind === "task") {
        const parsed = updateEditorSchedule(form);
        if (parsed?.error) throw new Error(parsed.error);
        Object.assign(data, Object.fromEntries(new FormData(form)));
        if (parsed?.explicitDate || parsed?.start_time || (parsed?.repeat && parsed.repeat !== "none")) {
          if (!parsed.title) throw new Error("请输入任务标题。");
          data.title = parsed.title;
        }
      }
      data.reminder = data.reminder ? JSON.parse(data.reminder) : null;
      data.checklist = $$(".checklist-row", form).map(row => ({title: $(".checklist-title", row).value, done: $("input[type=checkbox]", row).checked}));
      await api("tasks", "POST", data);
      message = data.kind === "note" ? "笔记已保存" : "任务已保存";
      break;
    }
    case "quick-entry": {
      const parsed = parseQuick(data.text);
      if (parsed.error || !parsed.title) throw new Error(parsed.error || "请输入任务标题。");
      const {title, start_date, start_time, priority, reminder, repeat} = parsed;
      await api("tasks", "POST", {title, start_date, start_time, priority, reminder, repeat, project_id: state.project});
      if (parsed.start_date && state.page === "calendar") state.date = state.cursor = parsed.start_date;
      if (state.taskFilter === "done" || state.taskFilter === "doing") state.taskFilter = "open";
      const quick = $("#quick-text");
      if (quick?.value === data.text) {
        quick.value = "";
        drawQuickHint("");
      }
      message = state.page === "today" && parsed.start_date > today() ? `任务已添加到 ${shortDay(parsed.start_date)}` : "任务已添加";
      break;
    }
    case "project-form":
      if (form.dataset.id) data.id = form.dataset.id;
      await api("projects", "POST", data);
      message = "项目已保存";
      break;
    case "cloud-connect":
      await installed.connect(data.user, data.password);
      return toast("坚果云已连接，首次同步完成");
    case "access-form": {
      state.key = data.key.trim();
      await sync();
      sessionStorage.setItem("planner-key", state.key);
      return form.closest("dialog").close();
    }
    case "delete-form":
      await api(`${form.dataset.kind}/${form.dataset.id}`, "DELETE");
      $(form.dataset.kind === "projects" ? "#project-editor" : "#editor").close();
      message = "已删除";
      break;
    default: return;
  }
  form.closest("dialog")?.close();
  await syncQuietly();
  toast(message);
}

document.addEventListener("click", event => {
  if (ignoreDragClick) return;
  const button = event.target.closest("[data-action]");
  if (button) clickAction(button).catch(error => toast(error.message, true));
  else if (event.target.matches(".calendar-day, .day-head, .day-tasks") || event.target.closest(".calendar-observance")) {
    state.date = event.target.closest(".calendar-day").dataset.dropDate;
    render();
  }
});

document.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  const isQuick = form.id === "quick-entry";
  if (isQuick && (quickSaving || quickComposing)) return;
  if (isQuick) quickSaving = true;
  const submit = $("[type=submit]", form);
  const feedback = $(".form-error", form);
  if (submit) submit.disabled = true;
  if (feedback) feedback.hidden = true;
  try {
    await submitForm(form);
  } catch (error) {
    if (feedback) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } else toast(error.message, true);
  } finally {
    if (submit) submit.disabled = false;
    if (isQuick) {
      quickSaving = false;
      const currentSubmit = $("#quick-entry [type=submit]");
      if (currentSubmit) currentSubmit.disabled = false;
    }
  }
});

document.addEventListener("compositionstart", event => {
  if (event.target.id === "quick-text") quickComposing = true;
});

document.addEventListener("compositionend", event => {
  if (event.target.name === "title" && event.target.form?.id === "task-form") {
    requestAnimationFrame(() => { if (event.target.form) updateEditorSchedule(event.target.form); });
  }
  if (event.target.id !== "quick-text") return;
  quickComposing = false;
  requestAnimationFrame(() => {
    if (deferredRender) render();
    else if (event.target.isConnected) drawQuickHint(event.target.value);
  });
});

document.addEventListener("input", event => {
  if (event.target.id === "quick-text") drawQuickHint(event.target.value);
  if (event.target.id === "search-input") searchResults(event.target.value);
  if (event.target.name === "title" && event.target.form?.id === "task-form" && !event.isComposing) updateEditorSchedule(event.target.form);
});

document.addEventListener("scroll", event => {
  if (!event.target.matches?.(".recognition-input input")) return;
  const line = event.target.parentElement.querySelector(".recognition-layer > span");
  line.style.transform = `translateX(${ -event.target.scrollLeft }px)`;
}, true);

document.addEventListener("change", event => {
  const input = event.target;
  if (input.form?.id === "task-form" && !input.form.dataset.id && ["kind", "start_date", "start_time", "reminder", "repeat"].includes(input.name)) {
    if (input.name !== "kind") input.dataset.manual = "true";
    updateEditorSchedule(input.form);
  }
  if (input.id === "import-data" && input.files?.length) {
    const file = input.files[0];
    input.value = "";
    if (file.size > 16 * 1024 * 1024) return toast("导入文件过大。", true);
    file.text().then(content => installed.import(JSON.parse(content))).then(count => toast(`已导入 ${count} 条记录`)).catch(error => toast(error.message, true));
    return;
  }
  if (input.id === "view-project") {
    state.project = input.value;
    render();
  }
  if (input.name === "kind" && input.form?.id === "task-form") {
    const note = input.value === "note";
    const fields = $(".task-fields", input.form);
    fields.hidden = note;
    $(".checklist", input.form).hidden = note;
    $$(".checklist-title", input.form).forEach(field => { field.required = !note; });
  }
  if (input.name === "repeat") $("select[name=status]", input.form).disabled = input.value !== "none";
  if (input.name === "reminder") $(".reminder-hint", input.form).hidden = input.value === "";
});

document.addEventListener("keydown", event => {
  const modal = $("dialog[open]");
  if (!modal && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openSearch();
  } else if (!modal && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing && !event.target.matches("input, textarea, select, [contenteditable]") && event.key.toLowerCase() === "n") {
    event.preventDefault();
    clickAction($("[data-action=quick-focus]"));
  } else if (!modal && event.key === "Escape" && state.sidebar) setSidebar(false);
});

let drag = null;
let ignoreDragClick = false;
let highlighted = null;

function clearDrop() {
  highlighted?.classList.remove("drop-target");
  highlighted = null;
}

document.addEventListener("pointerdown", event => {
  const button = event.target.closest("[data-draggable]");
  if (!button || event.button !== 0 || event.pointerType !== "mouse") return;
  drag = {id: button.dataset.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false};
});

function dropDateAt(event) {
  return document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-drop-date]") || null;
}

document.addEventListener("pointermove", event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  if (!drag.moving) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
    drag.moving = true;
    document.body.classList.add("dragging-task");
  }
  const target = dropDateAt(event);
  if (target === highlighted) return;
  clearDrop();
  highlighted = target;
  highlighted?.classList.add("drop-target");
});

function endDrag() {
  drag = null;
  document.body.classList.remove("dragging-task");
  clearDrop();
}

document.addEventListener("pointerup", async event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const moving = drag.moving;
  const date = moving ? dropDateAt(event)?.dataset.dropDate : null;
  const task = state.data.tasks.find(item => item.id === drag.id);
  endDrag();
  if (moving) {
    ignoreDragClick = true;
    setTimeout(() => { ignoreDragClick = false; }, 0);
  }
  if (!date || !task || date === task.start_date) return;
  const end = task.end_date ? addDays(date, dayDistance(task.start_date, task.end_date)) : null;
  try {
    await api("tasks", "POST", {...task, start_date: date, end_date: end});
    state.date = date;
    await sync();
    toast(`已移到 ${shortDay(date)}`);
  } catch (error) {
    toast(error.message, true);
  }
});

document.addEventListener("pointercancel", endDrag);
window.addEventListener("blur", endDrag);

window.addEventListener("timego-sync-changed", () => {
  syncQuietly();
  refreshCloud().catch(error => toast(error.message, true));
});

render();
if (widget) {
  const onActivation = () => activateWidget().catch(error => toast(error.message, true));
  widget.addListener("widgetActivation", onActivation).catch(() => {});
  onActivation();
} else syncQuietly();
setInterval(() => { if (!installed) syncQuietly(); checkReminders(); }, 15_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { syncQuietly(); checkReminders(); }
});
