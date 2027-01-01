package com.timego.planner;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.lang.ref.WeakReference;

public class WidgetSyncActivity extends BridgeActivity {
    private static WeakReference<WidgetSyncActivity> active = new WeakReference<>(null);
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finishSync(getString(R.string.widget_sync_timeout));
    private boolean showResult;
    private boolean repeatRequested;

    static void request(Activity source, boolean manual) {
        WidgetSyncActivity current = active.get();
        if (current != null && !current.isFinishing()) {
            current.repeatRequested = true;
            current.showResult |= manual;
        } else {
            source.startActivity(new Intent(source, WidgetSyncActivity.class)
                .putExtra("manual", manual).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
        }
        if (manual) Toast.makeText(source, R.string.widget_sync_running, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        showResult = getIntent().getBooleanExtra("manual", false);
        config = new CapConfig.Builder(this).setStartPath("/widget-sync.html").setInitialFocus(false).create();
        registerPlugin(TimeGODavPlugin.class);
        registerPlugin(TimeGOWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        active = new WeakReference<>(this);

        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setGravity(Gravity.TOP | Gravity.START);
        window.setLayout(1, 1);
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        if (getBridge() == null) {
            finishSync(getString(R.string.widget_sync_failed));
            return;
        }
        getBridge().getWebView().setBackgroundColor(Color.TRANSPARENT);
        handler.postDelayed(timeout, 180_000);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        if (getIntent() != intent) {
            repeatRequested = true;
            showResult |= intent.getBooleanExtra("manual", false);
            setIntent(intent);
        }
        super.onNewIntent(intent);
    }

    void syncFinished(PluginCall call) {
        runOnUiThread(() -> {
            if (isFinishing()) {
                call.resolve();
                return;
            }
            JSObject result = new JSObject();
            result.put("again", repeatRequested);
            call.resolve(result);
            if (repeatRequested) {
                repeatRequested = false;
                handler.removeCallbacks(timeout);
                handler.postDelayed(timeout, 180_000);
            } else {
                finishSync(call.getString("message", getString(R.string.widget_sync_failed)));
            }
        });
    }

    private void finishSync(String message) {
        if (showResult) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        finish();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(timeout);
        if (active.get() == this) active.clear();
        super.onDestroy();
    }
}
