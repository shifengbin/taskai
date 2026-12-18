package com.taskai.remote.cpolar

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** 把 cpolar 会话 Cookie 保存在应用私有 SharedPreferences 中。 */
class SharedPreferencesCpolarSessionStore(private val prefs: SharedPreferences) : CpolarSessionStorage {
    override fun save(email: String, cookies: List<PersistedCookie>) {
        val trimmed = email.trim()
        if (trimmed.isEmpty() || cookies.isEmpty()) {
            clear()
            return
        }
        val json = JSONObject()
            .put(KEY_EMAIL, trimmed)
            .put(KEY_COOKIES, JSONArray().apply {
                cookies.forEach { cookie ->
                    put(JSONObject().put(KEY_URL, cookie.url).put(KEY_SET_COOKIE, cookie.setCookie))
                }
            })
        prefs.edit().putString(KEY_SESSION, json.toString()).apply()
    }

    override fun load(): SavedCpolarSession? {
        val raw = prefs.getString(KEY_SESSION, null) ?: return null
        return try {
            val json = JSONObject(raw)
            val email = json.optString(KEY_EMAIL).trim()
            val cookieArray = json.optJSONArray(KEY_COOKIES) ?: JSONArray()
            val cookies = buildList {
                for (index in 0 until cookieArray.length()) {
                    val item = cookieArray.optJSONObject(index) ?: continue
                    val url = item.optString(KEY_URL).trim()
                    val setCookie = item.optString(KEY_SET_COOKIE)
                    if (url.isNotEmpty() && setCookie.isNotEmpty()) {
                        add(PersistedCookie(url, setCookie))
                    }
                }
            }
            if (email.isEmpty() || cookies.isEmpty()) {
                clear()
                null
            } else {
                SavedCpolarSession(email, cookies)
            }
        } catch (_: Exception) {
            clear()
            null
        }
    }

    override fun clear() {
        prefs.edit().remove(KEY_SESSION).apply()
    }

    companion object {
        private const val KEY_SESSION = "cpolar.session"
        private const val KEY_EMAIL = "email"
        private const val KEY_COOKIES = "cookies"
        private const val KEY_URL = "url"
        private const val KEY_SET_COOKIE = "setCookie"
    }
}
