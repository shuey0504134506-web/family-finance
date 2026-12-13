package com.familyfinance.app;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Narrow, synthetic transaction grammar. No arbitrary message or merchant is returned. */
final class BankLabAlert {
    static final String CHANNEL = "ff.bank.fixture.v1";
    static final int ID = 61704;
    static final String SAMPLE = "עסקה בכרטיס בסך 85.90 ₪ בחנות לדוגמה";
    private static final Pattern PURCHASE = Pattern.compile(
        "עסקה בכרטיס בסך ([1-9][0-9]{0,3})[.]([0-9]{2}) ₪ בחנות לדוגמה");

    static boolean eligible(String own, String source, String expected, String tag, int id) {
        return own != null && own.equals(source) && expected != null && !expected.isEmpty()
            && expected.equals(tag) && id == ID;
    }

    static int amount(CharSequence body) {
        if (body == null || body.length() > 96) return -1;
        Matcher match = PURCHASE.matcher(body);
        if (!match.matches()) return -1;
        return Integer.parseInt(match.group(1)) * 100 + Integer.parseInt(match.group(2));
    }
}
