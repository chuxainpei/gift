package com.pkusi.buctmaker;
public final class ScopeTest {
 static int count;
 static void expect(int route, String... urls) {
  for(String s:urls) {
   if(Scope.route(s)!=route) throw new AssertionError(s);
   count++;
  }
 }
 public static void main(String[] args) {
  expect(Scope.HERE,Scope.HOME,"https://pkusi.com/buctmaker","https://pkusi.com/buctmaker/#atlas","https://PKUSI.COM:443/buctmaker/?go=1","https://pkusi.com/buctmaker/icons/192.png","https://pkusi.com/buctmaker/sw.js");
  expect(Scope.BROWSER,"https://example.org/path","https://pkusi.com.example.org/buctmaker/","https://pkusi.com/","https://pkusi.com/buctmaker-two/","https://pkusi.com:8080/buctmaker/","http://pkusi.com/buctmaker/");
  expect(Scope.DENY,null,"","file:///android_asset/x","content://sample","intent://app","mailto:x@example.org","javascript:void(0)","data:text/plain,hi","blob:https://pkusi.com/abcd","https://pkusi.com@other.example/path","https://other.example@pkusi.com/buctmaker/","https://pkusi.com/buctmaker/../outside","https://pkusi.com/buctmaker/%2e%2e/","https://pkusi.com/buctmaker/a%2fb","https://pkusi.com/buctmaker//x","https://pkusi.com/buctmaker/\\x","https://pkusi.com:99999/buctmaker/");
  System.out.println("Passed "+count+" navigation cases.");
 }
}
