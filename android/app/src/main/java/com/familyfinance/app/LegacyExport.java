package com.familyfinance.app;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

final class LegacyExport {
    private LegacyExport() {}

    static String save(File dir, String name, byte[] bytes) throws IOException {
        if (!name.equals(new File(name).getName()) || name.isEmpty()) throw new IOException("Invalid filename");
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        File target = new File(dir, name);
        for (int n = 1; !target.createNewFile(); n++) {
            if (n > 10000) throw new IOException("Too many exports");
            target = new File(dir, base + " (" + n + ")" + ext);
        }
        boolean saved = false;
        try {
            try (FileOutputStream out = new FileOutputStream(target)) {
                out.write(bytes);
                out.getFD().sync();
            }
            if (target.length() != bytes.length) throw new IOException("Incomplete export");
            saved = true;
            return target.getName();
        } finally {
            if (!saved) target.delete();
        }
    }
}
