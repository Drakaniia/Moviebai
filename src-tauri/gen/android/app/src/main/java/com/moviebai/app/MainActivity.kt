package com.moviebai.app

import android.Manifest
import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.ByteBuffer
import org.json.JSONObject

class MainActivity : TauriActivity() {
  @Volatile
  private var immersiveRequested = false

  @Volatile
  private var adblockEnabled = true

  private var appWebView: WebView? = null
  private var customViewCallback: WebChromeClient.CustomViewCallback? = null

  private val fullscreenBackCallback = object : OnBackPressedCallback(false) {
    override fun handleOnBackPressed() {
      val cb = customViewCallback
      if (cb != null) {
        customViewCallback = null
        immersiveRequested = false
        applySystemBars(false)
        syncFullscreenBackEnabled()
        cb.onCustomViewHidden()
        return
      }
      if (immersiveRequested) {
        immersiveRequested = false
        applySystemBars(false)
        syncFullscreenBackEnabled()
        appWebView?.evaluateJavascript(
          "if (document.fullscreenElement) { document.exitFullscreen().catch(function(){}); } document.body.classList.remove('is-video-fullscreen'); window.dispatchEvent(new Event('moviebai:exit-fullscreen'));",
          null
        )
        return
      }
      syncFullscreenBackEnabled()
    }
  }

  private fun syncFullscreenBackEnabled() {
    fullscreenBackCallback.isEnabled = customViewCallback != null || immersiveRequested
  }

  private inner class AndroidBridge(private val webView: WebView) {
    /** Lets the web app switch to its D-pad TV layout on Android TV / Google TV / Fire TV. */
    @JavascriptInterface
    fun isTv(): Boolean =
      BuildConfig.TV_BUILD ||
        (getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION

    @JavascriptInterface
    fun setImmersive(enabled: Boolean) {
      immersiveRequested = enabled
      runOnUiThread {
        applySystemBars(enabled)
        syncFullscreenBackEnabled()
      }
    }

    @JavascriptInterface
    fun setAdblockEnabled(enabled: Boolean) {
      adblockEnabled = enabled
      runOnUiThread {
        webView.settings.javaScriptCanOpenWindowsAutomatically = !enabled
      }
    }

    /** Keeps downloads running in the background with a progress notification while count > 0. */
    @JavascriptInterface
    fun downloadsActive(count: Int, title: String, percent: Int) {
      DownloadService.update(this@MainActivity, count, title, percent)
      if (count > 0) runOnUiThread { requestNotificationPermission() }
    }

    /** Converts a finished HLS/DASH download (.ts or video + separate audio) to .mp4, then reports back. */
    @JavascriptInterface
    fun remuxToMp4(key: String, input: String) {
      Thread {
        val error = try {
          val src = File(input)
          val output = File(src.parentFile, "${src.nameWithoutExtension}.mp4")
          val audio = File(src.parentFile, "${src.nameWithoutExtension}.audio.${src.extension}")
          remux(src, audio.takeIf { it.isFile }, output)
          null
        } catch (e: Exception) {
          e.message ?: e.javaClass.simpleName
        }
        val result = JSONObject().put("key", key).put("error", error ?: JSONObject.NULL)
        runOnUiThread {
          webView.evaluateJavascript("window.__moviebaiRemuxed && window.__moviebaiRemuxed($result)", null)
        }
      }.start()
    }
  }

  private var askedForNotifications = false

  // Android 13+ hides the download notification until the user allows notifications. Ask once per launch.
  private fun requestNotificationPermission() {
    if (askedForNotifications || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    askedForNotifications = true
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
      ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 21)
    }
  }

