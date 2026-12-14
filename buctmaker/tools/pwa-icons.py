from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from PIL import Image
p=Path('public')
mark=p.joinpath('mark.svg').read_text().replace('<svg ', '<svg x="109" y="116" width="294" height="261" ')
icon='''<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs><linearGradient id="paper" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#f5efdb"/><stop offset="1" stop-color="#e6e8d1"/></linearGradient>
<pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="13" cy="13" r="1.35" fill="#8d9d84" opacity=".35"/></pattern></defs>
<path fill="url(#paper)" d="M0 0H512V512H0z"/><path fill="url(#dots)" d="M0 0H512V512H0z"/>
<circle cx="382" cy="154" r="31" fill="#d9966e" opacity=".43"/>
<path d="M98 377h316" stroke="#98a48b" stroke-width="2" opacity=".57"/>
'''+mark+'</svg>'
with TemporaryDirectory() as d:
 src=Path(d)/'app-icon.svg'; raw=Path(d)/'icon.png'
 src.write_text(icon)
 run(['inkscape',str(src),'--export-filename='+str(raw)],check=True)
 with Image.open(raw) as im:
  for size in [180,192,512]:
   im.convert('RGB').resize((size,size),Image.Resampling.LANCZOS).quantize(colors=112,dither=Image.Dither.NONE).save(p/f'icon-{size}.png',optimize=True)
