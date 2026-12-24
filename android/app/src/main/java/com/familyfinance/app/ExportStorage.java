package com.familyfinance.app;

import android.content.Context;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

final class ExportStorage {
    private ExportStorage() {}

    private static final String FOLDER = "ניהול כספים";

    static String save(Context context, String name, String mime, byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            name = saveWithMediaStore(context.getContentResolver(), name, mime, bytes);
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER);
            if (!dir.exists() && !dir.mkdirs()) {
                return null;
            }
            try (OutputStream out = new FileOutputStream(new File(dir, name))) {
                out.write(bytes);
            }
        }
        return "Download/" + FOLDER + "/" + name;
    }

    private static String saveWithMediaStore(ContentResolver resolver, String name, String mime, byte[] bytes) throws Exception {
        Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String relative = Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER;
        // Never delete a previous export before the new one is durably written.
        // MediaStore assigns a different display name if one already exists.
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relative);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(collection, values);
        if (uri == null) throw new Exception("insert-failed");
        try {
            android.os.ParcelFileDescriptor fd = resolver.openFileDescriptor(uri, "w");
            if (fd == null) throw new Exception("no-stream");
            try (FileOutputStream out = new android.os.ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
                out.write(bytes);
                out.getFD().sync();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(uri, done, null, null) != 1) throw new Exception("publish-failed");
            try (android.database.Cursor cursor = resolver.query(uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
            }
            return name;
        } catch (Exception failure) {
            try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
            throw failure;
        }
    }
}
