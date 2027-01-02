import argparse
import hmac
import json
import os
import re
import sqlite3
from bisect import bisect_right
from calendar import monthrange
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4


ROOT = Path(__file__).resolve().parent
COLORS = {"violet", "blue", "green", "orange", "pink", "slate"}
STATUSES = {"todo", "doing", "done"}
REPEATS = {"none", "daily", "workdays", "weekends", "weekly", "monthly", "month-end", "yearly", "lunar-yearly"}
REPEAT_INTERVAL = re.compile(r"(daily|weekly|monthly):([1-9][0-9]{0,2})")
LUNAR_MONTHS = json.loads((ROOT / "calendar/calendar-data.json").read_text(encoding="utf-8"))["months"]
LUNAR_MONTH_STARTS = [month[0] for month in LUNAR_MONTHS]
EPOCH = date(1970, 1, 1)
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/calendar/task-entry.mjs": ("calendar/task-entry.mjs", "text/javascript; charset=utf-8"),
    "/calendar/lunar-calendar.mjs": ("calendar/lunar-calendar.mjs", "text/javascript; charset=utf-8"),
    "/calendar/recurrence.mjs": ("calendar/recurrence.mjs", "text/javascript; charset=utf-8"),
    "/calendar/calendar-data.json": ("calendar/calendar-data.json", "application/json; charset=utf-8"),
}
TASK_COLUMNS = (
    "title", "kind", "project_id", "body", "priority", "status", "start_date", "end_date",
    "start_time", "end_time", "repeat", "reminder", "tags", "checklist",
)


def lunar_month_day(value):
    epoch = (value - EPOCH).days
    index = bisect_right(LUNAR_MONTH_STARTS, epoch) - 1
    if index >= 0:
        start, _, month, length = LUNAR_MONTHS[index]
        if epoch < start + length:
            return (month, epoch - start + 1)
    return None


@contextmanager
def connect(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as db:
        db.executescript("""
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
                project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
                priority TEXT NOT NULL, status TEXT NOT NULL,
                start_date TEXT, end_date TEXT, start_time TEXT, end_time TEXT,
                repeat TEXT NOT NULL, reminder INTEGER, tags TEXT NOT NULL, checklist TEXT NOT NULL,
                created_at TEXT NOT NULL, completed_at TEXT, revision INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS occurrences (
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                day TEXT NOT NULL, status TEXT NOT NULL, completed_at TEXT,
                PRIMARY KEY (task_id, day)
            );
        """)


class RequestError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def checked_date(value):
    if not value:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise RequestError("日期格式无效。")
    return date.fromisoformat(value).isoformat()


def checked_time(value):
    if not value:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"\d{2}:\d{2}", value):
        raise RequestError("时间格式无效。")
    return time.fromisoformat(value).isoformat(timespec="minutes")


def text_field(data, key, limit, required=False):
    value = data.get(key, "")
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise RequestError(f"{'标题' if key == 'title' else '名称' if key == 'name' else '内容'}格式或长度无效。")
    return value.strip()


def task_fields(data):
    kind = data.get("kind", "task")
    status = data.get("status", "todo")
    priority = data.get("priority", "normal")
    repeat = data.get("repeat", "none")
    interval = REPEAT_INTERVAL.fullmatch(repeat) if isinstance(repeat, str) else None
    valid_repeat = isinstance(repeat, str) and (repeat in REPEATS or (interval and int(interval[2]) > 1))
    if kind not in ("task", "note") or status not in STATUSES or priority not in ("normal", "high") or not valid_repeat:
        raise RequestError("任务选项无效。")
    start = checked_date(data.get("start_date"))
    end = checked_date(data.get("end_date"))
    start_time = checked_time(data.get("start_time"))
    end_time = checked_time(data.get("end_time"))
    reminder = data.get("reminder")
    if isinstance(reminder, list) and len(reminder) == 2 and all(type(value) is int for value in reminder) and reminder[0] == 0 and 0 < reminder[1] <= 999 * 10080:
        reminder = json.dumps(reminder)
    elif reminder is not None and (type(reminder) is not int or reminder not in (0, 5, 15, 30, 60, 1440)):
        raise RequestError("提醒选项无效。")
    if kind == "note":
        status, priority, repeat = "todo", "normal", "none"
        start = end = start_time = end_time = reminder = None
    elif not start and (end or start_time or end_time or repeat != "none" or reminder is not None):
        raise RequestError("请先设置开始日期。")
    if end and end < start:
        raise RequestError("结束日期不能早于开始日期。")
    if end_time and (not end or not start_time):
        raise RequestError("请先设置开始时间和结束日期。")
    if end == start and end_time and end_time < start_time:
        raise RequestError("结束时间不能早于开始时间。")
    if repeat != "none":
        status = "todo"
        if end and (date.fromisoformat(end) - date.fromisoformat(start)).days > 366:
            raise RequestError("单次重复事项最多可持续 366 天。")
        if repeat == "workdays" and date.fromisoformat(start).weekday() >= 5:
            raise RequestError("工作日重复需要从周一至周五开始。")
        if repeat == "lunar-yearly" and lunar_month_day(date.fromisoformat(start)) is None:
            raise RequestError("开始日期超出农历数据范围。")
    tags = list(dict.fromkeys(text_field(data, "tags", 240).split()))
    checklist = data.get("checklist", []) if kind == "task" else []
    if not isinstance(checklist, list) or len(checklist) > 40 or any(
        not isinstance(item, dict) or not isinstance(item.get("title"), str)
        or not item["title"].strip() or len(item["title"]) > 160 or type(item.get("done")) is not bool
        for item in checklist
    ):
        raise RequestError("检查项格式或数量无效。")
    return (
        text_field(data, "title", 160, True), kind, data.get("project_id") or None,
        text_field(data, "body", 30000), priority, status, start, end, start_time, end_time, repeat, reminder,
        " ".join(tags), json.dumps(checklist, ensure_ascii=False),
    )


