package com.taskai.remote.cpolar

/** cpolar 相关异常的基类。 */
open class CpolarException(message: String, cause: Throwable? = null) : Exception(message, cause)

/** 登录失败（凭据错误、页面改版等）。 */
class CpolarLoginException(message: String, cause: Throwable? = null) : CpolarException(message, cause)

/** 登录会话失效，需要重新登录。 */
class CpolarSessionExpiredException(cause: Throwable? = null) : CpolarException("cpolar 登录已过期，请重新登录", cause)

/** 网络请求失败。 */
class CpolarNetworkException(message: String, cause: Throwable? = null) : CpolarException(message, cause)

/** 页面解析失败。 */
class CpolarParseException(message: String, cause: Throwable? = null) : CpolarException(message, cause)
