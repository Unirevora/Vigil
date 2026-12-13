/** Optional local font optimization. The tracked CSS always works without generated files. */
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const folder=join(root,'fonts','subsets');
const names={title:'VigilTitle',text:'VigilText'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=name=>join(root,'fonts',name+'font.ttf');
const script=join(root,'scripts','subset-fonts.py');

function manifest(){
  try{return JSON.parse(readFileSync(join(folder,'manifest.json'),'utf8'));}
  catch{return null;}
}

export function loadFontStyles(){
  const faces=manifest()?.faces;
  const css=new Map();
  for(const [name,family] of Object.entries(names)){
    const face=faces?.[name];
    if(!Array.isArray(face?.parts)||!face.parts.length||!existsSync(source(name))||hash(readFileSync(source(name)))!==face.sha256)continue;
    if(!face.parts.every(p=>p && new RegExp('^'+name+'-[a-f0-9]{24}\\.woff2$').test(p.file)&&
      /^[U+0-9A-F,-]+$/.test(p.range)&&existsSync(join(folder,p.file))))continue;
    css.set(family,face.parts.map(p=>'@font-face{font-family:'+family+';src:url("../fonts/subsets/'+p.file+
      '") format("woff2");font-display:swap;unicode-range:'+p.range+'}').join('\n'));
  }
  return css;
}

export function applyFontStyles(bytes,styles){
  if(!styles.size)return bytes;
  return Buffer.from(bytes.toString('utf8').replace(/@font-face\{font-family:(VigilTitle|VigilText);[^}]+\}/g,
    (rule,family)=>styles.get(family)||rule));
}

export function buildFonts(){
  const fonts=Object.keys(names).filter(name=>existsSync(source(name)));
  if(!fonts.length)return;
  // A copy edit alone should not incur a full font rebuild. New glyphs remain
  // available via the on-demand ranges until the next explicit refresh.
  const version=hash(readFileSync(script,'utf8').replaceAll('\r\n','\n'));
  if(!process.argv.includes('--refresh-fonts')&&manifest()?.version===version&&loadFontStyles().size===fonts.length)return;
  const chars=new Set();
  function collect(path){
    for(const item of readdirSync(path,{withFileTypes:true})){
      if(item.isDirectory())collect(join(path,item.name));
      else if(item.name.endsWith('.js'))add(join(path,item.name));
    }
  }
  function add(file){
    for(const ch of readFileSync(file,'utf8'))if(ch.codePointAt(0)>=768)chars.add(ch.codePointAt(0));
  }
  collect(join(root,'src'));
  add(join(root,'index.html'));
  const input=[...chars].sort((a,b)=>a-b).join(' ');
  const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
  const result=spawnSync(python,[script,version,...fonts],{input,encoding:'utf8',windowsHide:true});
  if(result.status!==0)console.warn('WOFF2 分片未生成，请检查 Python、fonttools 和 brotli。保留现有有效分片或原字体。',result.error?.message||result.stderr);
  else console.log(result.stdout.trim());
}
