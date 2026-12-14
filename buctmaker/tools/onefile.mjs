import{readFileSync as read,writeFileSync as write,mkdirSync}from'node:fs';import{deflateRawSync}from'node:zlib';
let html=read("dist/index.html","utf8");
const local=(url)=>'dist/'+url.replace(/^.*?\/assets\//,'assets/');
const mark='data:image/svg+xml;base64,'+read('public/mark.svg').toString('base64');
html=html.replace(/<script[^>]* src="([^"]+)"[^>]*><\/script>/g,(_,url)=>'<script>'+read(local(url),'utf8').replace(/<\/script/ig,'<\\/script')+'<\/script>');
html=html.replace(/<link[^>]+href="([^"]*\.css)"[^>]*>/g,(_,url)=>'<script type="application/octet-stream" id="folio-style">'+deflateRawSync(read(local(url)),{level:9}).toString('base64')+'</script>').replace(/href="[^"]*mark\.svg"/g,'href="'+mark+'"');
const code=html.match(/<script>[\s\S]*?<\/script>/);
if(!code||!html.includes('id="folio-style"'))throw Error('compiled assets not found');
html=html.replace(code[0],'').replace('</body>',()=>code[0]+'</body>');
const notices=['LICENSE','fonts/OFL-Outfit.txt','node_modules/preact/LICENSE','node_modules/fflate/LICENSE','node_modules/lucide-react/LICENSE'].map(f=>f+'\n'+read(f,'utf8')).join('\n\n');
write('dist/NOTICE.txt',notices);
html=html.replace('</body>',()=>'<script type="text/plain" id="open-source-notices">'+notices.replace(/<\/script/ig,'<\\/script')+'</script></body>');
mkdirSync('proof',{recursive:true});
write('proof/BUCTMaker-0.6.8.html',html);
console.log('Standalone bytes',Buffer.byteLength(html));