  private fun remux(input: File, audioInput: File?, output: File) {
    val temp = if (input.canonicalPath == output.canonicalPath) {
      File(output.parentFile, "${output.nameWithoutExtension}.mp4.part")
    } else {
      output
    }
    val extractor = MediaExtractor()
    val audioExtractor = audioInput?.let { MediaExtractor() }
    var muxer: MediaMuxer? = null
    try {
      extractor.setDataSource(input.absolutePath)
      muxer = MediaMuxer(temp.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      val tracks = HashMap<Int, Int>()
      var hasAudio = false
      for (i in 0 until extractor.trackCount) {
        val mime = extractor.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
        val keep = mime.startsWith("video/") || (audioExtractor == null && mime.startsWith("audio/"))
        if (keep) {
          if (mime.startsWith("audio/")) hasAudio = true
          extractor.selectTrack(i)
          tracks[i] = muxer.addTrack(extractor.getTrackFormat(i))
        }
      }
      var audioTrackIdx = -1
      var audioMuxTrack = -1
      if (audioExtractor != null && audioInput != null) {
        audioExtractor.setDataSource(audioInput.absolutePath)
        for (i in 0 until audioExtractor.trackCount) {
          val mime = audioExtractor.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
          if (mime.startsWith("audio/")) {
            audioExtractor.selectTrack(i)
            audioTrackIdx = i
            audioMuxTrack = muxer.addTrack(audioExtractor.getTrackFormat(i))
            hasAudio = true
            break
          }
        }
      }
      if (tracks.isEmpty() && audioMuxTrack < 0) throw IllegalStateException("No audio or video tracks found")
      if (!hasAudio) throw IllegalStateException("No audio track found in stream")
      muxer.start()
      val buffer = ByteBuffer.allocate(4 * 1024 * 1024)
      val info = MediaCodec.BufferInfo()
      while (true) {
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) break
        info.set(0, size, extractor.sampleTime, extractor.sampleFlags and MediaCodec.BUFFER_FLAG_KEY_FRAME)
        muxer.writeSampleData(tracks.getValue(extractor.sampleTrackIndex), buffer, info)
        extractor.advance()
      }
      if (audioExtractor != null && audioMuxTrack >= 0) {
        while (true) {
          val size = audioExtractor.readSampleData(buffer, 0)
          if (size < 0) break
          if (audioExtractor.sampleTrackIndex == audioTrackIdx) {
            info.set(0, size, audioExtractor.sampleTime, audioExtractor.sampleFlags and MediaCodec.BUFFER_FLAG_KEY_FRAME)
            muxer.writeSampleData(audioMuxTrack, buffer, info)
          }
          audioExtractor.advance()
        }
      }
      muxer.stop()
      if (temp != output && !temp.renameTo(output)) {
        temp.copyTo(output, overwrite = true)
        temp.delete()
      }
    } catch (e: Exception) {
      temp.delete()
      throw e
    } finally {
      extractor.release()
      audioExtractor?.release()
      runCatching { muxer?.release() }
    }
  }

  /** Tells the web app about media the embedded players load, so Download can save the real stream. */
  private fun reportCapturedMedia(view: WebView, request: WebResourceRequest) {
    val uri = request.url
    if (uri.scheme != "http" && uri.scheme != "https") return
    if (uri.host in APP_HOSTS || isAdUrl(uri.toString())) return
    val path = uri.path.orEmpty().lowercase()
    val kind = when {
      path.endsWith(".m3u8") || uri.toString().lowercase().contains(".m3u8") -> "hls"
      path.endsWith(".mp4") || path.endsWith(".webm") || path.endsWith(".mkv") -> "file"
      path.endsWith(".vtt") || path.endsWith(".srt") -> "subtitle"
      else -> return
    }
    val headers = JSONObject()
    for ((name, value) in request.requestHeaders) {
      if (name.equals("Referer", true) || name.equals("Origin", true) || name.equals("User-Agent", true)) {
        headers.put(name, value)
      }
    }
    val media = JSONObject().put("url", uri.toString()).put("kind", kind).put("headers", headers)
    view.post {
      view.evaluateJavascript("window.__moviebaiCaptured && window.__moviebaiCaptured($media)", null)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    onBackPressedDispatcher.addCallback(this, fullscreenBackCallback)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    val bridge = AndroidBridge(webView)
    webView.addJavascriptInterface(bridge, "MoviebaiAndroid")
    webView.settings.javaScriptCanOpenWindowsAutomatically = !adblockEnabled
    webView.settings.setSupportMultipleWindows(true)
    if (bridge.isTv()) {
      webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
      webView.settings.mediaPlaybackRequiresUserGesture = false
      webView.settings.domStorageEnabled = true
      webView.settings.cacheMode = WebSettings.LOAD_DEFAULT
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        webView.settings.offscreenPreRaster = true
      }
    }
    installAdblockClients(webView)
    webView.post { installAdblockClients(webView) }
  }

  private fun installAdblockClients(webView: WebView) {
    val currentClient = WebViewCompat.getWebViewClient(webView)
    if (currentClient !is AdblockWebViewClient) {
      webView.webViewClient = AdblockWebViewClient(currentClient)
    }

    val currentChrome = WebViewCompat.getWebChromeClient(webView)
    if (currentChrome !is AdblockWebChromeClient) {
      webView.webChromeClient = AdblockWebChromeClient(currentChrome)
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (newConfig.orientation != Configuration.ORIENTATION_LANDSCAPE && immersiveRequested) {
      immersiveRequested = false
    }
    applySystemBars(immersiveRequested)
    syncFullscreenBackEnabled()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applySystemBars(immersiveRequested)
    }
  }

