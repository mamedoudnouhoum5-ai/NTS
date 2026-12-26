package com.nouhtech.service;

import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private FrameLayout startupSplash;
    private AnimatorSet logoPulse;
    private boolean startupSplashDismissed;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeSplashPlugin.class);
        super.onCreate(savedInstanceState);
        if (!startupSplashDismissed) showStartupSplash();
    }

    public void hideStartupSplash() {
        startupSplashDismissed = true;
        runOnUiThread(() -> {
            if (logoPulse != null) {
                logoPulse.cancel();
                logoPulse = null;
            }
            if (startupSplash == null) return;
            FrameLayout splash = startupSplash;
            startupSplash = null;
            splash.animate().alpha(0f).setDuration(220).withEndAction(() -> {
                if (splash.getParent() instanceof ViewGroup parent) parent.removeView(splash);
            }).start();
        });
    }

    private void showStartupSplash() {
        startupSplash = new FrameLayout(this);
        startupSplash.setFocusable(true);
        startupSplash.setClickable(true);
        startupSplash.setContentDescription("Chargement de NOUH-TECH SERVICE");
        startupSplash.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[] { Color.rgb(5, 24, 76), Color.rgb(10, 59, 150) }
        ));

        LinearLayout content = new LinearLayout(this);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        content.setOrientation(LinearLayout.VERTICAL);
        FrameLayout.LayoutParams contentParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        startupSplash.addView(content, contentParams);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher_foreground);
        logo.setContentDescription("NOUH-TECH SERVICE");
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        content.addView(logo, new LinearLayout.LayoutParams(dp(132), dp(132)));

        ObjectAnimator pulseX = ObjectAnimator.ofFloat(logo, View.SCALE_X, 1f, 1.07f);
        ObjectAnimator pulseY = ObjectAnimator.ofFloat(logo, View.SCALE_Y, 1f, 1.07f);
        logoPulse = new AnimatorSet();
        logoPulse.playTogether(pulseX, pulseY);
        logoPulse.setDuration(950);
        logoPulse.setInterpolator(new android.view.animation.AccelerateDecelerateInterpolator());
        pulseX.setRepeatMode(ObjectAnimator.REVERSE);
        pulseX.setRepeatCount(ObjectAnimator.INFINITE);
        pulseY.setRepeatMode(ObjectAnimator.REVERSE);
        pulseY.setRepeatCount(ObjectAnimator.INFINITE);
        logoPulse.start();

        ProgressBar progress = new ProgressBar(this);
        progress.setIndeterminate(true);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(dp(34), dp(34));
        progressParams.topMargin = dp(26);
        content.addView(progress, progressParams);

        TextView title = new TextView(this);
        title.setText("NOUH-TECH SERVICE");
        title.setTextColor(Color.WHITE);
        title.setTextSize(14);
        title.setLetterSpacing(0.12f);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(14);
        content.addView(title, titleParams);

        addContentView(startupSplash, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
