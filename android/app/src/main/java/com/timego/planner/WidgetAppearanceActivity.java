package com.timego.planner;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.os.Bundle;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

public class WidgetAppearanceActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!TimeGOTasksWidget.owns(this, id)) {
            finish();
            return;
        }

        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout content = new LinearLayout(this);
        content.setPadding(padding, padding / 2, padding, 0);
        content.setOrientation(LinearLayout.VERTICAL);
        TextView label = new TextView(this);
        SeekBar slider = new SeekBar(this);
        slider.setMax(100);
        slider.setProgress(100 - WidgetStore.opacity(this, id));
        label.setText(getString(R.string.widget_transparency, slider.getProgress()));
        slider.setContentDescription(label.getText());
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onStartTrackingTouch(SeekBar bar) {}
            @Override public void onStopTrackingTouch(SeekBar bar) {}
            @Override public void onProgressChanged(SeekBar bar, int value, boolean fromUser) {
                label.setText(getString(R.string.widget_transparency, value));
                slider.setContentDescription(label.getText());
            }
        });
        content.addView(label);
        content.addView(slider);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(R.string.widget_appearance).setView(content)
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(R.string.widget_sync, null)
            .setPositiveButton(android.R.string.ok, (source, which) -> {
                if (!TimeGOTasksWidget.owns(this, id)) return;
                WidgetStore.setOpacity(this, id, 100 - slider.getProgress());
                TimeGOTasksWidget.update(this, AppWidgetManager.getInstance(this), id);
            })
            .setOnDismissListener(source -> finish()).show();
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> WidgetSyncActivity.request(this, true));
    }
}
