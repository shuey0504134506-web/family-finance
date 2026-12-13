package com.familyfinance.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.UUID;
import java.util.function.IntConsumer;

// Single foreground request, main thread only. Never enumerate other notifications.
public final class BankLabListener extends NotificationListenerService {
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static String tag;
    private static IntConsumer callback;
    private static NotificationManager manager;

    static void start(NotificationManager nm, Notification notice, IntConsumer result) {
        if (callback != null) { result.accept(-1); return; }
        String request = UUID.randomUUID().toString();
        tag = request;
        callback = result;
        manager = nm;
        MAIN.postDelayed(() -> { if (request.equals(tag)) finish(-1); }, 5000);
        try { nm.notify(request, BankLabAlert.ID, notice); }
        catch (RuntimeException ignored) { finish(-1); }
    }

    static void finish(int amount) {
        if (callback == null) return;
        IntConsumer result = callback;
        String oldTag = tag;
        NotificationManager nm = manager;
        tag = null;
        callback = null;
        manager = null;
        try { nm.cancel(oldTag, BankLabAlert.ID); } catch (RuntimeException ignored) {}
        result.accept(amount);
    }

    @Override public void onNotificationPosted(StatusBarNotification event) {
        if (Build.VERSION.SDK_INT < 31 || callback == null || event == null) return;
        if (!BankLabAlert.eligible(getPackageName(), event.getPackageName(), tag, event.getTag(), event.getId())) return;
        if (!manager.isNotificationListenerAccessGranted(new ComponentName(this, BankLabListener.class))) {
            finish(-1); return;
        }
        Notification n = event.getNotification();
        if (n == null || !BankLabAlert.CHANNEL.equals(n.getChannelId()) || n.extras == null) return;
        int amount = BankLabAlert.amount(n.extras.getCharSequence(Notification.EXTRA_TEXT));
        finish(amount == 8590 ? amount : -1);
    }

    @Override public void onListenerDisconnected() { finish(-1); }
}
