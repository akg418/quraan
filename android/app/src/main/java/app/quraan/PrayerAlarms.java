package app.quraan;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

// The call to prayer, the app open or not. The site works the times out (adhan.ts) and hands over a year of them; they
// are kept here, and one alarm at a time is set, for the next of them. It is set again after each call, and when the
// phone starts, its clock changes or the app is updated, all of which drop it.
// The adhan is the sound of the notice itself: a silent phone stays silent, and putting the notice away ends it.
public class PrayerAlarms extends BroadcastReceiver {
    private static final String CALL = "app.quraan.PRAYER", STOP = "app.quraan.PRAYER_STOP";
    private static final String ADHAN = "adhan", TONE = "prayer"; // the channels
    private static final int NOTICE = 2;
    private static final long LATE = 10 * 60_000; // a call that came later than this is told quietly
    private static final String[] NAMES = { "الفجر", "الظهر", "العصر", "المغرب", "العشاء", "الجمعة" };

    @Override
    public void onReceive(Context c, Intent i) {
        String what = i.getAction();
        if (STOP.equals(what)) { stop(c); return; }
        if (CALL.equals(what)) call(c, i.getLongExtra("at", 0), i.getIntExtra("prayer", 0));
        next(c);
    }

    private static SharedPreferences kept(Context c) { return c.getSharedPreferences("prayer", Context.MODE_PRIVATE); }

    // {sound: "adhan" | "tone", calls: [[time in ms, prayer 0..4, 5 Friday's]]}, in order
    static void schedule(Context c, String json) {
        kept(c).edit().putString("plan", json).apply();
        next(c);
    }

    private static PendingIntent alarm(Context c, long at, int prayer) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, PrayerAlarms.class).setAction(CALL).putExtra("at", at).putExtra("prayer", prayer),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean exact(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static void next(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        try {
            JSONArray calls = new JSONObject(kept(c).getString("plan", "{}")).optJSONArray("calls");
            long now = System.currentTimeMillis();
            for (int k = 0; calls != null && k < calls.length(); k++) {
                JSONArray one = calls.getJSONArray(k);
                long at = one.getLong(0);
                if (at <= now) continue;
                PendingIntent p = alarm(c, at, one.getInt(1));
                if (exact(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
                return;
            }
        } catch (Exception ignored) { } // not a plan: no calls
        am.cancel(alarm(c, 0, 0));
    }

    private static void call(Context c, long at, int prayer) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        long late = System.currentTimeMillis() - at;
        boolean adhan;
        try { adhan = !"tone".equals(new JSONObject(kept(c).getString("plan", "{}")).optString("sound")) && late < LATE; } catch (Exception e) { adhan = false; }
        Uri sound = Uri.parse("android.resource://" + c.getPackageName() + "/" + R.raw.adhan);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(adhan ? ADHAN : TONE, adhan ? "الأذان" : "تنبيه الصلاة", NotificationManager.IMPORTANCE_HIGH);
            if (adhan) ch.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            nm.createNotificationChannel(ch);
            b = new Notification.Builder(c, ch.getId());
        } else {
            b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH);
            if (adhan) b.setSound(sound); else b.setDefaults(Notification.DEFAULT_SOUND);
        }
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getBroadcast(c, 1, new Intent(c, PrayerAlarms.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        b.setSmallIcon(R.drawable.ic_prayer)
            .setContentTitle("حان وقت صلاة " + NAMES[Math.max(0, Math.min(NAMES.length - 1, prayer))])
            .setContentText(c.getString(R.string.app_name))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(true).setWhen(at)
            .setAutoCancel(true)
            .setContentIntent(open);
        if (adhan) b.addAction(new Notification.Action.Builder(null, "أوقف الأذان", stop).build());
        try { nm.notify(NOTICE, b.build()); } catch (Exception ignored) { } // notices not allowed
    }

    static void stop(Context c) { c.getSystemService(NotificationManager.class).cancel(NOTICE); }
}
