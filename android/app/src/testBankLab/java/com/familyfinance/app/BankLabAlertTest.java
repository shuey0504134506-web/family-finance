package com.familyfinance.app;

import org.junit.Test;
import static org.junit.Assert.*;

public final class BankLabAlertTest {
    @Test public void requiresOwnPackageAndSingleUseRequest() {
        assertTrue(BankLabAlert.eligible("app","app","nonce","nonce",BankLabAlert.ID));
        assertFalse(BankLabAlert.eligible("app","app.other","nonce","nonce",BankLabAlert.ID));
        assertFalse(BankLabAlert.eligible("app","app",null,null,BankLabAlert.ID));
        assertFalse(BankLabAlert.eligible("app","app","nonce","old",BankLabAlert.ID));
        assertFalse(BankLabAlert.eligible("app","app","nonce","nonce",1));
    }
    @Test public void acceptsExactFixtureWithIntegerAgorot() {
        assertEquals(8590,BankLabAlert.amount(BankLabAlert.SAMPLE));
        assertEquals(101,BankLabAlert.amount("עסקה בכרטיס בסך 1.01 ₪ בחנות לדוגמה"));
    }
    @Test public void rejectsOtherMessagesAndExtraContent() {
        assertEquals(-1,BankLabAlert.amount(null));
        for(String text : new String[]{"", "קוד אימות", "זיכוי בסך 85.90 ₪", "עסקה נדחתה",
                "אישור: " + BankLabAlert.SAMPLE, BankLabAlert.SAMPLE + " 123456",
                BankLabAlert.SAMPLE + "\n", BankLabAlert.SAMPLE.replace("85.90","85.901"),
                BankLabAlert.SAMPLE.replace("85.90","-85.90"), BankLabAlert.SAMPLE.repeat(8)}) {
            assertEquals(-1,BankLabAlert.amount(text));
        }
    }
}
