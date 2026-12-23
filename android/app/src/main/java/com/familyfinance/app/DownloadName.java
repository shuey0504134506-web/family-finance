package com.familyfinance.app;

final class DownloadName {
    private DownloadName() {}

    static boolean invalid(String name) {
        return name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.contains("..");
    }
}
