package com.familyfinance.app;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.regex.Pattern;

final class UpdateTransfer {
    private UpdateTransfer() {}

    private static final Pattern ALLOWED = Pattern.compile(
        "^https://github\\.com/shuey0504134506-web/family-finance/releases/download/android-v[0-9.]+/family-finance-[0-9.]+\\.apk$"
    );
    private static final long MIN_SIZE = 5L * 1024 * 1024;

    static boolean allows(String url) {
        return url != null && ALLOWED.matcher(url).matches();
    }

    static boolean complete(long actual, long expected) {
        return actual >= MIN_SIZE && (expected <= 0 || actual == expected);
    }

    interface Progress {
        void report(int percent);
    }

    static void copy(InputStream in, OutputStream out, long total, Progress progress) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long done = 0;
        int lastPercent = -1;
        int n;
        while ((n = in.read(buffer)) > 0) {
            out.write(buffer, 0, n);
            done += n;
            if (total <= 0) continue;
            int percent = (int) (done * 100 / total);
            if (percent != lastPercent) {
                lastPercent = percent;
                progress.report(percent);
            }
        }
    }
}
