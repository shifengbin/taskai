package com.taskai.remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CredentialStoreTest {
    private class FakeCipher : SecretCipher {
        override fun encrypt(plainText: String) = "enc:" + plainText.reversed()

        override fun decrypt(encoded: String): String? =
            if (encoded.startsWith("enc:")) encoded.removePrefix("enc:").reversed() else null
    }

    private class FailingCipher : SecretCipher {
        override fun encrypt(plainText: String): String = throw IllegalStateException("boom")

        override fun decrypt(encoded: String): String? = null
    }

    private class MemoryStorage : CredentialStorage {
        val values = mutableMapOf<String, String>()

        override fun get(key: String): String? = values[key]

        override fun put(key: String, value: String?) {
            if (value == null) values.remove(key) else values[key] = value
        }
    }

    private fun store(storage: MemoryStorage = MemoryStorage(), cipher: SecretCipher = FakeCipher()) =
        CredentialStore(storage, cipher)

    @Test
    fun savesAndLoadsCpolarCredentialsEncrypted() {
        val storage = MemoryStorage()
        val store = store(storage)
        assertTrue(store.saveCpolarCredentials("  user@example.com ", "cpolar-pass"))
        assertEquals(CpolarCredentials("user@example.com", "cpolar-pass"), store.loadCpolarCredentials())
        assertTrue(storage.values.values.none { it.contains("cpolar-pass") })
    }

    @Test
    fun invalidCpolarCiphertextClearsStoredRecord() {
        val storage = MemoryStorage()
        val store = store(storage)
        assertTrue(store.saveCpolarCredentials("user@example.com", "cpolar-pass"))
        storage.values.replaceAll { _, value -> "broken" }
        assertNull(store.loadCpolarCredentials())
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun savesLoadsAndClearsAdminPassword() {
        val storage = MemoryStorage()
        val store = store(storage)
        assertTrue(store.saveAdminPassword("admin-pass"))
        assertEquals("admin-pass", store.loadAdminPassword())
        assertTrue(storage.values.values.none { it.contains("admin-pass") })
        store.clearAdminPassword()
        assertNull(store.loadAdminPassword())
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun invalidAdminCiphertextClearsStoredRecord() {
        val storage = MemoryStorage()
        val store = store(storage)
        assertTrue(store.saveAdminPassword("admin-pass"))
        storage.values.replaceAll { _, value -> "broken" }
        assertNull(store.loadAdminPassword())
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun encryptFailureDoesNotStorePlaintext() {
        val storage = MemoryStorage()
        val store = store(storage, FailingCipher())
        assertFalse(store.saveAdminPassword("admin-pass"))
        assertFalse(store.saveCpolarCredentials("user@example.com", "cpolar-pass"))
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun rejectsBlankCredentials() {
        val storage = MemoryStorage()
        val store = store(storage)
        assertFalse(store.saveCpolarCredentials(" ", "pass"))
        assertFalse(store.saveCpolarCredentials("user@example.com", ""))
        assertFalse(store.saveAdminPassword(""))
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun validatesTrustedCredentialOrigin() {
        assertTrue(isTrustedCredentialOrigin("https://taskai.example.com", "https://taskai.example.com"))
        assertFalse(isTrustedCredentialOrigin("", "https://taskai.example.com"))
        assertFalse(isTrustedCredentialOrigin("https://taskai.example.com", "https://evil.example.com"))
        assertFalse(isTrustedCredentialOrigin("https://taskai.example.com", ""))
    }

    @Test
    fun normalizesDefaultPortsInOrigins() {
        assertEquals("https://taskai.example.com", normalizeWebOrigin("https", "taskai.example.com", 443))
        assertEquals("https://taskai.example.com", normalizeWebOrigin("HTTPS", "TaskAI.Example.com", -1))
        assertEquals("https://taskai.example.com:8443", normalizeWebOrigin("https", "taskai.example.com", 8443))
        assertEquals("http://localhost", normalizeWebOrigin("http", "localhost", 80))
        assertEquals("http://localhost:8080", normalizeWebOrigin("http", "localhost", 8080))
        assertEquals("", normalizeWebOrigin("https", null, 443))
    }

    @Test
    fun treatsDefaultPortOriginAsSameTrustedOrigin() {
        assertTrue(isTrustedCredentialOrigin("https://taskai.example.com:443", "https://taskai.example.com"))
        assertTrue(isTrustedCredentialOrigin("https://taskai.example.com", "https://taskai.example.com:443"))
        assertFalse(isTrustedCredentialOrigin("https://taskai.example.com:8443", "https://taskai.example.com"))
    }

    @Test
    fun autoLoginRequiresNoSessionCredentialsAndNoPreviousAttempt() {
        assertTrue(shouldAutoLoginCpolar(hasRestoredSession = false, hasCredentials = true, attempted = false))
        assertFalse(shouldAutoLoginCpolar(hasRestoredSession = true, hasCredentials = true, attempted = false))
        assertFalse(shouldAutoLoginCpolar(hasRestoredSession = false, hasCredentials = false, attempted = false))
        assertFalse(shouldAutoLoginCpolar(hasRestoredSession = false, hasCredentials = true, attempted = true))
    }
}
