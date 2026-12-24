package com.taskai.remote.net

import com.taskai.remote.CredentialStorage
import com.taskai.remote.SecretCipher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

class SessionStoreTest {
    private class MapStorage : CredentialStorage {
        val values = mutableMapOf<String, String>()
        override fun get(key: String): String? = values[key]
        override fun put(key: String, value: String?) {
            if (value == null) values.remove(key) else values[key] = value
        }
    }

    private class PrefixCipher : SecretCipher {
        override fun encrypt(plainText: String): String =
            "enc:" + Base64.getEncoder().encodeToString(plainText.toByteArray(Charsets.UTF_8))

        override fun decrypt(encoded: String): String? {
            if (!encoded.startsWith("enc:")) return null
            return runCatching {
                String(Base64.getDecoder().decode(encoded.removePrefix("enc:")), Charsets.UTF_8)
            }.getOrNull()
        }
    }

    @Test
    fun saveEncryptsCookieAndLoadReturnsPlainValue() {
        val storage = MapStorage()
        val store = SessionStore(storage, PrefixCipher())
        store.saveCookie("taskai_remote_session=secret-token")
        val raw = storage.values.values.single()
        assertFalse(raw.contains("secret-token"))
        assertTrue(raw.startsWith("enc:"))
        assertEquals("taskai_remote_session=secret-token", store.loadCookie())
    }

    @Test
    fun saveBlankOrClearRemovesStoredCookie() {
        val storage = MapStorage()
        val store = SessionStore(storage, PrefixCipher())
        store.saveCookie("taskai_remote_session=token")
        store.saveCookie("")
        assertNull(store.loadCookie())
        assertTrue(storage.values.isEmpty())

        store.saveCookie("taskai_remote_session=token2")
        store.clear()
        assertNull(store.loadCookie())
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun corruptedCiphertextIsClearedOnLoad() {
        val storage = MapStorage()
        val store = SessionStore(storage, PrefixCipher())
        storage.put("remote.session.cookie", "not-encrypted")
        assertNull(store.loadCookie())
        assertTrue(storage.values.isEmpty())
    }

    @Test
    fun memoryStorageBasics() {
        val storage = MemorySessionCookieStorage()
        assertNull(storage.loadCookie())
        storage.saveCookie("cookie=1")
        assertEquals("cookie=1", storage.loadCookie())
        storage.clear()
        assertNull(storage.loadCookie())
    }
}
