package com.gastroerp.posmovil

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorDetailText: TextView

    private val prefsName = "gastroerp_movil_prefs"
    private val keyServerUrl = "server_base_url"
    private val defaultServerUrl = "http://192.168.18.200:5180"

    private var lastBackPressedMs: Long = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Mantener pantalla encendida en mozos y barra KDS
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        rootLayout = FrameLayout(this)
        rootLayout.setBackgroundColor(Color.parseColor("#020617"))

        webView = WebView(this)
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.userAgentString = "${settings.userAgentString} GastroPOSAndroid/1.0"

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(GastroAndroidBridge(), "GastroAndroidBridge")
        webView.setDownloadListener { url, _, _, _, _ ->
            openUrlInSystemBrowser(url)
        }
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val desc = error?.description?.toString() ?: "No se pudo conectar"
                    runOnUiThread { showErrorOverlay(desc) }
                }
            }
        }

        errorOverlay = buildErrorOverlay()
        errorOverlay.visibility = View.GONE

        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootLayout.addView(
            errorOverlay,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        setContentView(rootLayout)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressedMs < 2000) {
                    finish()
                } else {
                    lastBackPressedMs = now
                    Toast.makeText(
                        this@MainActivity,
                        "Toca Atrás otra vez para salir",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })

        val savedUrl = getSavedServerUrl()
        if (savedUrl.isNullOrBlank()) {
            showServerConfigDialog(initialSetup = true)
        } else {
            loadPosUrl(savedUrl)
        }
    }

    private fun buildErrorOverlay(): LinearLayout {
        val density = resources.displayMetrics.density
        val pad = (24 * density).toInt()

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(pad, pad, pad, pad)
        }

        val title = TextView(this).apply {
            text = "Sin conexión con GastroERP"
            textSize = 22f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }

        val subtitle = TextView(this).apply {
            text = "Verifica que tu celular esté en el mismo Wi-Fi que la PC principal y que el servidor esté iniciado."
            textSize = 14f
            setTextColor(Color.parseColor("#CBD5E1"))
            gravity = Gravity.CENTER
            setPadding(0, (10 * density).toInt(), 0, (12 * density).toInt())
        }

        errorDetailText = TextView(this).apply {
            textSize = 12f
            setTextColor(Color.parseColor("#FDA4AF"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, (20 * density).toInt())
        }

        val btnRetry = Button(this).apply {
            text = "Reintentar Conexión"
            setBackgroundColor(Color.parseColor("#EA580C"))
            setTextColor(Color.WHITE)
            setAllCaps(false)
            setOnClickListener {
                loadPosUrl(getSavedServerUrl() ?: defaultServerUrl)
            }
        }

        val spacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(1, (12 * density).toInt())
        }

        val btnConfig = Button(this).apply {
            text = "Cambiar IP del Servidor"
            setBackgroundColor(Color.parseColor("#1E293B"))
            setTextColor(Color.WHITE)
            setAllCaps(false)
            setOnClickListener {
                showServerConfigDialog(initialSetup = false)
            }
        }

        container.addView(title)
        container.addView(subtitle)
        container.addView(errorDetailText)
        container.addView(
            btnRetry,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (52 * density).toInt()
            )
        )
        container.addView(spacer)
        container.addView(
            btnConfig,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (52 * density).toInt()
            )
        )
        return container
    }

    private fun showErrorOverlay(reason: String) {
        val currentBase = getSavedServerUrl() ?: defaultServerUrl
        errorDetailText.text = "Servidor: $currentBase\nDetalle: $reason"
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideErrorOverlay() {
        errorOverlay.visibility = View.GONE
    }

    private fun getSavedServerUrl(): String? {
        val prefs = getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        return prefs.getString(keyServerUrl, null)
    }

    private fun saveServerUrl(url: String) {
        val normalized = normalizeBaseUrl(url)
        getSharedPreferences(prefsName, Context.MODE_PRIVATE)
            .edit()
            .putString(keyServerUrl, normalized)
            .apply()
    }

    private fun normalizeBaseUrl(raw: String): String {
        var clean = raw.trim().removeSuffix("/")
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
            clean = "http://$clean"
        }
        return clean.removeSuffix("/movil").removeSuffix("/")
    }

    private fun loadPosUrl(baseUrl: String) {
        hideErrorOverlay()
        val normalized = normalizeBaseUrl(baseUrl)
        webView.loadUrl("$normalized/movil")
    }

    private fun showServerConfigDialog(initialSetup: Boolean) {
        val density = resources.displayMetrics.density
        val pad = (18 * density).toInt()
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, (10 * density).toInt(), pad, (4 * density).toInt())
        }

        val helper = TextView(this).apply {
            text = "Ingresa la IP local y puerto de tu PC (en modo desarrollo usa :5180; en servidor compilado usa :3080):"
            textSize = 13f
            setPadding(0, 0, 0, (10 * density).toInt())
        }

        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setText(getSavedServerUrl() ?: defaultServerUrl)
            hint = "http://192.168.18.200:5180"
        }

        val statusView = TextView(this).apply {
            textSize = 12f
            setPadding(0, (8 * density).toInt(), 0, (4 * density).toInt())
            visibility = View.GONE
        }

        layout.addView(helper)
        layout.addView(input)
        layout.addView(statusView)

        val dialog = AlertDialog.Builder(this)
            .setTitle("Servidor GastroERP (Wi-Fi)")
            .setView(layout)
            .setCancelable(!initialSetup)
            .setPositiveButton("Guardar y Conectar", null)
            .setNeutralButton("Probar conexión", null)
            .apply {
                if (!initialSetup) {
                    setNegativeButton("Cancelar", null)
                }
            }
            .create()

        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
                val candidate = normalizeBaseUrl(input.text.toString())
                statusView.visibility = View.VISIBLE
                statusView.setTextColor(Color.parseColor("#0284C7"))
                statusView.text = "Probando $candidate/api/vault/status ..."

                thread {
                    try {
                        val conn = URL("$candidate/api/vault/status").openConnection() as HttpURLConnection
                        conn.connectTimeout = 3500
                        conn.readTimeout = 3500
                        val code = conn.responseCode
                        conn.disconnect()
                        runOnUiThread {
                            if (code in 200..299) {
                                statusView.setTextColor(Color.parseColor("#16A34A"))
                                statusView.text = "✓ Conexión exitosa (HTTP $code)"
                            } else {
                                statusView.setTextColor(Color.parseColor("#DC2626"))
                                statusView.text = "El servidor respondió HTTP $code"
                            }
                        }
                    } catch (ex: Exception) {
                        runOnUiThread {
                            statusView.setTextColor(Color.parseColor("#DC2626"))
                            statusView.text = "Error: ${ex.message ?: "No alcanzable"}"
                        }
                    }
                }
            }

            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val candidate = normalizeBaseUrl(input.text.toString())
                saveServerUrl(candidate)
                dialog.dismiss()
                loadPosUrl(candidate)
            }
        }

        dialog.show()
    }

    private fun openUrlInSystemBrowser(rawUrl: String?) {
        val trimmed = rawUrl?.trim().orEmpty()
        if (!trimmed.startsWith("https://", ignoreCase = true) &&
            !trimmed.startsWith("http://", ignoreCase = true)
        ) {
            return
        }
        runOnUiThread {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)))
            } catch (_: Exception) {
                Toast.makeText(
                    this@MainActivity,
                    "No hay una app disponible para abrir el documento.",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    inner class GastroAndroidBridge {
        @JavascriptInterface
        fun openServerSettings() {
            runOnUiThread { showServerConfigDialog(initialSetup = false) }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            openUrlInSystemBrowser(url)
        }

        private fun sanitizePdfFileName(fileName: String?): String {
            val baseSanitized = (fileName ?: "Comprobante.pdf")
                .trim()
                .replace(Regex("[^A-Za-z0-9_.-]"), "_")
                .ifEmpty { "Comprobante.pdf" }
            return if (baseSanitized.endsWith(".pdf", ignoreCase = true)) {
                baseSanitized
            } else {
                "$baseSanitized.pdf"
            }
        }

        private fun launchSharePdfFile(outFile: File, safeFileName: String) {
            val uri = FileProvider.getUriForFile(
                this@MainActivity,
                "$packageName.fileprovider",
                outFile
            )
            runOnUiThread {
                try {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "application/pdf"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, safeFileName)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(shareIntent, "Compartir PDF"))
                } catch (_: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "No se encontró una aplicación para compartir.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        @JavascriptInterface
        fun sharePdfUrl(rawUrl: String, fileName: String?) {
            val trimmed = rawUrl.trim()
            if (!trimmed.startsWith("https://", ignoreCase = true) &&
                !trimmed.startsWith("http://", ignoreCase = true)
            ) {
                return
            }

            val safeFileName = sanitizePdfFileName(fileName)
            runOnUiThread {
                Toast.makeText(
                    this@MainActivity,
                    "Preparando PDF para compartir...",
                    Toast.LENGTH_SHORT
                ).show()
            }

            thread {
                try {
                    val conn = URL(trimmed).openConnection() as HttpURLConnection
                    conn.connectTimeout = 10000
                    conn.readTimeout = 15000
                    conn.instanceFollowRedirects = true
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        conn.disconnect()
                        throw IllegalStateException("HTTP $code")
                    }

                    val shareDir = File(cacheDir, "shared_pdfs").apply { mkdirs() }
                    val outFile = File(shareDir, safeFileName)
                    conn.inputStream.use { input ->
                        FileOutputStream(outFile).use { output ->
                            input.copyTo(output)
                        }
                    }
                    conn.disconnect()
                    launchSharePdfFile(outFile, safeFileName)
                } catch (ex: Exception) {
                    runOnUiThread {
                        Toast.makeText(
                            this@MainActivity,
                            "Error al preparar PDF: ${ex.message ?: "Sin conexión"}",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            }
        }

        @JavascriptInterface
        fun sharePdfBase64(base64Pdf: String, fileName: String?) {
            val clean = base64Pdf.substringAfter("base64,", base64Pdf).trim()
            if (clean.isEmpty()) return
            val safeFileName = sanitizePdfFileName(fileName)

            thread {
                try {
                    val pdfBytes = Base64.decode(clean, Base64.DEFAULT)
                    val shareDir = File(cacheDir, "shared_pdfs").apply { mkdirs() }
                    val outFile = File(shareDir, safeFileName)
                    FileOutputStream(outFile).use { output ->
                        output.write(pdfBytes)
                    }
                    launchSharePdfFile(outFile, safeFileName)
                } catch (ex: Exception) {
                    runOnUiThread {
                        Toast.makeText(
                            this@MainActivity,
                            "Error al compartir ticket PDF: ${ex.message ?: "Error"}",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            }
        }

        @JavascriptInterface
        fun printCurrentPage(jobName: String?) {
            val safeJob = jobName?.trim()?.takeIf { it.isNotEmpty() } ?: "GastroERP_Comprobante"
            runOnUiThread {
                try {
                    val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager
                    if (printManager == null) {
                        Toast.makeText(
                            this@MainActivity,
                            "Servicio de impresión no disponible.",
                            Toast.LENGTH_SHORT
                        ).show()
                        return@runOnUiThread
                    }
                    val adapter = webView.createPrintDocumentAdapter(safeJob)
                    printManager.print(safeJob, adapter, PrintAttributes.Builder().build())
                } catch (_: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "No se pudo iniciar la impresión.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        @JavascriptInterface
        fun vibrate(ms: Long) {
            val duration = ms.coerceIn(20L, 1000L)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                    vm?.defaultVibrator?.vibrate(
                        VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE)
                    )
                } else {
                    @Suppress("DEPRECATION")
                    val vib = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                    vib?.vibrate(
                        VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE)
                    )
                }
            } catch (_: Exception) {
                // Ignorar si el dispositivo no soporta vibración
            }
        }

        @JavascriptInterface
        fun getServerUrl(): String {
            return getSavedServerUrl() ?: defaultServerUrl
        }
    }
}
