package app.quraan;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// The app is the website in a full-screen WebView. Online it shows the live site (updates need no
// reinstall). Offline it serves the copy of the site bundled in the APK (assets/web) and answers /api/* with
// the same Go API running on the phone (lib/libquraanapi.so), so reading, search and every tool keep working;
// only recitation audio needs the internet. The page stays on the site's origin either way, so bookmarks,
// highlights and notes are the same online and offline. Printed-mushaf page fonts and tafsirs fetched online
// are kept on disk for offline use, or all downloaded at once from the site's settings (QuraanOffline);
// tafsir al-Muyassar is bundled whole.
public class MainActivity extends Activity {
    private WebView web;
    private View offline;
    private String host, home;
    private volatile boolean local;      // this page load is served from the APK
    private volatile boolean siteDown;   // the live site failed to load though the phone seemed online
    private File extDir;
    private String ua;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        host = getString(R.string.site_host);
        home = "https://" + host + "/";
        extDir = new File(getFilesDir(), "ext");
        extDir.mkdirs();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B0D10"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        offline = offlineView();
        offline.setVisibility(View.GONE);
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Android 15+ draws apps edge to edge: keep the site clear of the status bar, the navigation bar and
        // camera cutouts (in both orientations), with the bars' area painted in the page background
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // word-by-word recitation plays on tap
        s.setTextZoom(100); // the site has its own text size control (ignore the phone's font scale)
        s.setUseWideViewPort(true); // honour the site's <meta name="viewport"> like a browser does
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " QuraanApp/1"); // the site hides its "download the app" button
        ua = s.getUserAgentString();
        web.addJavascriptInterface(new Offline(), "QuraanOffline");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (host.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true; // other sites open in the browser
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                try { return intercept(r); } catch (Exception e) { return null; }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                if (!local) { siteDown = true; v.post(v::reload); } // the live site is unreachable: use the bundled one
                else offline.setVisibility(View.VISIBLE);
            }
        });

        if (!online()) new Thread(this::apiPort).start(); // start the offline API before the page asks
        if (saved != null) web.restoreState(saved);
        else web.loadUrl(deepLink(getIntent()));
    }

    // ---------- offline serving ----------

    private WebResourceResponse intercept(WebResourceRequest r) throws Exception {
        Uri u = r.getUrl();
        String h = u.getHost(), path = u.getPath() == null ? "/" : u.getPath();
        if (host.equals(h)) {
            if (r.isForMainFrame()) local = siteDown || !online();
            if (path.startsWith("/api/")) return local || !online() ? localApi(r) : null;
            return local ? asset(path) : null;
        }
        if (!"GET".equals(r.getMethod())) return null;
        if ("api.quran.com".equals(h) && path.startsWith("/api/v4/tafsirs/")) {
            WebResourceResponse b = bundledTafsir(path);
            if (b == null) b = downloadedTafsir(path);
            return b != null ? b : kept(u, "application/json");
        }
        if ("verses.quran.foundation".equals(h) && path.startsWith("/fonts/")) return kept(u, "font/woff2");
        return null;
    }

    // the site's files from assets/web; unknown paths are app routes, answered with index.html
    private WebResourceResponse asset(String path) {
        String p = path.replaceAll("^/+", "");
        InputStream in = null;
        if (!p.isEmpty() && !p.contains("..")) try { in = getAssets().open("web/" + p); } catch (Exception ignored) { }
        if (in == null) {
            try { in = getAssets().open("web/index.html"); } catch (Exception e) { return null; }
            p = "index.html";
        }
        return respond(200, mime(p), in, p.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    }

    private WebResourceResponse localApi(WebResourceRequest r) throws Exception {
        int port = apiPort();
        if (port <= 0) return respond(503, "application/json", bytes("{\"error\":\"offline api unavailable\"}"), "no-store");
        Uri u = r.getUrl();
        String q = u.getEncodedQuery();
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + port + u.getEncodedPath() + (q == null ? "" : "?" + q)).openConnection();
        c.setRequestMethod(r.getMethod());
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String type = c.getContentType() == null ? "application/json" : c.getContentType().split(";")[0];
        return respond(code, type, in == null ? bytes("") : in, "no-store");
    }

    private Process api;
    private int port;

    // starts the Go API once (it exits by itself when the app's process, which holds its stdin, dies)
    private synchronized int apiPort() {
        if (api != null && port > 0) return port;
        try {
            File bin = new File(getApplicationInfo().nativeLibraryDir, "libquraanapi.so");
            api = new ProcessBuilder(bin.getAbsolutePath()).redirectErrorStream(true).start();
            BufferedReader out = new BufferedReader(new InputStreamReader(api.getInputStream()));
            String line;
            while ((line = out.readLine()) != null) {
                if (line.matches("\\d+")) { port = Integer.parseInt(line); break; }
            }
            Thread drain = new Thread(() -> { try { while (out.readLine() != null) { } } catch (Exception ignored) { } });
            drain.setDaemon(true);
            drain.start();
        } catch (Exception e) {
            port = 0;
        }
        return port;
    }

    private JSONObject muyassar;

    // tafsir al-Muyassar (id 16) ships in assets/tafsir-16.json: {"s:a": "text"}
    private WebResourceResponse bundledTafsir(String path) throws Exception {
        String[] seg = path.split("/"); // /api/v4/tafsirs/16/by_ayah/2:255
        if (seg.length != 7 || !"16".equals(seg[4]) || !"by_ayah".equals(seg[5])) return null;
        synchronized (this) {
            if (muyassar == null) {
                try (InputStream in = getAssets().open("tafsir-16.json")) { muyassar = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
            }
        }
        String key = seg[6];
        if (!muyassar.has(key)) return null;
        JSONObject t = new JSONObject().put("text", muyassar.getString(key)).put("verses", new JSONObject().put(key, new JSONObject()));
        return respond(200, "application/json", bytes(new JSONObject().put("tafsir", t).toString()), "no-store");
    }

    // files from other sites that never change for a given URL: served from disk once fetched
    private WebResourceResponse kept(Uri u, String type) throws Exception {
        File f = keptFile(u.toString());
        if (!f.exists() && (!online() || save(u.toString(), f) < 0)) return null;
        return respond(200, type, new FileInputStream(f), "public, max-age=31536000");
    }

    private File keptFile(String url) throws Exception { return new File(extDir, sha1(url)); }

    // downloads url into f (atomically); returns its size, or -1 if the server did not answer 200
    private long save(String url, File f) throws Exception {
        HttpURLConnection c = open(url);
        if (c.getResponseCode() != 200) return -1;
        File tmp = new File(f.getPath() + "." + Thread.currentThread().getId() + ".tmp");
        long n = 0;
        try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(tmp)) {
            byte[] buf = new byte[16384];
            for (int k; (k = in.read(buf)) > 0; n += k) o.write(buf, 0, k);
        }
        if (!tmp.renameTo(f)) { tmp.delete(); return -1; }
        return n;
    }

    private HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setRequestProperty("User-Agent", ua);
        return c;
    }

    // ---------- download everything for offline use ----------
    // Tafsirs are saved per surah as tafsir/<id>/<surah>.json: {"<ayah>": [text, ["s:a", ...]]} (the verses the
    // text explains together); page fonts under the same names as fonts kept while reading.

    private final Map<String, JSONObject> surahCache = new LinkedHashMap<String, JSONObject>(4, .75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, JSONObject> e) { return size() > 3; }
    };

    private File tafsirFile(String id, int surah) { return new File(extDir, "tafsir/" + id + "/" + surah + ".json"); }

    private WebResourceResponse downloadedTafsir(String path) throws Exception {
        String[] seg = path.split("/"); // /api/v4/tafsirs/14/by_ayah/2:255
        if (seg.length != 7 || !"by_ayah".equals(seg[5]) || !seg[6].matches("\\d+:\\d+")) return null;
        String[] sa = seg[6].split(":");
        File f = tafsirFile(seg[4], Integer.parseInt(sa[0]));
        if (!f.exists()) return null;
        JSONObject sur;
        synchronized (surahCache) {
            sur = surahCache.get(f.getPath());
            if (sur == null) {
                try (InputStream in = new FileInputStream(f)) { sur = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
                surahCache.put(f.getPath(), sur);
            }
        }
        JSONArray e = sur.optJSONArray(sa[1]);
        if (e == null) return null;
        JSONObject verses = new JSONObject();
        JSONArray vs = e.optJSONArray(1);
        if (vs == null || vs.length() == 0) verses.put(seg[6], new JSONObject());
        else for (int i = 0; i < vs.length(); i++) verses.put(vs.getString(i), new JSONObject());
        JSONObject t = new JSONObject().put("text", e.getString(0)).put("verses", verses);
        return respond(200, "application/json", bytes(new JSONObject().put("tafsir", t).toString()), "no-store");
    }

    private JSONObject getJSON(String url) throws Exception {
        HttpURLConnection c = open(url);
        if (c.getResponseCode() != 200) throw new Exception(url + ": " + c.getResponseCode());
        try (InputStream in = c.getInputStream()) { return new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
    }

    // one surah of one tafsir: the chapter listing, then verse by verse for any verses it leaves out
    private long saveTafsirSurah(String id, int surah, int ayahs) throws Exception {
        File f = tafsirFile(id, surah);
        String api = "https://api.quran.com/api/v4/tafsirs/" + id;
        JSONObject out = new JSONObject();
        for (int page = 1; ; page++) {
            JSONObject d = getJSON(api + "/by_chapter/" + surah + "?per_page=50&page=" + page);
            JSONArray ts = d.getJSONArray("tafsirs");
            for (int i = 0; i < ts.length(); i++) {
                JSONObject t = ts.getJSONObject(i);
                String[] k = t.getString("verse_key").split(":");
                out.put(k[1], new JSONArray().put(t.optString("text", "")));
            }
            JSONObject pg = d.optJSONObject("pagination");
            if (pg == null || pg.isNull("next_page")) break;
        }
        for (int a = 1; a <= ayahs; a++) {
            if (out.has(String.valueOf(a))) continue;
            JSONObject t = getJSON(api + "/by_ayah/" + surah + ":" + a).getJSONObject("tafsir");
            JSONArray vs = t.optJSONObject("verses") == null ? new JSONArray() : t.getJSONObject("verses").names();
            JSONArray e = new JSONArray().put(t.optString("text", "")).put(vs == null ? new JSONArray() : vs);
            out.put(String.valueOf(a), e);
            if (vs != null) for (int i = 0; i < vs.length(); i++) {
                String[] k = vs.getString(i).split(":");
                if (k.length == 2 && k[0].equals(String.valueOf(surah)) && !out.has(k[1])) out.put(k[1], e);
            }
        }
        byte[] b = out.toString().getBytes(StandardCharsets.UTF_8);
        f.getParentFile().mkdirs();
        File tmp = new File(f.getPath() + ".tmp");
        try (OutputStream o = new FileOutputStream(tmp)) { o.write(b); }
        if (!tmp.renameTo(f)) throw new Exception("save " + f);
        return b.length;
    }

    // what to fetch comes from the page: {fonts: [url], tafsirs: [id], ayahs: [verses per surah]}
    private class Offline {
        private volatile boolean running, stop;
        private final AtomicInteger done = new AtomicInteger(), failed = new AtomicInteger();
        private final AtomicLong bytes = new AtomicLong();
        private volatile int total;
        private volatile String error = "";

        private boolean have(String kind, String item, int surah) throws Exception {
            return kind.equals("f") ? keptFile(item).exists() : tafsirFile(item, surah).exists();
        }

        @JavascriptInterface
        public synchronized String check(String job) {
            if (running) return status();
            try {
                JSONObject j = new JSONObject(job);
                JSONArray fonts = j.getJSONArray("fonts"), tafsirs = j.getJSONArray("tafsirs"), ayahs = j.getJSONArray("ayahs");
                int n = 0;
                for (int i = 0; i < fonts.length(); i++) if (have("f", fonts.getString(i), 0)) n++;
                for (int i = 0; i < tafsirs.length(); i++) for (int s = 1; s <= ayahs.length(); s++) if (have("t", tafsirs.getString(i), s)) n++;
                total = fonts.length() + tafsirs.length() * ayahs.length();
                done.set(n);
            } catch (Exception e) { error = String.valueOf(e.getMessage()); }
            return status();
        }

        @JavascriptInterface
        public synchronized void start(String job) {
            if (running) return;
            JSONObject j;
            try { j = new JSONObject(job); } catch (Exception e) { error = "bad job"; return; }
            if (!online()) { error = "offline"; return; }
            running = true; stop = false; error = ""; failed.set(0); bytes.set(0);
            runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            new Thread(() -> run(j)).start();
        }

        private void run(JSONObject j) {
            ExecutorService pool = Executors.newFixedThreadPool(6);
            try {
                JSONArray fonts = j.getJSONArray("fonts"), tafsirs = j.getJSONArray("tafsirs"), ayahs = j.getJSONArray("ayahs");
                total = fonts.length() + tafsirs.length() * ayahs.length();
                done.set(0);
                for (int i = 0; i < fonts.length(); i++) {
                    String url = fonts.getString(i);
                    pool.submit(() -> item(() -> { File f = keptFile(url); return f.exists() ? 0 : save(url, f); }));
                }
                for (int i = 0; i < tafsirs.length(); i++) for (int s = 1; s <= ayahs.length(); s++) {
                    String id = tafsirs.getString(i); int surah = s, n = ayahs.getInt(s - 1);
                    pool.submit(() -> item(() -> tafsirFile(id, surah).exists() ? 0 : saveTafsirSurah(id, surah, n)));
                }
                pool.shutdown();
                pool.awaitTermination(1, TimeUnit.DAYS);
                if (!stop && failed.get() > 0) error = online() ? "failed:" + failed.get() : "offline";
            } catch (Exception e) {
                error = String.valueOf(e.getMessage());
                pool.shutdownNow();
            } finally {
                running = false;
                runOnUiThread(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            }
        }

        private void item(Job job) {
            if (stop) return;
            for (int tries = 0; tries < 3 && !stop; tries++) {
                try {
                    long n = job.run();
                    if (n < 0) throw new Exception("not found");
                    bytes.addAndGet(n);
                    done.incrementAndGet();
                    return;
                } catch (Exception e) {
                    if (!online()) { error = "offline"; stop = true; break; }
                    try { Thread.sleep(1500L * (tries + 1)); } catch (InterruptedException ie) { return; }
                }
            }
            failed.incrementAndGet();
        }

        @JavascriptInterface
        public void stop() { stop = true; }

        @JavascriptInterface
        public String status() {
            try {
                return new JSONObject().put("running", running).put("done", done.get()).put("total", total)
                    .put("bytes", bytes.get()).put("error", error).toString();
            } catch (Exception e) { return "{}"; }
        }
    }

    private interface Job { long run() throws Exception; }

    private static WebResourceResponse respond(int code, String type, InputStream body, String cache) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", cache);
        String reason = code == 200 ? "OK" : code == 404 ? "Not Found" : code >= 500 ? "Server Error" : "Error";
        boolean text = type.startsWith("text/") || type.contains("json") || type.contains("javascript") || type.contains("svg");
        return new WebResourceResponse(type, text ? "utf-8" : null, code, reason, h, body);
    }

    private static String mime(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1).toLowerCase();
        switch (e) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }

    private boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        Network n = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    private static InputStream bytes(String s) { return new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8)); }

    private static byte[] readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
        return o.toByteArray();
    }

    private static String sha1(String s) throws Exception {
        StringBuilder b = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-1").digest(s.getBytes(StandardCharsets.UTF_8))) b.append(String.format("%02x", x));
        return b.toString();
    }

    // ---------- navigation ----------

    private String deepLink(Intent i) {
        Uri u = i == null ? null : i.getData();
        return u != null && host.equals(u.getHost()) ? u.toString() : home;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null) web.loadUrl(deepLink(i));
    }

    private View offlineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#0B0D10"));
        TextView t = new TextView(this);
        t.setText(R.string.offline);
        t.setTextColor(Color.parseColor("#E6DFCF"));
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        t.setPadding(48, 0, 48, 32);
        Button b = new Button(this);
        b.setText(R.string.retry);
        b.setOnClickListener(v -> { offline.setVisibility(View.GONE); web.reload(); });
        box.addView(t);
        box.addView(b);
        return box;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (api != null) api.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (offline.getVisibility() == View.VISIBLE) { super.onBackPressed(); return; }
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
