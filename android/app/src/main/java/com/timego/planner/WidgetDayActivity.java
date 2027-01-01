package com.timego.planner;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.EditText;
import com.timego.planner.WidgetCalendar.Day;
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
        input = new EditText(this);
        input.setSingleLine();
        input.setHint(R.string.widget_task_title);
        input.setText(title);
        input.setSelection(title.length());
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(R.string.widget_add).setMessage(day.toString()).setView(input)
            .setNegativeButton(android.R.string.cancel, null).setPositiveButton(R.string.widget_save, null)
            .setOnDismissListener(ignored -> finish()).create();
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        input.requestFocus();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String value = input.getText().toString().trim();
            if (value.isEmpty()) input.setError(getString(R.string.widget_title_required));
            else if (value.codePointCount(0, value.length()) > 160) input.setError(getString(R.string.widget_title_limit));
            else if (!WidgetStore.add(this, value, day.toString())) input.setError(getString(R.string.widget_save_failed));
            else {
                TimeGOTasksWidget.refresh(this);
                dialog.dismiss();
            }
        });
    }
}