  private fun applySystemBars(immersive: Boolean) {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    if (immersive) {
      controller.systemBarsBehavior =
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      controller.hide(WindowInsetsCompat.Type.systemBars())
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars())
    }
  }

  private inner class AdblockWebViewClient(
    private val delegate: WebViewClient
  ) : WebViewClient() {

    override fun shouldInterceptRequest(
      view: WebView,
      request: WebResourceRequest
    ): WebResourceResponse? {
      reportCapturedMedia(view, request)
      if (adblockEnabled && !request.isForMainFrame) {
        val url = request.url.toString()
        if (isAdUrl(url)) {
          return blockedResponse(url)
        }
      }
      return delegate.shouldInterceptRequest(view, request)
    }

    override fun shouldOverrideUrlLoading(
      view: WebView,
      request: WebResourceRequest
    ): Boolean {
      if (adblockEnabled) {
        val uri = request.url
        val scheme = uri.scheme?.lowercase()
        if (scheme !in ALLOWED_SCHEMES) {
          return true
        }
        // Never allow embed clicks or scripts to redirect the main app WebView to an external site
        if (request.isForMainFrame && !isAppOrigin(uri)) {
          return true
        }
        if (isAdUrl(uri.toString())) {
          return true
        }
      }
      return delegate.shouldOverrideUrlLoading(view, request)
    }

    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
      delegate.onPageStarted(view, url, favicon)
    }

    override fun onPageFinished(view: WebView, url: String) {
      delegate.onPageFinished(view, url)
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
      delegate.doUpdateVisitedHistory(view, url, isReload)
    }

    override fun onReceivedError(
      view: WebView,
      request: WebResourceRequest,
      error: WebResourceError
    ) {
      delegate.onReceivedError(view, request, error)
    }

    override fun onReceivedHttpError(
      view: WebView,
      request: WebResourceRequest,
      errorResponse: WebResourceResponse
    ) {
      delegate.onReceivedHttpError(view, request, errorResponse)
    }

    override fun onReceivedSslError(
      view: WebView,
      handler: SslErrorHandler,
      error: SslError
    ) {
      delegate.onReceivedSslError(view, handler, error)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      return delegate.onRenderProcessGone(view, detail)
    }

    override fun onLoadResource(view: WebView, url: String) {
      delegate.onLoadResource(view, url)
    }

    override fun onPageCommitVisible(view: WebView, url: String) {
      delegate.onPageCommitVisible(view, url)
    }
  }

  private inner class AdblockWebChromeClient(
    private val delegate: WebChromeClient?
  ) : WebChromeClient() {

    override fun onCreateWindow(
      view: WebView?,
      isDialog: Boolean,
      isUserGesture: Boolean,
      resultMsg: Message?
    ): Boolean {
      if (adblockEnabled) {
        return false
      }
      return delegate?.onCreateWindow(view, isDialog, isUserGesture, resultMsg) ?: false
    }

    override fun onShowCustomView(view: View, callback: CustomViewCallback) {
      customViewCallback = callback
      syncFullscreenBackEnabled()
      delegate?.onShowCustomView(view, callback) ?: super.onShowCustomView(view, callback)
    }

    override fun onHideCustomView() {
      customViewCallback = null
      syncFullscreenBackEnabled()
      delegate?.onHideCustomView() ?: super.onHideCustomView()
    }

    override fun onPermissionRequest(request: PermissionRequest) {
      delegate?.onPermissionRequest(request) ?: super.onPermissionRequest(request)
    }

    override fun getDefaultVideoPoster(): Bitmap? {
      return delegate?.defaultVideoPoster ?: super.getDefaultVideoPoster()
    }

    override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
      if (adblockEnabled && !isAppOrigin(Uri.parse(url))) {
        result.cancel()
        return true
      }
      return delegate?.onJsAlert(view, url, message, result) ?: super.onJsAlert(view, url, message, result)
    }

    override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
      if (adblockEnabled && !isAppOrigin(Uri.parse(url))) {
        result.cancel()
        return true
      }
      return delegate?.onJsConfirm(view, url, message, result) ?: super.onJsConfirm(view, url, message, result)
    }

    override fun onJsPrompt(
      view: WebView,
      url: String,
      message: String,
      defaultValue: String,
      result: JsPromptResult
    ): Boolean {
      if (adblockEnabled && !isAppOrigin(Uri.parse(url))) {
        result.cancel()
        return true
      }
      return delegate?.onJsPrompt(view, url, message, defaultValue, result)
        ?: super.onJsPrompt(view, url, message, defaultValue, result)
    }

    override fun onGeolocationPermissionsShowPrompt(
      origin: String,
      callback: GeolocationPermissions.Callback
    ) {
      delegate?.onGeolocationPermissionsShowPrompt(origin, callback)
        ?: super.onGeolocationPermissionsShowPrompt(origin, callback)
    }

    override fun onShowFileChooser(
      webView: WebView,
      filePathCallback: ValueCallback<Array<Uri>>,
      fileChooserParams: FileChooserParams
    ): Boolean {
      return delegate?.onShowFileChooser(webView, filePathCallback, fileChooserParams)
        ?: super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
    }

    override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
      return delegate?.onConsoleMessage(consoleMessage) ?: super.onConsoleMessage(consoleMessage)
    }

    override fun onReceivedTitle(view: WebView, title: String) {
      delegate?.onReceivedTitle(view, title) ?: super.onReceivedTitle(view, title)
    }
  }

  private companion object {
    val ALLOWED_SCHEMES = setOf("http", "https", "tauri", "about", "blob", "data")
    val APP_HOSTS = setOf("tauri.localhost", "localhost", "127.0.0.1")
    val SAFE_HOSTS = setOf(
      "localhost",
      "127.0.0.1",
      "tauri.localhost",
      "api.themoviedb.org",
      "image.tmdb.org"
    )

    val AD_DOMAIN_SUFFIXES = arrayOf(
      "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagmanager.com",
      "google-analytics.com", "imasdk.googleapis.com", "dai.google.com", "adservice.google.com",
      "popads.net", "popcash.net", "propellerads.com", "propellerpops.com", "adsterra.com",
      "adsterratools.com", "exoclick.com", "juicyads.com", "trafficjunky.net", "clickadu.com",
      "hilltopads.net", "hilltopads.com", "monetag.com", "galaksion.com", "a-ads.com",
      "admaven.com", "ad-maven.com", "pushground.com", "richpush.co", "evadav.com",
      "onclkds.com", "onclickalgo.com", "onclickmax.com", "acscdn.com", "tsyndicate.com",
      "realsrv.com", "betteradsystem.com", "magsrv.com", "dtscout.com", "histats.com",
      "amung.us", "mc.yandex.ru", "adskeeper.com", "mgid.com", "taboola.com", "outbrain.com",
      "revcontent.com", "criteo.com", "pubmatic.com", "rubiconproject.com", "openx.net",
      "adnxs.com", "casalemedia.com", "smartadserver.com", "bidswitch.net", "spotxchange.com",
      "spotx.tv", "springserve.com", "innovid.com", "teads.tv", "scorecardresearch.com",
      "quantserve.com", "hotjar.com", "clarity.ms", "adsco.re", "adform.net",
      "adsafeprotected.com", "moatads.com", "doubleverify.com", "amazon-adsystem.com",
      "ads-twitter.com", "connect.facebook.net", "analytics.tiktok.com", "bat.bing.com",
      "exosrv.com", "adtng.com", "adspyglass.com", "adnium.com", "adcash.com",
      "coinzilla.com", "bitmedia.io", "onclickperformance.com", "pushame.com", "pushance.com",
      "notifpush.com", "zedo.com", "yieldmo.com", "indexww.com", "lijit.com", "sonobi.com",
      "sharethrough.com", "triplelift.com", "33across.com", "undertone.com", "kargo.com",
      "conversantmedia.com", "tremorhub.com", "rhythmone.com", "adsbynimbus.com",
      "adition.com", "adkernel.com", "ero-advertising.com", "trafficstars.com",
      "traffichunt.com", "plugrush.com", "bidgear.com", "vdo.ai", "primis.tech",
      "aniview.com", "connatix.com", "tagivi.com", "createlouisville.org",
      "a.cineflix.st", "a2.cineflix.st", "highperformanceformat.com", "topcreativeformat.com",
      "effectivegatecpm.com", "profitableratecpm.com", "profitabledisplaynetwork.com",
      "wayfarerorthodox.com", "adsterracdn.com", "al5sm.com", "quge5.com",
      "gizokraijaw.net", "tzegilo.com", "groleegni.net", "thubanoa.com", "acint.net",
      "acloudimages.com", "adtglx.com", "glxcdn.com", "in-page-push.com", "pushnest.com",
      "pushub.net", "pushwhy.com", "pushengage.com", "izooto.com", "gravitec.net",
      "webpushs.com", "popunder.net", "popmyads.com", "poptraff.com", "adxadserv.com",
      "adxpansion.com", "ad-delivery.net", "cloudimagesb.com", "pemsrv.com", "exdynsrv.com",
      "dolohen.com", "propu.sh", "o333o.com", "5gvci.com", "3nbf4.com", "fpyf8.com",
      "nap5k.com", "madurird.com", "alwingulla.com", "grookilteepsou.net", "upskittyan.com",
      "stoampaliy.net", "otieu.com", "preferencenail.com", "whecloud.com", "glizauvo.net",
      "ouphorti.com", "choupsee.com", "vemtoutcheeg.com", "couphaung.com"
    )

    val AD_PATH_RE = Regex(
      """(/|_|\.)(pagead|adserver|adsystem|popunder|popupad|adsbygoogle|ima3\.js|prebid|vast\.xml|vmap\.xml|vast\.php|vast|vmap|vpaid|adtag|ad_tag|ad-tag|adbreak|ad_break|adverts|preroll|midroll|postroll|ad_segment|ads\.js|ad\.js|pop\.js|popup\.js|popunder\.js|show_ads|adview|adclick|trackad|adtrack|banner_ad|video_ad|videoad|sbar\.json|in-page-push|inpagepush|socialbar|social-bar|aclib|ntfc\.php|apu\.php|vignette)(/|\?|\.|_|-|$)""",
      RegexOption.IGNORE_CASE
    )

    val AD_LOADER_PATH_RE = Regex(
      """^(/\d{1,2}/[0-9a-f]{32}(\.js)?|/[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f]{32}\.js|/[0-9a-f]{32}/invoke\.js|/40[01]/\d+|/pfe/current/tag\.min\.js|/pixel/(ase|sbe|sbs))$""",
      RegexOption.IGNORE_CASE
    )

    val VAST_RE = Regex("""(vast|vmap|vpaid)""", RegexOption.IGNORE_CASE)

    fun isAppOrigin(uri: Uri): Boolean {
      val scheme = uri.scheme?.lowercase() ?: return false
      if (scheme == "tauri") return true
      if (uri.toString() == "about:blank") return true
      if (scheme != "http" && scheme != "https") return false
      val host = uri.host?.lowercase()?.trimEnd('.') ?: return false
      return host in APP_HOSTS
    }

    fun isAdUrl(raw: String): Boolean {
      val trimmed = raw.trim()
      if (trimmed.isEmpty() || trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
        return false
      }
      val uri = Uri.parse(trimmed)
      val scheme = uri.scheme?.lowercase() ?: return false
      if (scheme != "http" && scheme != "https") return false
      val host = uri.host?.lowercase()?.trimEnd('.') ?: return false
      if (host in SAFE_HOSTS) return false
      if (AD_DOMAIN_SUFFIXES.any { suffix -> host == suffix || host.endsWith(".$suffix") }) {
        return true
      }
      val path = uri.encodedPath ?: ""
      if (AD_LOADER_PATH_RE.matches(path)) return true
      val pathAndQuery = uri.encodedQuery?.let { "$path?$it" } ?: path
      return AD_PATH_RE.containsMatchIn(pathAndQuery)
    }

    fun blockedResponse(url: String): WebResourceResponse {
      val corsHeaders = mapOf("Access-Control-Allow-Origin" to "*")
      val path = Uri.parse(url).encodedPath?.lowercase() ?: ""
      return when {
        VAST_RE.containsMatchIn(url) -> WebResourceResponse(
          "application/xml",
          "utf-8",
          200,
          "OK",
          corsHeaders,
          ByteArrayInputStream("""<VAST version="3.0"></VAST>""".toByteArray())
        )
        path.endsWith(".js") || AD_LOADER_PATH_RE.matches(path) -> WebResourceResponse(
          "application/javascript",
          "utf-8",
          200,
          "OK",
          corsHeaders,
          ByteArrayInputStream("/* blocked */".toByteArray())
        )
        else -> WebResourceResponse(
          "text/plain",
          "utf-8",
          204,
          "No Content",
          corsHeaders,
          ByteArrayInputStream(ByteArray(0))
        )
      }
    }
  }
}
