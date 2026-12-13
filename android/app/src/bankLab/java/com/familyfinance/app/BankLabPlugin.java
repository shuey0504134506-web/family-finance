package com.familyfinance.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Debug builds only. Permissions must be separately granted in system settings. */
@CapacitorPlugin(name = "BankLab")
public final class BankLabPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());

    @PluginMethod public void test(PluginCall call) {
        main.post(() -> {
            if (Build.VERSION.SDK_INT < 31 || !Boolean.TRUE.equals(call.getBoolean("confirmed"))
                || !getBridge().getWebView().hasWindowFocus()) { call.reject("not-active"); return; }
            Uri uri = Uri.parse(String.valueOf(getBridge().getWebView().getUrl()));
            if (!"https".equals(uri.getScheme()) || !"localhost".equals(uri.getHost())
                || !("/offline/".equals(uri.getPath()) || "/offline/index.html".equals(uri.getPath()))) {
                call.reject("not-local"); return;
            }
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            if (!nm.areNotificationsEnabled() || !nm.isNotificationListenerAccessGranted(
                    new ComponentName(getContext(), BankLabListener.class))) {
                call.reject("permission-required"); return;
            }
            NotificationChannel channel = new NotificationChannel(BankLabAlert.CHANNEL,
                    "Family Finance test", NotificationManager.IMPORTANCE_LOW);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            nm.createNotificationChannel(channel);
            Notification notice = new Notification.Builder(getContext(), BankLabAlert.CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle("Family Finance · DEMO")
                    .setContentText(BankLabAlert.SAMPLE)
                    .setVisibility(Notification.VISIBILITY_SECRET)
                    .setTimeoutAfter(5000).build();
            BankLabListener.start(nm, notice, amount -> {
                if (amount < 0) { call.reject("test-incomplete"); return; }
                JSObject data = new JSObject();
                data.put("amountAgorot", amount);
                call.resolve(data);
            });
        });
    }
    @PluginMethod public void cancel(PluginCall call) {
        main.post(() -> { BankLabListener.finish(-1); call.resolve(); });
    }
    @Override protected void handleOnPause() { BankLabListener.finish(-1); }
    @Override protected void handleOnDestroy() { BankLabListener.finish(-1); }
}