def save_task(db, data):
    fields = task_fields(data)
    task_id = data.get("id") or uuid4().hex
    old = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if data.get("id") and not old:
        raise RequestError("这条记录已被删除。", 404)
    if old and data.get("revision") != old["revision"]:
        raise RequestError("这条记录已在其他页面更新，请重新打开后编辑。", 409)
    completed = None
    if fields[5] == "done":
        completed = (old["completed_at"] if old else None) or now()
    stamped = old["created_at"] if old else now()
    revision = old["revision"] + 1 if old else 1
    columns = ("id", *TASK_COLUMNS, "created_at", "completed_at", "revision")
    db.execute(
        f"INSERT INTO tasks ({', '.join(columns)}) VALUES ({', '.join('?' for _ in columns)}) "
        f"ON CONFLICT(id) DO UPDATE SET {', '.join(f'{column} = excluded.{column}' for column in columns[1:])}",
        (task_id, *fields, stamped, completed, revision),
    )
    return task_id


def is_occurrence(task, day):
    if not task["start_date"] or task["repeat"] == "none":
        return False
    if day < task["start_date"]:
        return False
    first, target = date.fromisoformat(task["start_date"]), date.fromisoformat(day)
    repeat = task["repeat"]
    interval = REPEAT_INTERVAL.fullmatch(repeat)
    if interval:
        unit, count_text = interval.groups()
        count = int(count_text)
        if unit == "monthly":
            months = (target.year - first.year) * 12 + target.month - first.month
            return target.day == first.day and months % count == 0
        return (target - first).days % (count * (7 if unit == "weekly" else 1)) == 0
    return (
        repeat == "daily"
        or (repeat == "workdays" and target.weekday() < 5)
        or (repeat == "weekends" and target.weekday() >= 5)
        or (repeat == "weekly" and target.weekday() == first.weekday())
        or (repeat == "monthly" and target.day == first.day)
        or (repeat == "month-end" and target.day == monthrange(target.year, target.month)[1])
        or (repeat == "yearly" and (target.month, target.day) == (first.month, first.day))
        or (repeat == "lunar-yearly" and lunar_month_day(first) is not None
            and lunar_month_day(first) == lunar_month_day(target))
    )


def set_occurrence(db, data):
    task_id = data.get("task_id")
    day = checked_date(data.get("day"))
    status = data.get("status")
    task = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not task or not day or not is_occurrence(task, day) or status not in STATUSES:
        raise RequestError("此重复事项已不存在或状态无效。")
    db.execute("""
        INSERT INTO occurrences (task_id, day, status, completed_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (task_id, day) DO UPDATE SET status = excluded.status,
        completed_at = CASE WHEN excluded.status = 'done' THEN
            coalesce(occurrences.completed_at, excluded.completed_at) ELSE NULL END
    """, (task_id, day, status, now() if status == "done" else None))


def save_project(db, data):
    project_id = data.get("id") or uuid4().hex
    name = text_field(data, "name", 48, True)
    color = data.get("color", "violet")
    if color not in COLORS:
        raise RequestError("项目颜色无效。")
    if data.get("id"):
        result = db.execute("UPDATE projects SET name = ?, color = ? WHERE id = ?", (name, color, project_id))
        if not result.rowcount:
            raise RequestError("该项目已被删除。", 404)
    else:
        db.execute("INSERT INTO projects (id, name, color) VALUES (?, ?, ?)", (project_id, name, color))


def snapshot(db):
    db.execute("BEGIN")
    tasks = [dict(row) for row in db.execute("SELECT * FROM tasks ORDER BY created_at DESC, rowid DESC")]
    for task in tasks:
        task["checklist"] = json.loads(task["checklist"])
        if isinstance(task["reminder"], str):
            task["reminder"] = json.loads(task["reminder"])
    return {
        "projects": [dict(row) for row in db.execute("SELECT * FROM projects ORDER BY rowid")],
        "tasks": tasks,
        "occurrences": [dict(row) for row in db.execute("SELECT * FROM occurrences ORDER BY day, task_id")],
    }


