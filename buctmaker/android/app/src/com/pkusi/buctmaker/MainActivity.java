package com.pkusi.buctmaker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;
import java.util.Collections;

/** Online game host. No Javascript bridge, file chooser, device permissions or analytics. */
@SuppressWarnings("deprecation")
public final class MainActivity extends Activity {
 private WebView page;
 private LinearLayout offline;
 private ProgressBar spinner;
 private boolean failed;

 // Used for both ordinary WebView requests and service workers. Inline assets are part of
 // the game itself, including the 1440 x 1800 JPEG preview when Web Share is unavailable.
 private static WebResourceResponse filter(WebResourceRequest request){
  String url=request.getUrl().toString();
  if(!request.isForMainFrame() && (url.startsWith("data:image/") || url.startsWith("data:font/") ||
      url.startsWith("data:application/font-")))return null;
  if(Scope.route(url)==Scope.HERE)return null;
  return new WebResourceResponse("text/plain","utf-8",403,"Blocked",Collections.<String,String>emptyMap(),new ByteArrayInputStream(new byte[0]));
 }
 private void error(){
  failed=true;
  spinner.setVisibility(View.GONE);page.setVisibility(View.INVISIBLE);
  offline.setVisibility(View.VISIBLE);
 }
 private void load(){
  failed=false;
  offline.setVisibility(View.GONE);page.setVisibility(View.VISIBLE);
  spinner.setVisibility(View.VISIBLE);page.loadUrl(Scope.HOME);
 }
 @Override protected void onCreate(Bundle saved){
  super.onCreate(saved);
  FrameLayout root=new FrameLayout(this);
  root.setBackgroundColor(0xfff6f3e9);
  root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener(){
   @Override public WindowInsets onApplyWindowInsets(View v,WindowInsets w){
    v.setPadding(w.getSystemWindowInsetLeft(),w.getSystemWindowInsetTop(),w.getSystemWindowInsetRight(),w.getSystemWindowInsetBottom());
    return w.consumeSystemWindowInsets();
   }
  });
  page=new WebView(this);
  page.setBackgroundColor(0xfff6f3e9);
  root.addView(page,new FrameLayout.LayoutParams(-1,-1));
  spinner=new ProgressBar(this);
  root.addView(spinner,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
  offline=new LinearLayout(this);offline.setOrientation(LinearLayout.VERTICAL);offline.setGravity(Gravity.CENTER);
  TextView message=new TextView(this);
  message.setText("暂时没有连上校园\n检查网络后重试");message.setGravity(Gravity.CENTER);
  message.setTextColor(0xff263c35);message.setTextSize(18);offline.addView(message);
  Button retry=new Button(this);retry.setText("重新连接");
  retry.setOnClickListener(new View.OnClickListener(){@Override public void onClick(View v){load();}});
  offline.addView(retry);root.addView(offline,new FrameLayout.LayoutParams(-1,-1));
  setContentView(root);

  WebView.setWebContentsDebuggingEnabled(false);
  WebSettings w=page.getSettings();
  w.setJavaScriptEnabled(true);w.setDomStorageEnabled(true);
  w.setAllowFileAccess(false);w.setAllowContentAccess(false);
  w.setAllowFileAccessFromFileURLs(false);w.setAllowUniversalAccessFromFileURLs(false);
  w.setGeolocationEnabled(false);w.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  w.setSafeBrowsingEnabled(true);w.setJavaScriptCanOpenWindowsAutomatically(false);
  w.setSupportMultipleWindows(false);w.setMediaPlaybackRequiresUserGesture(false);
  CookieManager.getInstance().setAcceptThirdPartyCookies(page,false);
  ServiceWorkerController sw=ServiceWorkerController.getInstance();
  sw.getServiceWorkerWebSettings().setAllowContentAccess(false);
  sw.getServiceWorkerWebSettings().setAllowFileAccess(false);
  sw.setServiceWorkerClient(new ServiceWorkerClient(){
   @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r){return filter(r);}
  });
  page.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
    Uri u=r.getUrl();int route=Scope.route(u.toString());
    if(route==Scope.HERE)return false;
    if(route==Scope.BROWSER && r.isForMainFrame() && r.hasGesture() && !r.isRedirect()){
     try{startActivity(new Intent(Intent.ACTION_VIEW,u).addCategory(Intent.CATEGORY_BROWSABLE));}
     catch(ActivityNotFoundException | SecurityException missing){
      Toast.makeText(MainActivity.this,"找不到可用浏览器",Toast.LENGTH_SHORT).show();
     }
    }
    return true;
   }
   @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return filter(r);}
   @Override public void onPageStarted(WebView v,String url,Bitmap icon){
    if(Scope.route(url)!=Scope.HERE){v.stopLoading();error();}
   }
   @Override public void onPageFinished(WebView v,String url){
    if(!failed)spinner.setVisibility(View.GONE);
   }
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
    if(r.isForMainFrame())error();
   }
   @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse e){
    if(r.isForMainFrame() && e.getStatusCode()>=400)error();
   }
  });
  load();
 }
 @Override public void onBackPressed(){
  if(!failed && page.canGoBack())page.goBack();else super.onBackPressed();
 }
 @Override protected void onPause(){page.onPause();super.onPause();}
 @Override protected void onResume(){super.onResume();page.onResume();}
 @Override protected void onDestroy(){
  ((ViewGroup)page.getParent()).removeView(page);page.destroy();super.onDestroy();
 }
}
