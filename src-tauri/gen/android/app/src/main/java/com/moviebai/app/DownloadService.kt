package com.moviebai.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the process alive while downloads run in the background (Rust does the work in-process).
 * Android requires a visible notification for this, so it doubles as the progress display.
 */
class DownloadService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(this), type)
    return START_NOT_STICKY
  }

  // Android 15 caps dataSync services at 6 hours a day; the service must stop when told.
  override fun onTimeout(startId: Int, fgsType: Int) {
    running = false
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL_ID = "downloads"
    private const val NOTIFICATION_ID = 21

    @Volatile private var running = false
    private var count = 0
    private var title = ""
    private var percent = -1
    private var lastUpdate = 0L

    fun update(context: Context, count: Int, title: String, percent: Int) {
      val changed = count != this.count || title != this.title
      if (!changed && percent == this.percent) return
      // Progress events arrive every 250 ms per download; Android drops faster notification updates anyway.
      if (!changed && SystemClock.elapsedRealtime() - lastUpdate < 1000) return
      this.count = count
      this.title = title
      this.percent = percent
      lastUpdate = SystemClock.elapsedRealtime()

      if (count <= 0) {
        if (running) context.stopService(Intent(context, DownloadService::class.java))
        running = false
      } else if (!running) {
        running = true
        ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java))
      } else {
        context.getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(context))
      }
    }

    private fun notification(context: Context): Notification {
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW),
        )
      }
      val open = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      val text = when {
        count > 1 -> "$count downloads running"
        percent >= 0 -> "$percent%"
        else -> "Downloading"
      }
      return NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(title.ifEmpty { "Moviebai download" })
        .setContentText(text)
        .setProgress(100, percent.coerceAtLeast(0), percent < 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(open)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .build()
    }
  }
}
