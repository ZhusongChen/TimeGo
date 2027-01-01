package com.timego.planner;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.timego.planner.WidgetCalendar.Day;
import org.json.JSONObject;

@CapacitorPlugin(name = "TimeGOWidget")
public class TimeGOWidgetPlugin extends Plugin {
    @PluginMethod
    public void publish(PluginCall call) {
        JSObject calendar = call.getObject("calendar");
        if (calendar == null || calendar.optJSONArray("tasks") == null || calendar.optJSONArray("completed") == null) {
            call.reject("小组件任务列表无效。");
            return;
        }
        org.json.JSONArray tasks = calendar.optJSONArray("tasks");
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.optJSONObject(index);
            if (task == null || !WidgetStore.isTaskId(task.optString("taskId"))
                || !isCalendarDay(task.optString("start")) || !isCalendarDay(task.optString("end"))
                || task.optString("title").length() > 320) {
                call.reject("小组件任务格式无效。");
                return;
            }
        }
        if (WidgetStore.publish(getContext(), calendar)) TimeGOTasksWidget.refresh(getContext());
        call.resolve();
    }

    private static boolean isCalendarDay(String value) {
        if (value == null || value.isEmpty() || !WidgetStore.isDay(value)) return false;
        try { return Day.parse(value).year > 0; }
        catch (IllegalArgumentException error) { return false; }
    }

    @PluginMethod
    public void syncFinished(PluginCall call) {
        if (getActivity() instanceof WidgetSyncActivity) {
            ((WidgetSyncActivity) getActivity()).syncFinished(call);
        } else {
            call.reject("当前页面没有小组件同步请求。");
        }
    }

    @PluginMethod
    public void pending(PluginCall call) {
        JSObject result = new JSObject();
        result.put("actions", WidgetStore.pending(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        JSArray tokens = call.getArray("tokens");
        if (tokens != null) {
            if (!WidgetStore.acknowledge(getContext(), tokens)) {
                call.reject("无法保存小组件状态。");
                return;
            }
            TimeGOTasksWidget.refresh(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void launch(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Intent intent = getActivity().getIntent();
            JSObject result = new JSObject();
            if (intent != null) {
                String route = intent.getStringExtra(TimeGOTasksWidget.ROUTE);
                String taskId = intent.getStringExtra(TimeGOTasksWidget.TASK_ID);
                String day = intent.getStringExtra(TimeGOTasksWidget.DAY);
                if ("add".equals(route) || "list".equals(route) || ("calendar".equals(route) && isCalendarDay(day))
                    || ("task".equals(route) && WidgetStore.isTaskId(taskId) && WidgetStore.isDay(day))) {
                    result.put("route", route);
                    result.put("taskId", taskId);
                    result.put("day", isCalendarDay(day) ? day : "");
                }
                intent.removeExtra(TimeGOTasksWidget.ROUTE);
                intent.removeExtra(TimeGOTasksWidget.TASK_ID);
                intent.removeExtra(TimeGOTasksWidget.DAY);
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void pin(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean requested = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
                if (manager.isRequestPinAppWidgetSupported()) {
                    try {
                        requested = manager.requestPinAppWidget(new ComponentName(getContext(), TimeGOTasksWidget.class), null, null);
                    } catch (IllegalStateException ignored) {
                        // The launcher can reject requests made while the activity loses foreground focus.
                    }
                }
            }
            JSObject result = new JSObject();
            result.put("requested", requested);
            call.resolve(result);
        });
    }

    @Override
    protected void handleOnResume() {
        notifyListeners("widgetActivation", new JSObject());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        notifyListeners("widgetActivation", new JSObject());
    }
}
