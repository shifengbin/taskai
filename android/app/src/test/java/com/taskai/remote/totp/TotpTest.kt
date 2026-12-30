package com.taskai.remote.totp

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class TotpTest {
    private val rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

    private fun decode(secret: String): ByteArray = requireNotNull(decodeTotpSecret(secret))

    @Test
    fun decodesBase32Secret() {
        assertArrayEquals("12345678901234567890".toByteArray(), decode(rfcSecret))
    }

    @Test
    fun decodesLowercasePaddedAndWhitespaceSecret() {
        assertArrayEquals(decode("MFRGG"), decode("mfrgg==="))
        assertArrayEquals(decode("JBSWY3DPEHPK3PXP"), decode(" jbsw y3dp ehpk 3pxp "))
    }

    @Test
    fun rejectsInvalidBase32Secret() {
        assertNull(decodeTotpSecret(""))
        assertNull(decodeTotpSecret("   "))
        assertNull(decodeTotpSecret("===="))
        assertNull(decodeTotpSecret("INVALID1"))
        assertNull(decodeTotpSecret("0189"))
    }

    @Test
    fun matchesRfc6238Sha1Vectors() {
        val secret = decode(rfcSecret)
        val cases = listOf(
            59L to "287082",
            1111111109L to "081804",
            1111111111L to "050471",
            1234567890L to "005924",
            2000000000L to "279037",
            20000000000L to "353130",
        )
        for ((epochSeconds, expected) in cases) {
            assertEquals("epoch=$epochSeconds", expected, totpCodeAt(secret, epochSeconds))
        }
    }

    @Test
    fun computesTimetep() {
        assertEquals(0L, totpStepAt(0))
        assertEquals(1L, totpStepAt(59))
        assertEquals(2L, totpStepAt(60))
        assertEquals("287082", totpCodeAtStep(decode(rfcSecret), 1))
    }

    @Test
    fun avoidsConfirmStepOnLogin() {
        assertEquals(101L, loginTOTPStep(nowStep = 100, confirmStep = 100))
        assertEquals(101L, loginTOTPStep(nowStep = 101, confirmStep = 100))
        assertEquals(100L, loginTOTPStep(nowStep = 100, confirmStep = null))
    }

    @Test
    fun parsesStandardOtpauthUri() {
        val binding = parseTotpBindingInput(
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&issuer=TaskAI&algorithm=SHA1&digits=6&period=30",
        )
        assertEquals(TotpBinding(secret = rfcSecret, account = "TaskAI:admin"), binding)
    }

    @Test
    fun parsesUriWithDefaultParameters() {
        val binding = parseTotpBindingInput("otpauth://totp/TaskAI%3Aadmin?secret=jbswy3dpehpk3pxp")
        assertEquals(TotpBinding(secret = "JBSWY3DPEHPK3PXP", account = "TaskAI:admin"), binding)
    }

    @Test
    fun parsesRawManualSecret() {
        assertEquals(TotpBinding(secret = "JBSWY3DPEHPK3PXP"), parseTotpBindingInput(" jbsw y3dp ehpk 3pxp "))
    }

    @Test
    fun rejectsUnsupportedInputs() {
        val invalidInputs = listOf(
            "",
            "   ",
            "https://example.com/?secret=$rfcSecret",
            "otpauth://hotp/TaskAI:admin?secret=$rfcSecret",
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&algorithm=SHA256",
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&digits=8",
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&digits=abc",
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&period=60",
            "otpauth://totp/TaskAI:admin?secret=$rfcSecret&period=abc",
            "otpauth://totp/TaskAI:admin?issuer=TaskAI",
            "otpauth://totp/TaskAI:admin?secret=INVALID1",
            "INVALID1",
        )
        for (input in invalidInputs) {
            assertThrows("input=$input", IllegalArgumentException::class.java) {
                parseTotpBindingInput(input)
            }
        }
    }
}
