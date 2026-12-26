package com.nouhtech.service;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeSplash")
public class NativeSplashPlugin extends Plugin {
    @PluginMethod
    public void hide(PluginCall call) {
        if (!(getActivity() instanceof MainActivity activity)) {
            call.reject("Impossible de fermer l’écran de démarrage.");
            return;
        }
        activity.hideStartupSplash();
        call.resolve();
    }
}
