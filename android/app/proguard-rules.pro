# Keep JS bridge methods intact
-keepclassmembers class com.dayun.playbox.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
