package ru.yuliagrozovenko.guildisles;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public final class IslandsActivity extends Activity {
    private FrameLayout frame;
    private WebView board;
    private boolean foreground;
    private boolean backPending;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        frame = new FrameLayout(this);
        frame.setBackgroundColor(0xff082237);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets edges = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        try {
            WebView view = new WebView(this);
            board = view;
            view.setBackgroundColor(0xff082237);
            view.setSaveEnabled(false);
            frame.addView(view);
            WebSettings policy = view.getSettings();
            policy.setJavaScriptEnabled(true);
            policy.setDomStorageEnabled(true);
            policy.setAllowFileAccess(false);
            policy.setAllowContentAccess(false);
            policy.setBlockNetworkLoads(true);
            policy.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            policy.setTextZoom(100);
            CookieManager.getInstance().setAcceptCookie(false);
            view.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                    return true;
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                    if ("data".equals(r.getUrl().getScheme())) return null;
                    return new WebResourceResponse("text/plain", "UTF-8", null);
                }
                @Override public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail detail) {
                    if (board == w) failed();
                    return true;
                }
            });
            // HTTPS задаёт постоянный origin для DOM Storage. Весь документ уже в APK;
            // нет сервера, доступа к file://, сетевых разрешений и Java-моста из страницы.
            view.loadDataWithBaseURL("https://guild-isles.invalid/", document(), "text/html", "UTF-8", null);
            view.postDelayed(() -> {
                if (board == view) view.evaluateJavascript("!!window.guildAndroid", result -> {
                    if (board == view && !"true".equals(result)) failed();
                });
            }, 20000);
        } catch (IOException | RuntimeException error) {
            failed();
        }
    }

    private String document() throws IOException {
        StringBuilder html = new StringBuilder();
        try (InputStreamReader input = new InputStreamReader(
                getAssets().open("index.html"), StandardCharsets.UTF_8)) {
            char[] text = new char[16384];
            int count;
            while ((count = input.read(text)) != -1) html.append(text, 0, count);
        }
        return html.toString();
    }

    @Override protected void onPause() {
        foreground = false;
        if (board != null) {
            board.evaluateJavascript("window.guildAndroid && window.guildAndroid.pause(true)", null);
            board.onPause();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (board != null) {
            board.onResume();
            board.evaluateJavascript("window.guildAndroid && window.guildAndroid.pause(false)", null);
        }
    }

    @Override public void onBackPressed() {
        back();
    }

    private void back() {
        if (board == null || backPending || !foreground) return;
        backPending = true;
        board.evaluateJavascript("window.guildAndroid && window.guildAndroid.back()", handled -> {
            backPending = false;
            if (board != null && foreground && !"true".equals(handled)) {
                new AlertDialog.Builder(this).setMessage(R.string.confirm_exit)
                    .setPositiveButton(R.string.exit, (d, i) -> finish())
                    .setNegativeButton(R.string.stay, null).show();
            }
        });
    }

    private void failed() {
        dispose();
        if (!isFinishing() && !isDestroyed()) {
            new AlertDialog.Builder(this).setMessage(R.string.error).setCancelable(false)
                .setPositiveButton(R.string.retry, (d, i) -> recreate())
                .setNegativeButton(R.string.exit, (d, i) -> finish()).show();
        }
    }

    private void dispose() {
        if (board == null) return;
        frame.removeView(board);
        board.destroy();
        board = null;
    }

    @Override protected void onDestroy() {
        dispose();
        super.onDestroy();
    }
}