def add_demo(db, day):
    if db.execute("SELECT 1 FROM tasks LIMIT 1").fetchone():
        raise RequestError("工作区已有记录。", 409)
    projects = [(uuid4().hex, "产品上线", "violet"), (uuid4().hex, "学习计划", "blue"), (uuid4().hex, "个人事务", "green")]
    db.executemany("INSERT INTO projects VALUES (?, ?, ?)", projects)
    examples = [
        ("整理发布检查清单", 0, -6, -5, None, "done"),
        ("需求与范围评审", 0, -4, None, "10:00", "done"),
        ("梳理首页交互流程", 0, -2, 1, None, "doing"),
        ("本周项目同步", 0, 0, None, "10:00", "todo"),
        ("阅读与整理笔记", 1, 0, None, "14:30", "todo"),
        ("提交报销单", 2, 0, None, None, "todo"),
        ("整理设计反馈", 0, 2, None, "11:00", "todo"),
        ("完成课程练习", 1, 3, None, None, "todo"),
        ("发布前验收与修订", 0, 4, 7, None, "todo"),
        ("更新月度预算", 2, 8, None, None, "todo"),
        ("上线后复盘", 0, 11, None, "15:00", "todo"),
    ]
    for title, project, start, end, clock, status in examples:
        save_task(db, {
            "title": title, "project_id": projects[project][0], "status": status,
            "start_date": (day + timedelta(days=start)).isoformat(), "start_time": clock,
            "end_date": (day + timedelta(days=end)).isoformat() if end is not None else None,
            "priority": "high" if start in (-2, 4) else "normal",
        })
    save_task(db, {"title": "项目启动记录", "kind": "note", "project_id": projects[0][0],
                   "body": "周五前确认发布范围。\n下一步：整理验收标准和需要提前协调的事项。"})


class PlannerServer(ThreadingHTTPServer):
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    def send_payload(self, status, payload, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(payload)

    def send_json(self, status, data):
        self.send_payload(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def validate_request(self, route):
        host = self.headers.get("Host", "")
        if self.server.local and not self.server.key and urlsplit(f"//{host}").hostname not in {"localhost", "127.0.0.1"}:
            raise RequestError("无效的主机地址。", 403)
        if route.startswith("/api/") and self.server.key:
            provided = self.headers.get("Authorization", "").encode()
            if not hmac.compare_digest(provided, self.server.key):
                raise RequestError("请输入工作区访问密钥。", 401)

    def json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        if self.headers.get_content_type() != "application/json" or not 0 < length <= 200_000:
            raise RequestError("请求格式或长度无效。")
        data = json.loads(self.rfile.read(length))
        if not isinstance(data, dict):
            raise RequestError("请求必须为 JSON 对象。")
        return data

    def dispatch(self):
        route = urlsplit(self.path).path
        try:
            self.validate_request(route)
            if self.command == "GET" and route in FILES:
                filename, content_type = FILES[route]
                self.send_payload(200, (ROOT / filename).read_bytes(), content_type)
                return
            with connect(self.server.db_path) as db:
                if self.command == "GET" and route == "/api/state":
                    result = snapshot(db)
                elif self.command == "POST" and route in {"/api/tasks", "/api/projects", "/api/occurrences", "/api/demo"}:
                    data = self.json_body()
                    db.execute("BEGIN IMMEDIATE")
                    result = {"ok": True}
                    if route == "/api/tasks":
                        result["id"] = save_task(db, data)
                    elif route == "/api/projects":
                        save_project(db, data)
                    elif route == "/api/occurrences":
                        set_occurrence(db, data)
                    else:
                        add_demo(db, date.fromisoformat(checked_date(data.get("day")) or date.today().isoformat()))
                elif self.command == "DELETE" and re.fullmatch(r"/api/(tasks|projects)/[0-9a-f]{32}", route):
                    _, _, table, item_id = route.split("/")
                    db.execute(f"DELETE FROM {table} WHERE id = ?", (item_id,))
                    result = {"ok": True}
                else:
                    raise RequestError("找不到该页面。", 404)
            self.send_json(200, result)
        except RequestError as error:
            self.send_json(error.status, {"error": str(error)})
        except (ValueError, TypeError, OverflowError, sqlite3.IntegrityError, sqlite3.ProgrammingError):
            self.send_json(400, {"error": "日期、项目或表单数据无效，请检查后重试。"})
        except sqlite3.OperationalError:
            self.send_json(503, {"error": "暂时无法访问工作区，请重试。"})

    do_GET = dispatch
    do_POST = dispatch
    do_DELETE = dispatch


def main():
    parser = argparse.ArgumentParser(description="运行 TimeGO 工作区")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=ROOT / ".data" / "planner.sqlite3")
    options = parser.parse_args()
    key = os.environ.get("PLANNER_ACCESS_KEY", "")
    local = options.host in {"127.0.0.1", "localhost"}
    if (not local or key) and not re.fullmatch(r"[A-Za-z0-9._~-]{16,}", key):
        parser.error("设置访问密钥或监听非本地地址时，请通过 PLANNER_ACCESS_KEY 提供至少 16 位的访问密钥。")
    initialize(options.db)
    with PlannerServer((options.host, options.port), Handler) as server:
        server.db_path = options.db
        server.local = local
        server.key = f"Bearer {key}".encode() if key else None
        print(f"TimeGO http://{options.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
