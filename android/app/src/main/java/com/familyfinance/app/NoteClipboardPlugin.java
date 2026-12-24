package com.familyfinance.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.PersistableBundle;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "NoteClipboard")
public class NoteClipboardPlugin extends Plugin {
    @PluginMethod
    public void copy(PluginCall call) {
        Context context = getContext();
        try {
            String text = call.getString("text", "");
            JSArray images = call.getArray("images", new JSArray());
            if (images.length() > 30 || text.length() > 200000) throw new IllegalArgumentException();
            String[] types = images.length() == 0 ? new String[]{"text/plain"} : new String[]{"text/plain", "image/jpeg"};
            ClipData clip = new ClipData("Family Finance", types, new ClipData.Item(text));
            File dir = new File(context.getCacheDir(), "clipboard");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException();
            File[] old = dir.listFiles();
            if (old != null) for (File file : old) {
                if (file.lastModified() < System.currentTimeMillis() - 3600000L) file.delete();
            }
            for (int i = 0; i < images.length(); i++) {
                String value = images.getString(i);
                String prefix = "data:image/jpeg;base64,";
                if (!value.startsWith(prefix) || value.length() > 2000000) throw new IllegalArgumentException();
                File file = File.createTempFile("screen-", ".jpg", dir);
                try (FileOutputStream stream = new FileOutputStream(file)) {
                    stream.write(Base64.decode(value.substring(prefix.length()), Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
                clip.addItem(new ClipData.Item(uri));
            }
            if (Build.VERSION.SDK_INT >= 24) {
                PersistableBundle extras = new PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                clip.getDescription().setExtras(extras);
            }
            ClipboardManager manager = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
            manager.setPrimaryClip(clip);
            call.resolve();
        } catch (Exception error) {
            call.reject("Clipboard unavailable");
        }
    }
}
