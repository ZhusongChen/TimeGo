package com.timego.planner;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.TextView;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetQuickEntry.Entry;
import java.util.List;

public class WidgetDayActivity extends Activity {
    private Day day;
    private EditText input;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String date = getIntent().getStringExtra(TimeGOTasksWidget.DAY);
        if (!WidgetStore.isDay(date) || date.isEmpty()) {
            finish();
            return;
        }
        day = Day.parse(date);
        if ("add".equals(getIntent().getStringExtra(TimeGOTasksWidget.ROUTE)) ||
            (savedInstanceState != null && savedInstanceState.containsKey("title"))) {
            showEditor(savedInstanceState == null ? "" : savedInstanceState.getString("title", ""));
        } else {
            showAgenda();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (input != null) outState.putString("title", input.getText().toString());
    }

    private void showAgenda() {
        List<String> tasks = TimeGOTasksWidget.events(this, day, day).get(day);
        AlertDialog.Builder builder = new AlertDialog.Builder(this).setTitle(day.toString());
        if (tasks == null || tasks.isEmpty()) builder.setMessage(R.string.widget_empty);
        else builder.setItems(tasks.toArray(new String[0]), null);
        AlertDialog dialog = builder.setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.widget_add, null).create();
        dialog.setOnDismissListener(ignored -> finish());
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            dialog.setOnDismissListener(null);
            dialog.dismiss();
            showEditor("");
        });
    }

    private void showEditor(String title) {
        Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(R.layout.timego_widget_entry);
        dialog.setCanceledOnTouchOutside(true);
        dialog.setOnDismissListener(ignored -> finish());
        input = dialog.findViewById(R.id.timego_widget_entry_title);
        TextView schedule = dialog.findViewById(R.id.timego_widget_entry_schedule);
        input.setText(title);
        input.setSelection(title.length());
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence value, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence value, int start, int before, int count) {
                showSchedule(schedule);
            }
            @Override public void afterTextChanged(Editable value) {}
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
            if (entry.title.isEmpty()) input.setError(getString(R.string.widget_title_required));
            else if (entry.title.codePointCount(0, entry.title.length()) > 160) input.setError(getString(R.string.widget_title_limit));
            else if (!WidgetStore.add(this, entry.title, entry.day.toString(), entry.time)) input.setError(getString(R.string.widget_save_failed));
            else {
                TimeGOTasksWidget.refresh(this);
                dialog.dismiss();
            }
        });
    }

    private Entry showSchedule(TextView schedule) {
        try {
            Entry entry = WidgetQuickEntry.parse(input.getText().toString(), Day.today(), day);
            schedule.setText(entry.time.isEmpty() ? getString(R.string.widget_entry_all_day, entry.day)
                : getString(R.string.widget_entry_timed, entry.day, entry.time));
            return entry;
        } catch (WidgetQuickEntry.InvalidDate error) {
            schedule.setText(R.string.widget_date_invalid);
        } catch (WidgetQuickEntry.InvalidTime error) {
            schedule.setText(R.string.widget_time_invalid);
        }
        return null;
    }
}
