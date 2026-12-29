import { build, transform } from 'esbuild';
import sharp from 'sharp';
import { cp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "../..");
const output = path.join(root, "dist");

const files = ["index.html", "city.html", "main.js", "character.js", "architecture.js", "_headers"];
const directories = ["assets", "vendor", "licenses", "gallery", "downloads"];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of files) {
  await cp(path.join(root, file), path.join(output, file));
}

for (const directory of directories) {
  await cp(path.join(root, directory), path.join(output, directory), {
    recursive: true,
  });
}

console.log(`Cloudflare Pages output created at ${output}`);
await writeFile(path.join(output, '_routes.json'), JSON.stringify({version:1,include:['/api/*','/crosshair','/city','/city.html','/city/','/gallery/media/hd/*'],exclude:[]}));


// Ship the small gallery shell in one response, with no account or catalog data.
const gallery=path.join(output,'gallery');
const hd=path.join(gallery,'media','hd');
const index=JSON.parse(await readFile(path.join(hd,'index.json'),'utf8'));
for(const [id,item] of Object.entries(index)){
  if(!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid cover ID');
  await sharp(path.join(hd,id+'.jpg')).resize({width:1200,withoutEnlargement:true})
    .webp({quality:84}).toFile(path.join(hd,id+'.webp'));
  await sharp(path.join(hd,id+'.jpg')).resize({width:720,withoutEnlargement:true})
    .webp({quality:82}).toFile(path.join(hd,id+'.card.webp'));
  item.thumbnail=item.poster.replace(/\.jpg$/,'.card.webp');
  item.poster=item.poster.replace(/\.jpg$/,'.webp');
}
// Avoid opening a connection for each built-in illustration before the
// first real poster and video have even started downloading.
const builtins={};
for(const name of ['cat','lines','tux','caffeine']){
 const svg=await readFile(path.join(gallery,'media',name+'.svg'),'utf8');
 builtins[name]='data:image/svg+xml,'+encodeURIComponent(svg);
}
const bundle=await build({entryPoints:[path.join(root,'gallery/app.js')],bundle:true,
  format:'esm',minify:true,charset:'utf8',target:'es2022',write:false,
  define:{__HD_INDEX__:JSON.stringify(index),__CARD_ART__:JSON.stringify(builtins)}});
const css=await transform(await readFile(path.join(gallery,'site.css'),'utf8'),
  {loader:'css',minify:true,charset:'utf8',target:['chrome100','safari15','firefox100']});
const entry=path.join(output,'index.html');
const mark=await readFile(path.join(gallery,'brand','ccbcm-mark.svg'),'utf8');
const html=(await readFile(entry,'utf8'))
  .replaceAll('/gallery/brand/ccbcm-mark.svg','data:image/svg+xml,'+encodeURIComponent(mark))
  .replace(/<link rel="stylesheet" href="\/gallery\/site\.css[^"]*">/,()=>`<style>${css.code}</style>`)
  .replace(/<script type="module" src="\/gallery\/app\.js[^"]*"><\/script>/,
    ()=>`<script type="module">${bundle.outputFiles[0].text}</script>`);
if(!html.includes('<style>')||!html.includes('<script type="module">'))throw Error('Gallery bundle missing');
await writeFile(entry,html);
