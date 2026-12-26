package com.nouhtech.service;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private volatile boolean appPageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> !appPageReady);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                webView.evaluateJavascript(
                    "(function(){return document.documentElement.dataset.theme === 'dark' && document.title.includes('NOUH-TECH SERVICE') && !!document.querySelector('link[rel=\"manifest\"]');})()",
                    result -> {
                        if ("true".equals(result)) appPageReady = true;
                    }
                );
            }
        });
        super.onCreate(savedInstanceState);
        new Handler(Looper.getMainLooper()).postDelayed(() -> appPageReady = true, 75000);
    }
}
