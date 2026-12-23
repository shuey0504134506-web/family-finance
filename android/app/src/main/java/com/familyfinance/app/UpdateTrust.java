package com.familyfinance.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;
import java.util.Arrays;
import java.util.HashSet;

final class UpdateTrust {
    private UpdateTrust() {}

    @SuppressWarnings("deprecation")
    static boolean isTrustedUpdate(Context ctx, File file) {
        PackageManager manager = ctx.getPackageManager();
        boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P;
        int flags = modern ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        try {
            PackageInfo candidate = manager.getPackageArchiveInfo(file.getAbsolutePath(), flags);
            if (candidate == null || !ctx.getPackageName().equals(candidate.packageName)) return false;

            PackageInfo installed = manager.getPackageInfo(ctx.getPackageName(), flags);
            long candidateVersion = modern ? candidate.getLongVersionCode() : candidate.versionCode;
            long installedVersion = modern ? installed.getLongVersionCode() : installed.versionCode;
            if (candidateVersion <= installedVersion) return false;
            if (modern && (candidate.signingInfo == null || installed.signingInfo == null)) return false;

            Signature[] candidateSigners = modern ? candidate.signingInfo.getApkContentsSigners() : candidate.signatures;
            Signature[] installedSigners = modern ? installed.signingInfo.getApkContentsSigners() : installed.signatures;
            return candidateSigners != null && candidateSigners.length > 0 && installedSigners != null
                && new HashSet<>(Arrays.asList(candidateSigners)).equals(new HashSet<>(Arrays.asList(installedSigners)));
        } catch (PackageManager.NameNotFoundException | RuntimeException e) {
            return false;
        }
    }
}
