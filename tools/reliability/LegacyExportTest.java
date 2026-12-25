package com.familyfinance.app;

import java.nio.file.Files;
import java.util.Arrays;

public class LegacyExportTest {
    public static void main(String[] args) throws Exception {
        var folder = Files.createTempDirectory("exports");
        var backup = folder.resolve("backup.json");
        Files.write(backup, new byte[]{1});
        var next = LegacyExport.save(folder.toFile(), "backup.json", new byte[]{2, 3});
        if (!Arrays.equals(Files.readAllBytes(backup), new byte[]{1}) ||
            !Arrays.equals(Files.readAllBytes(folder.resolve(next)), new byte[]{2, 3})) throw new AssertionError();
        Files.delete(folder.resolve(next));
        Files.delete(backup);
        Files.delete(folder);
    }
}
