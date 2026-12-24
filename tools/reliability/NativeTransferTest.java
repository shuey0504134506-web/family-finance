package com.familyfinance.app;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public final class NativeTransferTest {
    private static void check(boolean result) {
        if (!result) throw new AssertionError();
    }

    public static void main(String[] args) throws Exception {
        String release = "https://github.com/shuey0504134506-web/family-finance/releases/download/"
                + "android-v2.0.0/family-finance-2.0.0.apk";
        check(UpdateTransfer.allows(release));
        check(!UpdateTransfer.allows(release.replace("github.com", "github.com.invalid")));
        check(!UpdateTransfer.allows(release.replace("https:", "http:")));
        check(!UpdateTransfer.allows(release + "?token=demo"));
        check(!UpdateTransfer.allows(null));
        for (String name : new String[]{null, "", "..", "a..b", "a/b", "a\\b"}) {
            check(DownloadName.invalid(name));
        }
        check(!DownloadName.invalid("גיבוי 1.json"));
        long min = 5L * 1024 * 1024;
        check(!UpdateTransfer.complete(min - 1, -1));
        check(UpdateTransfer.complete(min, min));
        check(UpdateTransfer.complete(min, -1));
        check(!UpdateTransfer.complete(min, min + 1));
        check(!UpdateTransfer.complete(min + 1, min));

        byte[] bytes = new byte[8 * 1024 * 1024];
        Arrays.fill(bytes, (byte) 7);
        List<Integer> progress = new ArrayList<>();
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        UpdateTransfer.copy(new ByteArrayInputStream(bytes), output, bytes.length, progress::add);
        check(Arrays.equals(bytes, output.toByteArray()));
        check(progress.size() == 101);
        for (int i = 0; i <= 100; i++) check(progress.get(i) == i);
        progress.clear();
        output.reset();
        UpdateTransfer.copy(new ByteArrayInputStream(bytes), output, -1, progress::add);
        check(progress.isEmpty() && Arrays.equals(bytes, output.toByteArray()));
        System.out.println("Native download, progress and filename checks passed");
    }
}
