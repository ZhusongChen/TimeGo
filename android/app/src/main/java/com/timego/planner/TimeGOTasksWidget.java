package com.timego.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetCalendar.Month;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class TimeGOTasksWidget extends AppWidgetProvider {
    static final String ROUTE = "timego.widget.route";
    static final String TASK_ID = "timego.widget.task";
    static final String DAY = "timego.widget.day";
    private static final String SHIFT = "com.timego.planner.WIDGET_SHIFT_MONTH";
    private static final String COMPLETE = "com.timego.planner.WIDGET_COMPLETE";
    private static final String[] WEEKDAYS = {"一", "二", "三", "四", "五", "六", "日"};
    private static final int IMMUTABLE = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static final class Task {
        final String id, title, body, time, occurrenceDay;

        Task(JSONObject data, String occurrenceDay) {
            id = data.optString("taskId");
            title = data.optString("title");
            body = data.optString("body");
            time = data.optString("time");
            this.occurrenceDay = occurrenceDay;
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        WidgetStore.forget(context, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        update(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (SHIFT.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (!owns(context, id)) return;
            int shift = intent.getIntExtra("shift", 0);
            Month current = Month.from(Day.today());
            Month target = shift == 0 ? null : WidgetStore.month(context, id, current).plusMonths(shift);
            if (target != null && (target.year < 1 || target.year > 9999)) return;
            WidgetStore.setMonth(context, id, target);
            update(context, AppWidgetManager.getInstance(context), id);
        } else if (COMPLETE.equals(intent.getAction()) && WidgetStore.complete(context, intent.getStringExtra(TASK_ID), intent.getStringExtra(DAY))) {
            refresh(context);
        }
    }

    private static int[] widgetIds(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, TimeGOTasksWidget.class));
    }

    static boolean owns(Context context, int id) {
        return Arrays.stream(widgetIds(context)).anyMatch(value -> value == id);
    }

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : widgetIds(context)) update(context, manager, id);
    }

    static void update(Context context, AppWidgetManager manager, int id) {
        Day today = Day.today();
        Month month = WidgetStore.month(context, id, Month.from(today));
        List<Day> days = WidgetCalendar.grid(month);
        Map<Day, List<Task>> events = events(context, days.get(0), days.get(days.size() - 1));
        Bundle options = manager.getAppWidgetOptions(id);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty() && sizes.size() <= 16) {
                Map<SizeF, RemoteViews> layouts = new HashMap<>();
                for (SizeF size : sizes) {
                    if (size.getWidth() > 0 && size.getHeight() > 0) {
                        layouts.put(size, layout(context, id, today, month, days, events, size.getWidth(), size.getHeight()));
                    }
                }
                if (!layouts.isEmpty()) {
                    manager.updateAppWidget(id, new RemoteViews(layouts));
                    return;
                }
            }
        }
        int minWidth = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 210);
        int minHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 212);
        int maxWidth = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, minWidth);
        int maxHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, minHeight);
        RemoteViews portrait = layout(context, id, today, month, days, events, minWidth, maxHeight);
        RemoteViews result = minWidth == maxWidth && minHeight == maxHeight ? portrait
            : new RemoteViews(layout(context, id, today, month, days, events, maxWidth, minHeight), portrait);
        manager.updateAppWidget(id, result);
    }

    private static RemoteViews layout(Context context, int id, Day today, Month month, List<Day> days,
        Map<Day, List<Task>> events, float width, float height) {
        Month current = Month.from(today);
        LunarCalendar lunarCalendar = LunarCalendar.load(context);
        RemoteViews views = views(context, R.layout.timego_widget_tasks);
        views.setInt(R.id.timego_widget_background, "setAlpha", Math.round(WidgetStore.opacity(context, id) * 255 / 100f));
        Resources resources = context.getResources();
        float density = resources.getDisplayMetrics().density;
        int horizontalPadding = 2 * resources.getDimensionPixelSize(R.dimen.widget_horizontal_padding);
        int gridWidth = (int) Math.floor(width * density) - horizontalPadding;
        int gridHeight = (int) Math.floor(height * density) - resources.getDimensionPixelSize(R.dimen.widget_top_padding)
            - resources.getDimensionPixelSize(R.dimen.widget_bottom_padding)
            - resources.getDimensionPixelSize(R.dimen.widget_toolbar_height)
            - resources.getDimensionPixelSize(R.dimen.widget_weekdays_height);
        int fixedCellHeight = resources.getDimensionPixelSize(R.dimen.widget_date_height)
            + resources.getDimensionPixelSize(R.dimen.widget_annotation_height);
        int taskLines = WidgetCalendar.taskLineCapacity(gridHeight, days.size() / 7, fixedCellHeight,
            resources.getDimensionPixelSize(R.dimen.widget_task_line_height));
        int cellWidth = gridWidth / 7 - 2 * resources.getDimensionPixelSize(R.dimen.widget_cell_padding);
        Paint overflowText = new Paint();
        overflowText.setTypeface(Typeface.DEFAULT_BOLD);
        overflowText.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 7, resources.getDisplayMetrics()));
        int toolbarSides = 2 * (resources.getDimensionPixelSize(R.dimen.widget_toolbar_side_width)
            + resources.getDimensionPixelSize(R.dimen.widget_toolbar_arrow_width));
        int availableTitleWidth = gridWidth - toolbarSides;
        int titleWidth = Math.min(resources.getDimensionPixelSize(R.dimen.widget_toolbar_title_width), availableTitleWidth);
        views.setInt(R.id.timego_widget_month, "setWidth", Math.max(0, titleWidth));
        boolean compact = width < 250;
        String title = WidgetCalendar.monthLabel(month, current.year, compact);
        int titleSize = width < 190 ? 14 : 19;
        if (compact && month.year != current.year) {
            titleSize = width < 204 ? 12 : 16;
            if (width < 200) title = String.format(Locale.ROOT, "%d\n%d月", month.year, month.month);
        }
        views.setTextViewText(R.id.timego_widget_month, title);
        views.setTextViewTextSize(R.id.timego_widget_month, TypedValue.COMPLEX_UNIT_SP, titleSize);
        views.setContentDescription(R.id.timego_widget_month, String.format(Locale.ROOT, "%d年%d月", month.year, month.month));
        views.setTextViewText(R.id.timego_widget_today_number, String.valueOf(today.day));
        views.setOnClickPendingIntent(R.id.timego_widget_today, shift(context, id, 0));
        views.setOnClickPendingIntent(R.id.timego_widget_previous, shift(context, id, -1));
        views.setOnClickPendingIntent(R.id.timego_widget_next, shift(context, id, 1));
        views.setOnClickPendingIntent(R.id.timego_widget_month, open(context, "calendar", month.equals(current) ? today : month.first()));
        views.setOnClickPendingIntent(R.id.timego_widget_add, open(context, "add", month.equals(current) ? today : month.first()));
        Intent settings = new Intent(context, WidgetAppearanceActivity.class).setData(identity(context, "appearance", String.valueOf(id)))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        views.setOnClickPendingIntent(R.id.timego_widget_appearance, PendingIntent.getActivity(context, 0, settings, IMMUTABLE));

        views.removeAllViews(R.id.timego_widget_weekdays);
        for (String weekday : WEEKDAYS) {
            RemoteViews label = views(context, R.layout.timego_widget_weekday);
            label.setTextViewText(R.id.timego_widget_weekday, weekday);
            views.addView(R.id.timego_widget_weekdays, label);
        }
        views.removeAllViews(R.id.timego_widget_grid);
        for (int start = 0; start < days.size(); start += 7) {
            RemoteViews week = views(context, R.layout.timego_widget_week);
            for (Day day : days.subList(start, start + 7)) {
                List<Task> tasks = events.get(day);
                boolean inlineOverflow = tasks != null && overflowText.measureText("+" + tasks.size()) + 10 * density <= cellWidth;
                week.addView(R.id.timego_widget_week, cell(context, day, today, month, tasks,
                    lunarCalendar.observance(day), taskLines, inlineOverflow));
            }
            views.addView(R.id.timego_widget_grid, week);
        }
        return views;
    }

    private static RemoteViews cell(Context context, Day day, Day today, Month month, List<Task> events,
        LunarCalendar.Observance observance, int taskLines, boolean inlineOverflow) {
        RemoteViews cell = views(context, R.layout.timego_widget_day);
        boolean current = today.equals(day);
        String number = String.valueOf(day.day);
        cell.setTextViewText(current ? R.id.timego_widget_current : R.id.timego_widget_number, number);
        cell.setViewVisibility(R.id.timego_widget_current, current ? View.VISIBLE : View.GONE);
        cell.setViewVisibility(R.id.timego_widget_number, current ? View.INVISIBLE : View.VISIBLE);
        cell.setTextColor(R.id.timego_widget_number, Month.from(day).equals(month) ? 0xFF2C2044 : 0xFF826F97);
        String label = observance.compactLabel();
        cell.setViewVisibility(R.id.timego_widget_rest, observance.rest ? View.VISIBLE : View.GONE);
        cell.setTextViewText(R.id.timego_widget_observance, label);
        cell.setTextColor(R.id.timego_widget_observance, observance.special() ? 0xFF28705A : 0xFF645873);
        int count = events == null ? 0 : events.size();
        boolean overflow = count > taskLines;
        int visible = WidgetCalendar.taskTitleCount(count, taskLines, inlineOverflow);
        String badge = overflow ? "+" + count : "";
        cell.setContentDescription(R.id.timego_widget_day, day + (label.isEmpty() ? "" : "，" + observance.label()) +
            (observance.rest ? "，" + context.getString(R.string.widget_rest_day) : "") + (count > 0 ? "，" + count + " 项待办" : ""));
        PendingIntent agenda = open(context, "calendar", day);
        cell.setOnClickPendingIntent(R.id.timego_widget_day, agenda);
        cell.removeAllViews(R.id.timego_widget_events);
        for (int index = 0; index < visible; index++) {
            String suffix = overflow && inlineOverflow && index == visible - 1 ? badge : "";
            Task task = events.get(index);
            PendingIntent select = count == 1 ? open(context, "task", day, task.id) : agenda;
            cell.addView(R.id.timego_widget_events, taskRow(context, task, select, agenda, suffix));
        }
        if (overflow && taskLines > 0 && !inlineOverflow) {
            cell.addView(R.id.timego_widget_events, taskRow(context, null, agenda, agenda, badge));
        }
        setOverflow(cell, R.id.timego_widget_date_overflow, taskLines == 0 && !observance.rest ? badge : "", agenda);
        setOverflow(cell, R.id.timego_widget_annotation_overflow, taskLines == 0 && observance.rest ? badge : "", agenda);
        return cell;
    }

    private static RemoteViews taskRow(Context context, Task task, PendingIntent select, PendingIntent agenda, String badge) {
        RemoteViews row = views(context, R.layout.timego_widget_event);
        row.setViewVisibility(R.id.timego_widget_event_title, task == null ? View.GONE : View.VISIBLE);
        if (task != null) {
            row.setTextViewText(R.id.timego_widget_event_title, task.title);
            row.setOnClickPendingIntent(R.id.timego_widget_event_title, select);
        }
        setOverflow(row, R.id.timego_widget_event_overflow, badge, agenda);
        return row;
    }

    private static void setOverflow(RemoteViews views, int id, String badge, PendingIntent agenda) {
        views.setTextViewText(id, badge);
        views.setViewVisibility(id, badge.isEmpty() ? View.GONE : View.VISIBLE);
        if (!badge.isEmpty()) views.setOnClickPendingIntent(id, agenda);
    }

    static Map<Day, List<Task>> events(Context context, Day first, Day last) {
        Map<Day, List<Task>> events = new HashMap<>();
        LunarCalendar lunarCalendar = LunarCalendar.load(context);
        JSONObject snapshot = WidgetStore.calendar(context);
        JSONArray tasks = snapshot.optJSONArray("tasks");
        if (tasks == null) tasks = new JSONArray();
        Set<String> completed = new HashSet<>();
        JSONArray done = snapshot.optJSONArray("completed");
        if (done != null) for (int i = 0; i < done.length(); i++) completed.add(done.optString(i));
        Set<String> known = new HashSet<>();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task != null) known.add(task.optString("taskId"));
        }
        JSONArray queued = WidgetStore.pending(context);
        for (int i = 0; i < queued.length(); i++) {
            JSONObject action = queued.optJSONObject(i);
            if (action == null) continue;
            if ("add".equals(action.optString("type"))) {
                if (known.add(action.optString("taskId"))) tasks.put(action);
            } else completed.add(WidgetStore.taskKey(action));
        }
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            String taskId = task.optString("taskId");
            if (completed.contains(taskId + ":")) continue;
            Day start = Day.parse(task.optString("start"));
            Day end = Day.parse(task.optString("end"));
            String repeat = task.optString("repeat");
            WidgetCalendar.visibleOccurrences(start, end, repeat, first, last,
                occurrence -> completed.contains(taskId + ":" + occurrence), lunarCalendar).forEach((day, occurrence) -> {
                    String occurrenceDay = "none".equals(repeat) ? "" : occurrence.toString();
                    events.computeIfAbsent(day, key -> new ArrayList<>()).add(new Task(task, occurrenceDay));
                });
        }
        return events;
    }

    private static RemoteViews views(Context context, int layout) {
        return new RemoteViews(context.getPackageName(), layout);
    }

    private static Uri identity(Context context, String action, String key) {
        return new Uri.Builder().scheme("timego-widget").authority(context.getPackageName()).appendPath(action).appendPath(key).build();
    }

    private static PendingIntent open(Context context, String route, Day day) {
        return open(context, route, day, "");
    }

    private static PendingIntent open(Context context, String route, Day day, String taskId) {
        String key = taskId.isEmpty() ? day.toString() : day + ":" + taskId;
        Intent intent = new Intent(context, WidgetDayActivity.class).setData(identity(context, route, key))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(ROUTE, route).putExtra(DAY, day.toString()).putExtra(TASK_ID, taskId);
        return PendingIntent.getActivity(context, 0, intent, IMMUTABLE);
    }

    private static PendingIntent shift(Context context, int id, int delta) {
        Intent intent = new Intent(context, TimeGOTasksWidget.class).setAction(SHIFT)
            .setData(identity(context, "shift", id + ":" + delta))
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("shift", delta);
        return PendingIntent.getBroadcast(context, 0, intent, IMMUTABLE);
    }
}
