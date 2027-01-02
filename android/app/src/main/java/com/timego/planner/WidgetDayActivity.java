package com.timego.planner;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.text.Editable;
import android.text.Spanned;
import android.text.TextWatcher;
import android.text.style.BackgroundColorSpan;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetQuickEntry.Entry;
import com.timego.planner.WidgetQuickEntry.Range;
import com.timego.planner.WidgetTasks.Task;
import java.util.Collections;
import java.util.List;

public class WidgetDayActivity extends Activity {
    private static final class ScheduleHighlight extends BackgroundColorSpan {
        ScheduleHighlight(int color) { super(color); }
    }

    private Day day;
    private EditText input;
    private EditText description;
    private String detailId;
    private LunarCalendar lunarCalendar;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String date = getIntent().getStringExtra(TimeGOTasksWidget.DAY);
        if (!WidgetStore.isDay(date) || date.isEmpty()) {
            finish();
            return;
        }
        day = Day.parse(date);
        lunarCalendar = LunarCalendar.load(this);
        if ("add".equals(getIntent().getStringExtra(TimeGOTasksWidget.ROUTE)) ||
            (savedInstanceState != null && savedInstanceState.containsKey("title"))) {
            showEditor(savedInstanceState == null ? "" : savedInstanceState.getString("title", ""),
                savedInstanceState == null ? "" : savedInstanceState.getString("body", ""));
        } else {
            String taskId = savedInstanceState == null ? getIntent().getStringExtra(TimeGOTasksWidget.TASK_ID)
                : savedInstanceState.getString("detailId");
            if (WidgetStore.isTaskId(taskId)) {
                for (Task task : tasksForDay()) {
                    if (task.id.equals(taskId)) {
                        showTask(task);
                        return;
                    }
                }
            }
            showAgenda();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (input != null) {
            outState.putString("title", input.getText().toString());
            outState.putString("body", description.getText().toString());
        }
        outState.putString("detailId", detailId);
    }

    private List<Task> tasksForDay() {
        return WidgetTasks.between(this, day, day, lunarCalendar).getOrDefault(day, Collections.emptyList());
    }

