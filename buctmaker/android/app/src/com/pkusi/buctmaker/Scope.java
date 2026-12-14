package com.pkusi.buctmaker;
import java.net.URI;

/** A single HTTPS origin and path. No string-prefix matching of domains or encoded path escapes. */
final class Scope {
 static final String HOME = "https://pkusi.com/buctmaker/";
 static final int DENY=0, HERE=1, BROWSER=2;
 static int route(String url) {
  if(url==null || url.indexOf('\\')>=0) return DENY;
  try {
   URI u=new URI(url);
   boolean tls="https".equalsIgnoreCase(u.getScheme());
   if((!tls && !"http".equalsIgnoreCase(u.getScheme())) || u.isOpaque() || u.getHost()==null
      || u.getRawUserInfo()!=null || u.getPort()>65535) return DENY;
   if(!tls || !("pkusi.com".equalsIgnoreCase(u.getRawAuthority()) ||
            "pkusi.com:443".equalsIgnoreCase(u.getRawAuthority()))) return BROWSER;
   String p=u.getRawPath();
   if(p==null || !("/buctmaker".equals(p) || p.startsWith("/buctmaker/"))) return BROWSER;
   if(!p.matches("/[a-zA-Z0-9_./-]+") || p.contains("//"))return DENY;
   for(String segment:p.split("/")) if(".".equals(segment)||"..".equals(segment))return DENY;
   return HERE;
  } catch(Exception invalid){ return DENY; }
 }
 private Scope(){}
}
