import {readFileSync,writeFileSync}from 'node:fs'
const data=readFileSync("fonts/Outfit.woff2").toString('base64');
writeFileSync('src/lettering.css',"@font-face{font-family:Outfit;font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,"+data+") format('woff2')}\n")