    private void showAgenda() {
        detailId = null;
        View content = getLayoutInflater().inflate(R.layout.timego_widget_agenda, null);
        LunarCalendar.Observance observance = lunarCalendar.observance(day);
        TextView calendarNote = content.findViewById(R.id.timego_widget_agenda_observance);
        String label = observance.label();
        if (observance.rest) label = label.isEmpty() ? getString(R.string.widget_rest_day) : label + " · " + getString(R.string.widget_rest_day);
        calendarNote.setText(label);
        calendarNote.setVisibility(label.isEmpty() ? View.GONE : View.VISIBLE);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(day.toString()).setView(content)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.widget_add, null).create();
        dialog.setOnDismissListener(ignored -> finish());
        populateAgenda(dialog, content);
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            dialog.setOnDismissListener(null);
            dialog.dismiss();
            showEditor("", "");
        });
    }

    private void populateAgenda(AlertDialog dialog, View content) {
        List<Task> tasks = tasksForDay();
        LinearLayout list = content.findViewById(R.id.timego_widget_agenda_list);
        list.removeAllViews();
        content.findViewById(R.id.timego_widget_agenda_empty).setVisibility(tasks.isEmpty() ? View.VISIBLE : View.GONE);
        for (Task task : tasks) {
            View row = getLayoutInflater().inflate(R.layout.timego_widget_agenda_item, list, false);
            TextView title = row.findViewById(R.id.timego_widget_agenda_title);
            title.setText(task.title);
            TextView time = row.findViewById(R.id.timego_widget_agenda_time);
            time.setText(task.time);
            time.setVisibility(task.time.isEmpty() ? View.GONE : View.VISIBLE);
            row.findViewById(R.id.timego_widget_agenda_open).setOnClickListener(view -> {
                dialog.setOnDismissListener(null);
                dialog.dismiss();
                showTask(task);
            });
            CheckBox check = row.findViewById(R.id.timego_widget_agenda_check);
            check.setContentDescription(getString(R.string.widget_finish, task.title));
            check.setOnClickListener(view -> {
                boolean stillVisible = tasksForDay().stream().anyMatch(entry ->
                    entry.id.equals(task.id) && entry.occurrenceDay.equals(task.occurrenceDay));
                if (stillVisible) {
                    if (!WidgetStore.queueCompletion(this, task.id, task.occurrenceDay)) {
                        check.setChecked(false);
                        Toast.makeText(this, R.string.widget_save_failed, Toast.LENGTH_SHORT).show();
                        return;
                    }
                    TimeGOTasksWidget.refresh(this);
                    WidgetSyncActivity.request(this, false);
                    Toast.makeText(this, R.string.widget_completed, Toast.LENGTH_SHORT).show();
                }
                populateAgenda(dialog, content);
            });
            list.addView(row);
        }
    }

    private void showTask(Task task) {
        detailId = task.id;
        String schedule = scheduleLabel(day, task.time);
        String body = task.body.isEmpty() ? getString(R.string.widget_no_body) : task.body;
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(task.title).setMessage(schedule + "\n\n" + body)
            .setPositiveButton(android.R.string.ok, null)
            .setNeutralButton(R.string.widget_day_agenda, null).create();
        dialog.setOnDismissListener(ignored -> finish());
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> {
            dialog.setOnDismissListener(null);
            dialog.dismiss();
            showAgenda();
        });
    }

    private void showEditor(String title, String body) {
        Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(R.layout.timego_widget_entry);
        dialog.setCanceledOnTouchOutside(true);
        dialog.setOnDismissListener(ignored -> finish());
        input = dialog.findViewById(R.id.timego_widget_entry_title);
        description = dialog.findViewById(R.id.timego_widget_entry_body);
        TextView schedule = dialog.findViewById(R.id.timego_widget_entry_schedule);
        input.setText(title);
        input.setSelection(title.length());
        description.setText(body);
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence value, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence value, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable value) {
                showSchedule(schedule);
            }
        });
        showSchedule(schedule);

        Window window = dialog.getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setGravity(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setDimAmount(0.36f);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE
            | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        input.requestFocus();
        dialog.show();
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        int width = Math.min(metrics.widthPixels - Math.round(24 * metrics.density), Math.round(560 * metrics.density));
        window.setLayout(width, WindowManager.LayoutParams.WRAP_CONTENT);
        dialog.findViewById(R.id.timego_widget_entry_cancel).setOnClickListener(view -> dialog.dismiss());
        dialog.findViewById(R.id.timego_widget_entry_save).setOnClickListener(view -> {
            Entry entry = showSchedule(schedule);
            if (entry == null) return;
            String details = description.getText().toString().trim();
            if (entry.title.isEmpty()) input.setError(getString(R.string.widget_title_required));
            else if (entry.title.codePointCount(0, entry.title.length()) > 160) input.setError(getString(R.string.widget_title_limit));
            else if (details.codePointCount(0, details.length()) > 30000) description.setError(getString(R.string.widget_body_limit));
            else if (!WidgetStore.add(this, entry.title, details, entry.day.toString(), entry.time, entry.repeat, entry.advanceMinutes)) input.setError(getString(R.string.widget_save_failed));
            else {
                TimeGOTasksWidget.refresh(this);
                WidgetSyncActivity.request(this, false);
                dialog.dismiss();
            }
        });
    }

    private Entry showSchedule(TextView schedule) {
        Editable title = input.getText();
        for (ScheduleHighlight highlight : title.getSpans(0, title.length(), ScheduleHighlight.class)) title.removeSpan(highlight);
        try {
            Entry entry = WidgetQuickEntry.parse(title.toString(), Day.today(), day, lunarCalendar);
            int color = getColor(R.color.widget_schedule_highlight);
            for (Range range : entry.recognized) {
                title.setSpan(new ScheduleHighlight(color), range.start, range.end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            String label = scheduleLabel(entry.day, entry.time);
            String recurrence = repeatLabel(entry.repeat);
            if (!recurrence.isEmpty()) label = getString(R.string.widget_entry_repeating, label, recurrence);
            if (entry.advanceMinutes > 0) {
                int minutes = entry.advanceMinutes;
                String duration;
                if (minutes % 10080 == 0) duration = getString(R.string.widget_repeat_interval_weeks, minutes / 10080);
                else if (minutes % 1440 == 0) duration = getString(R.string.widget_repeat_interval_days, minutes / 1440);
                else if (minutes % 60 == 0) duration = getString(R.string.widget_interval_hours, minutes / 60);
                else duration = getString(R.string.widget_interval_minutes, minutes);
                label = getString(R.string.widget_entry_early, label, duration);
            }
            schedule.setText(label);
            return entry;
        } catch (WidgetQuickEntry.InvalidDate error) {
            schedule.setText(R.string.widget_date_invalid);
        } catch (WidgetQuickEntry.InvalidTime error) {
            schedule.setText(R.string.widget_time_invalid);
        }
        return null;
    }

    private String repeatLabel(String repeat) {
        switch (repeat) {
            case "daily": return getString(R.string.widget_repeat_daily);
            case "weekly": return getString(R.string.widget_repeat_weekly);
            case "workdays": return getString(R.string.widget_repeat_workdays);
            case "weekends": return getString(R.string.widget_repeat_weekends);
            case "monthly": return getString(R.string.widget_repeat_monthly);
            case "month-end": return getString(R.string.widget_repeat_month_end);
            case "yearly": return getString(R.string.widget_repeat_yearly);
            case "lunar-yearly": return getString(R.string.widget_repeat_lunar_yearly);
            default:
                String[] interval = repeat.split(":");
                if (interval.length != 2) return "";
                int count = Integer.parseInt(interval[1]);
                int unit = interval[0].equals("daily") ? R.string.widget_repeat_interval_days
                    : interval[0].equals("weekly") ? R.string.widget_repeat_interval_weeks : R.string.widget_repeat_interval_months;
                return getString(R.string.widget_repeat_interval, getString(unit, count));
        }
    }

    private String scheduleLabel(Day date, String time) {
        return time.isEmpty() ? getString(R.string.widget_entry_all_day, date)
            : getString(R.string.widget_entry_timed, date, time);
    }
}
