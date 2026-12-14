import {readFileSync,writeFileSync}from'node:fs';
const code=readFileSync('public/mark.svg','utf8').trim();
writeFileSync('src/mark.ts','export const mark="data:image/svg+xml;charset=utf-8,"+encodeURIComponent('+JSON.stringify(code)+');\n');
