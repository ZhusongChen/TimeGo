package com.timego.planner;

import android.content.Context;
import com.timego.planner.WidgetCalendar.Day;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

final class WidgetTasks {
    private WidgetTasks() {}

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

    static Map<Day, List<Task>> between(Context context, Day first, Day last, LunarCalendar lunarCalendar) {
        JSONObject snapshot = WidgetStore.calendar(context);
        Map<String, JSONObject> tasks = new LinkedHashMap<>();
        JSONArray published = snapshot.optJSONArray("tasks");
        if (published != null) {
            for (int i = 0; i < published.length(); i++) {
                JSONObject task = published.optJSONObject(i);
                if (task != null) tasks.putIfAbsent(task.optString("taskId"), task);
            }
        }

        Set<String> completed = new HashSet<>();
        JSONArray done = snapshot.optJSONArray("completed");
        if (done != null) for (int i = 0; i < done.length(); i++) completed.add(done.optString(i));
        JSONArray queued = WidgetStore.pending(context);
        for (int i = 0; i < queued.length(); i++) {
            JSONObject action = queued.optJSONObject(i);
            if (action == null) continue;
            if ("add".equals(action.optString("type"))) {
                tasks.putIfAbsent(action.optString("taskId"), action);
            } else {
                completed.add(WidgetStore.taskKey(action));
            }
        }

        Map<Day, List<Task>> events = new HashMap<>();
        for (Map.Entry<String, JSONObject> entry : tasks.entrySet()) {
            String taskId = entry.getKey();
            if (completed.contains(taskId + ":")) continue;
            JSONObject task = entry.getValue();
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
}
