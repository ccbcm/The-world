import sharp from 'sharp';
import {readFile,writeFile} from 'node:fs/promises';

// Rasterize the Cc glyph with a transparent canvas at every tray DPI.
const mark=await readFile(new URL('../../gallery/brand/ccbcm-mark.svg',import.meta.url));
const sizes=[16,20,24,32,40,48,64,96,128,256];
const table=Buffer.alloc(6+16*sizes.length);
table.writeUInt16LE(1,2);
table.writeUInt16LE(sizes.length,4);
const frames=[table];
let offset=table.length;
for(const [index,size] of sizes.entries()){
 // .NET Framework's Icon.ToBitmap expects a DIB in the small frames.
 const pixels=await sharp(mark,{density:576}).resize(size,size,{kernel:'mitchell'}).ensureAlpha().raw().toBuffer();
 for(const pixel of [0,size-1,size*(size-1),size*size-1]){
  if(pixels[4*pixel+3]!==0)throw Error('Opaque icon corner at '+size+'px');
 }
 const stride=Math.ceil(size/32)*4;
 const frame=Buffer.alloc(40+pixels.length+stride*size);
 frame.writeUInt32LE(40,0);
 frame.writeUInt32LE(size,4);
 frame.writeUInt32LE(size*2,8);
 frame.writeUInt16LE(1,12);
 frame.writeUInt16LE(32,14);
 frame.writeUInt32LE(pixels.length,20);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const src=((size-y-1)*size+x)*4,dst=40+(y*size+x)*4;
  frame[dst]=pixels[src+2];
  frame[dst+1]=pixels[src+1];
  frame[dst+2]=pixels[src];
  frame[dst+3]=pixels[src+3];
  if(!frame[dst+3])frame[40+pixels.length+y*stride+(x>>3)]|=128>>(x%8);
 }
 const data=size===256?await sharp(mark,{density:576}).resize(size,size,{kernel:'mitchell'}).png().toBuffer():frame;
 const i=6+index*16;
 table[i]=table[i+1]=size%256;
 table.writeUInt16LE(1,i+4);
 table.writeUInt16LE(32,i+6);
 table.writeUInt32LE(data.length,i+8);
 table.writeUInt32LE(offset,i+12);
 frames.push(data);
 offset+=data.length;
}
await writeFile(new URL('../wallpaper-player/ccbcm.ico',import.meta.url),Buffer.concat(frames));
