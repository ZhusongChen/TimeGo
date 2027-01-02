package com.timego.planner;

import android.content.Context;
import android.content.SharedPreferences;
import com.timego.planner.WidgetCalendar.Month;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class WidgetStore {
    private WidgetStore() {}

    static boolean isTaskId(String value) {
        return value != null && value.matches("[a-f0-9]{32}");
    }

    static boolean isDay(String value) {
        return value != null && (value.isEmpty() || value.matches("\\d{4}-\\d{2}-\\d{2}"));
    }

    private static SharedPreferences storage(Context context) {
        return context.getSharedPreferences("timego_home_widget", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context context, String key) {
        try {
            return new JSONArray(storage(context).getString(key, "[]"));
        } catch (JSONException error) {
            return new JSONArray();
        }
    }

    static JSONObject calendar(Context context) {
        try {
            return new JSONObject(storage(context).getString("calendar", "{}"));
        } catch (JSONException error) {
            return new JSONObject();
        }
    }

    static JSONArray tasks(Context context) {
        return read(context, "tasks");
    }

    static synchronized boolean publish(Context context, JSONObject calendar) {
        String serialized = calendar.toString();
        SharedPreferences preferences = storage(context);
        if (serialized.equals(preferences.getString("calendar", null))) return false;
        preferences.edit().putString("calendar", serialized).apply();
        return true;
    }

    static Month month(Context context, int id, Month current) {
        String saved = storage(context).getString("month:" + id, "");
        return saved.isEmpty() ? current : Month.parse(saved);
    }

    static void setMonth(Context context, int id, Month month) {
        SharedPreferences.Editor editor = storage(context).edit();
        if (month == null) editor.remove("month:" + id);
        else editor.putString("month:" + id, month.toString());
        editor.apply();
    }

    static int opacity(Context context, int id) {
        return storage(context).getInt("opacity:" + id, 50);
    }

    static void setOpacity(Context context, int id, int percent) {
        storage(context).edit().putInt("opacity:" + id, percent).apply();
    }

    static void forget(Context context, int[] ids) {
        SharedPreferences.Editor editor = storage(context).edit();
        for (int id : ids) editor.remove("opacity:" + id).remove("month:" + id);
        editor.apply();
    }

    static JSONArray pending(Context context) {
        return read(context, "pending");
    }

    static synchronized boolean add(Context context, String title, String body, String day, String time, String repeat, int advanceMinutes) {
        JSONArray pending = pending(context);
        try {
            JSONObject action = new JSONObject()
                .put("type", "add")
                .put("token", UUID.randomUUID().toString())
                .put("taskId", UUID.randomUUID().toString().replace("-", ""))
                .put("title", title)
                .put("body", body)
                .put("day", day)
                .put("time", time)
                .put("start", day)
                .put("end", day)
                .put("repeat", repeat)
                .put("at", System.currentTimeMillis());
            if (advanceMinutes > 0) action.put("reminder", new JSONArray().put(0).put(advanceMinutes));
            pending.put(action);
            return storage(context).edit().putString("pending", pending.toString()).commit();
        } catch (JSONException error) {
            return false;
        }
    }

    static String taskKey(JSONObject task) {
        return task.optString("taskId") + ":" + task.optString("day");
    }

    static synchronized boolean complete(Context context, String taskId, String day) {
        if (!isTaskId(taskId) || !isDay(day)) return false;
        String key = taskId + ":" + day;
        JSONArray tasks = tasks(context);
        boolean exists = false;
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.optJSONObject(index);
            if (task != null && taskKey(task).equals(key)) {
                exists = true;
                break;
            }
        }
        if (!exists) return false;
        return queueCompletion(context, taskId, day);
    }

    static synchronized boolean queueCompletion(Context context, String taskId, String day) {
        if (!isTaskId(taskId) || !isDay(day)) return false;
        String key = taskId + ":" + day;
        JSONArray pending = pending(context);
        for (int index = 0; index < pending.length(); index++) {
            JSONObject action = pending.optJSONObject(index);
            if (action != null && !"add".equals(action.optString("type")) && taskKey(action).equals(key)) return true;
        }
        try {
            JSONObject action = new JSONObject();
            action.put("token", UUID.randomUUID().toString());
            action.put("taskId", taskId);
            action.put("day", day);
            action.put("at", System.currentTimeMillis());
            pending.put(action);
            return storage(context).edit().putString("pending", pending.toString()).commit();
        } catch (JSONException error) {
            return false;
        }
    }

    static synchronized boolean acknowledge(Context context, JSONArray tokens) {
        Set<String> processed = new HashSet<>();
        for (int index = 0; index < tokens.length(); index++) processed.add(tokens.optString(index));
        JSONArray pending = pending(context);
        JSONArray remaining = new JSONArray();
        Set<String> keysToRemove = new HashSet<>();
        for (int index = 0; index < pending.length(); index++) {
            JSONObject action = pending.optJSONObject(index);
            if (action == null) continue;
            if (processed.contains(action.optString("token"))) keysToRemove.add(taskKey(action));
            else remaining.put(action);
        }
        if (keysToRemove.isEmpty()) return true;
        JSONArray tasks = tasks(context);
        JSONArray visible = new JSONArray();
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.optJSONObject(index);
            if (task != null && !keysToRemove.contains(taskKey(task))) visible.put(task);
        }
        return storage(context).edit().putString("pending", remaining.toString()).putString("tasks", visible.toString()).commit();
    }
}
