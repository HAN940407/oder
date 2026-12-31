package tw.mosun.booking

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    companion object {
        private const val START_URL = "https://mosuntop.tw/manasystem/login.php"
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 預設開啟防休眠，適合櫃檯平板常駐
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        webView = WebView(this)
        setContentView(webView)

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(true)
        settings.builtInZoomControls = true
        settings.displayZoomControls = false
        settings.javaScriptCanOpenWindowsAutomatically = true

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        webView.webChromeClient = WebChromeClient()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                return false
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
                enablePinchZoom(view)
                if (url != null) {
                    if (url.contains("Booking_list.php", ignoreCase = true)) {
                        injectBookingBookUi(view)
                    } else if (url.contains("Booking_edit.php", ignoreCase = true)) {
                        injectBookingEditUi(view)
                    }
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    val failUrl = request.url.toString()
                    val html = """
                        <!DOCTYPE html>
                        <html lang="zh-TW">
                        <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
                        <body style="font-family:sans-serif;background:#f4f4f3;color:#191919;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
                          <div style="background:#ffffff;border:1px solid #dbdbdb;border-radius:16px;padding:28px;text-align:center;max-width:340px;">
                            <div style="font-size:36px;margin-bottom:8px;">📶</div>
                            <h2 style="margin:0 0 8px;font-size:18px;">網路連線暫時中斷</h2>
                            <p style="margin:0 0 18px;font-size:14px;color:#57534e;">請確認平板 Wi-Fi 後點下方按鈕重新載入</p>
                            <button onclick="location.href='$failUrl'" style="background:#988344;color:#fff;border:none;border-radius:10px;padding:12px 24px;font-size:15px;font-weight:700;">重新連線</button>
                          </div>
                        </body>
                        </html>
                    """.trimIndent()
                    view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", failUrl)
                }
            }
        }

        // 支援「匯出 Excel」等檔案下載（自動帶入登入 Cookie）
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url))
                val cookies = CookieManager.getInstance().getCookie(url)
                if (!cookies.isNullOrEmpty()) {
                    request.addRequestHeader("Cookie", cookies)
                }
                request.addRequestHeader("User-Agent", userAgent)
                request.setMimeType(mimeType)
                val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                request.setTitle(filename)
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(this, "開始下載：$filename", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                Toast.makeText(this, "下載失敗：${e.message}", Toast.LENGTH_SHORT).show()
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(START_URL)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    private fun enablePinchZoom(view: WebView) {
        val js = """
            (function() {
                var content = 'width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes';
                var meta = document.querySelector('meta[name="viewport"]');
                if (meta) {
                    meta.setAttribute('content', content);
                } else if (document.head) {
                    meta = document.createElement('meta');
                    meta.name = 'viewport';
                    meta.content = content;
                    document.head.appendChild(meta);
                }
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
    }

    private fun injectBookingBookUi(view: WebView) {
        try {
            val css = assets.open("mosun_inject.css").bufferedReader().use { it.readText() }
            val js = assets.open("mosun_inject.js").bufferedReader().use { it.readText() }
            val cssJson = JSONObject.quote(css)

            val bootstrap = """
                (function() {
                    if (document.getElementById('ms-mode-fab')) return;
                    if (!document.getElementById('ms-tablet-style')) {
                        var s = document.createElement('style');
                        s.id = 'ms-tablet-style';
                        s.textContent = $cssJson;
                        document.head.appendChild(s);
                    }
                    $js
                })();
            """.trimIndent()

            view.evaluateJavascript(bootstrap, null)
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    private fun injectBookingEditUi(view: WebView) {
        try {
            val css = assets.open("mosun_edit_inject.css").bufferedReader().use { it.readText() }
            val js = assets.open("mosun_edit_inject.js").bufferedReader().use { it.readText() }
            val cssJson = JSONObject.quote(css)

            val bootstrap = """
                (function() {
                    if (document.getElementById('ms-edit-fab')) return;
                    if (!document.getElementById('ms-edit-style')) {
                        var s = document.createElement('style');
                        s.id = 'ms-edit-style';
                        s.textContent = $cssJson;
                        document.head.appendChild(s);
                    }
                    $js
                })();
            """.trimIndent()

            view.evaluateJavascript(bootstrap, null)
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun printPage() {
            runOnUiThread {
                val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
                val jobName = "墨賞訂位本"
                val printAdapter = webView.createPrintDocumentAdapter(jobName)
                val attrs = PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                printManager.print(jobName, printAdapter, attrs)
            }
        }

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean) {
            runOnUiThread {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun reloadPage() {
            runOnUiThread {
                webView.reload()
            }
        }

        @JavascriptInterface
        fun vibrateNewBooking() {
            runOnUiThread {
                try {
                    val pattern = longArrayOf(0, 140, 90, 180)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                        vm?.defaultVibrator?.vibrate(VibrationEffect.createWaveform(pattern, -1))
                    } else {
                        @Suppress("DEPRECATION")
                        val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            v?.vibrate(VibrationEffect.createWaveform(pattern, -1))
                        } else {
                            @Suppress("DEPRECATION")
                            v?.vibrate(pattern, -1)
                        }
                    }
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                try {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    cm?.setPrimaryClip(ClipData.newPlainText("mosun", text))
                } catch (_: Exception) {
                }
            }
        }
    }
}
