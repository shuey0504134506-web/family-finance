package com.familyfinance.app;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;

/**
 * שמירת קובץ ישר לתיקיית ההורדות של הטלפון (Download/ניהול כספים), בלי חלון שיתוף ובלי הרשאות.
 * קובץ חדש נשמר בלי למחוק עותק קודם.
 */
@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "");
        String data = call.getString("data", "");
        String mime = call.getString("mime", "application/octet-stream");
        boolean base64 = Boolean.TRUE.equals(call.getBoolean("base64", false));
        if (DownloadName.invalid(name)) {
            call.reject("bad-name");
            return;
        }
        final byte[] bytes;
        try {
            bytes = base64 ? Base64.decode(data, Base64.DEFAULT) : data.getBytes(StandardCharsets.UTF_8);
        } catch (Exception e) {
            call.reject("bad-data");
            return;
        }
        try {
            String path = ExportStorage.save(getContext(), name, mime, bytes);
            if (path == null) {
                call.reject("no-folder");
                return;
            }
            JSObject result = new JSObject();
            result.put("path", path);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("save-failed");
        }
    }
}
