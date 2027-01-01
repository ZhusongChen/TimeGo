package com.timego.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
        Month current = Month.from(today);
        Month month = WidgetStore.month(context, id, current);
        List<Day> days = WidgetCalendar.grid(month);
        Map<Day, List<String>> events = events(context, days.get(0), days.get(days.size() - 1));
        RemoteViews views = views(context, R.layout.timego_widget_tasks);
        views.setInt(R.id.timego_widget_background, "setAlpha", Math.round(WidgetStore.opacity(context, id) * 255 / 100f));
        int width = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 210);
        boolean compact = width < 245;
        boolean useSmallerTitle = width < 210 && month.year != current.year;
        views.setTextViewText(R.id.timego_widget_month, WidgetCalendar.monthLabel(month, current.year, compact));
        views.setTextViewTextSize(R.id.timego_widget_month, TypedValue.COMPLEX_UNIT_SP, useSmallerTitle ? 12 : 16);
        views.setContentDescription(R.id.timego_widget_month, String.format(Locale.ROOT, "%d年%d月", month.year, month.month));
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
                week.addView(R.id.timego_widget_week, cell(context, day, today, month, events.get(day)));
            }
            views.addView(R.id.timego_widget_grid, week);
        }
        manager.updateAppWidget(id, views);
    }

    private static RemoteViews cell(Context context, Day day, Day today, Month month, List<String> events) {
        RemoteViews cell = views(context, R.layout.timego_widget_day);
        boolean current = today.equals(day);
        String number = String.valueOf(day.day);
        cell.setTextViewText(current ? R.id.timego_widget_current : R.id.timego_widget_number, number);
        cell.setViewVisibility(R.id.timego_widget_current, current ? View.VISIBLE : View.GONE);
        cell.setViewVisibility(R.id.timego_widget_number, current ? View.INVISIBLE : View.VISIBLE);
        cell.setTextColor(R.id.timego_widget_number, Month.from(day).equals(month) ? 0xFF2C2044 : 0xFF826F97);
        int count = events == null ? 0 : events.size();
        String label = count == 0 ? "" : count == 1 ? events.get(0) : "+" + count;
        cell.setTextViewText(R.id.timego_widget_event, label);
        cell.setContentDescription(R.id.timego_widget_day, day + (count > 0 ? "，" + count + " 项待办" : ""));
        cell.setOnClickPendingIntent(R.id.timego_widget_day, open(context, "calendar", day));
        return cell;
    }

    static Map<Day, List<String>> events(Context context, Day first, Day last) {
        Map<Day, List<String>> events = new HashMap<>();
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
            String id = task.optString("taskId");
            if (completed.contains(id + ":")) continue;
            Day start = Day.parse(task.optString("start"));
            Day end = Day.parse(task.optString("end"));
            for (Day day : WidgetCalendar.dates(start, end, task.optString("repeat"), first, last,
                occurrence -> completed.contains(id + ":" + occurrence))) {
                events.computeIfAbsent(day, key -> new ArrayList<>()).add(task.optString("title"));
            }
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
        Intent intent = new Intent(context, WidgetDayActivity.class).setData(identity(context, route, day.toString()))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(ROUTE, route).putExtra(DAY, day.toString());
        return PendingIntent.getActivity(context, 0, intent, IMMUTABLE);
    }

    private static PendingIntent shift(Context context, int id, int delta) {
        Intent intent = new Intent(context, TimeGOTasksWidget.class).setAction(SHIFT)
            .setData(identity(context, "shift", id + ":" + delta))
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("shift", delta);
        return PendingIntent.getBroadcast(context, 0, intent, IMMUTABLE);
    }
}
