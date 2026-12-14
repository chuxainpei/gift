"""Convert the original 0.6.6 SVG mark paths to an Android adaptive vector."""
import xml.etree.ElementTree as E
from pathlib import Path
src=Path(__file__).parent
svg=E.parse(src/'mark.svg').getroot()
assert svg.get('viewBox')=='0 0 72 64'
v=E.Element('vector',{'xmlns:android':'http://schemas.android.com/apk/res/android',
 'android:width':'108dp','android:height':'108dp','android:viewportWidth':'108','android:viewportHeight':'108'})
g=E.SubElement(v,'group',{'android:translateX':'19.8','android:translateY':'23.6','android:scaleX':'.95','android:scaleY':'.95'})
for p in svg:
 attrs={'android:pathData':p.get('d'),'android:strokeColor':svg.get('stroke'),'android:strokeWidth':p.get('stroke-width',svg.get('stroke-width')),'android:strokeLineCap':'round','android:strokeLineJoin':'round'}
 if p.get('fill'):attrs['android:fillColor']=p.get('fill')
 E.SubElement(g,'path',attrs)
E.indent(v)
E.ElementTree(v).write(src/'res/drawable/campus.xml',encoding='utf-8',xml_declaration=True)
