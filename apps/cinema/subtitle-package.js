'use strict';
// A single bounded text track is read in memory. An archive path is never a disk path.
const {inflateRawSync,crc32}=require('node:zlib');
const {coordinates}=require('./subtitles');
const MAX_TEXT=5*1024*1024;
const invalid=()=>{throw Error('压缩包不完整或格式不支持，请手动下载')};
const textExtension=name=>name.match(/\.(srt|vtt|ssa|ass)$/i)?.[1]?.toLowerCase();
function zipEntries(b){
  if(b.length<22||b.length>32*1024*1024)invalid();
  let end=b.length-22;
  const last=Math.max(0,end-65535);
  while(end>=last&&(b.readUInt32LE(end)!==0x06054b50||end+22+b.readUInt16LE(end+20)!==b.length))end--;
  if(end<last||b.readUInt32LE(end+4)!==0)invalid();
  const total=b.readUInt16LE(end+10),central=b.readUInt32LE(end+16);
  if(!total||total>512||total!==b.readUInt16LE(end+8)||central+b.readUInt32LE(end+12)!==end)invalid();
  let p=central;
  const entries=[];
  for(let i=0;i<total;i++){
    if(p+46>end||b.readUInt32LE(p)!==0x02014b50)invalid();
    const flags=b.readUInt16LE(p+8),method=b.readUInt16LE(p+10),crc=b.readUInt32LE(p+16);
    const length=b.readUInt32LE(p+20),size=b.readUInt32LE(p+24),count=b.readUInt16LE(p+28);
    const attr=b.readUInt32LE(p+38),offset=b.readUInt32LE(p+42);
    const next=p+46+count+b.readUInt16LE(p+30)+b.readUInt16LE(p+32);
    if(next>end||!count||count>1024||b.readUInt16LE(p+34))invalid();
    const raw=b.subarray(p+46,p+46+count);
    p=next;
    let name;
    try{name=new TextDecoder('utf-8',{fatal:true}).decode(raw)}
    catch{if(flags&2048)invalid();name=new TextDecoder('gb18030').decode(raw)}
    name=name.normalize('NFKC').replaceAll('\\','/');
    if(/(^\/|[:\x00-\x1f]|\uFFFD|(?:^|\/)\.\.(?:\/|$))/.test(name))invalid();
    const ext=textExtension(name);
    if(!ext||/(^|\/)(__MACOSX|[.])/.test(name))continue;
    if(flags&1||![0,8].includes(method)||((attr>>>28)===10)||!length||!size||size>MAX_TEXT||size>length*250)invalid();
    if(offset+30>central||b.readUInt32LE(offset)!==0x04034b50||b.readUInt16LE(offset+8)!==method||
       b.readUInt16LE(offset+6)!==flags||b.readUInt16LE(offset+26)!==count||
       !raw.equals(b.subarray(offset+30,offset+30+count)))invalid();
    const at=offset+30+count+b.readUInt16LE(offset+28);
    if(at+length>central)invalid();
    entries.push({name,ext,read(){
      let bytes=b.subarray(at,at+length);
      if(method===8){try{bytes=inflateRawSync(bytes,{maxOutputLength:MAX_TEXT})}catch{invalid()}}
      if(bytes.length!==size||crc32(bytes)!==crc)invalid();
      return bytes;
    }});
  }
  if(p!==end)invalid();
  return entries;
}
function decoded(bytes,ext){
  if(!bytes.length||bytes.length>MAX_TEXT)throw Error('字幕文件大小不适合直接载入');
  let body;
  try{
    const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
    body=new TextDecoder(encoding,{fatal:true}).decode(bytes);
  }catch{body=new TextDecoder('gb18030').decode(bytes)}
  const sample=body.slice(0,65536).trimStart();
  const valid=ext==='ass'||ext==='ssa'
      ? /^\[Script Info\]/i.test(sample)&&/^\[Events\]/im.test(body)&&/^Dialogue\s*:/im.test(body)&&!/^\[(?:Fonts|Graphics)\]/im.test(body)
      : (ext!=='vtt'||/^WEBVTT\b/.test(sample))&&/^(?:\d{1,3}:)?\d\d:\d\d[.,]\d{2,3}\s*-->\s*(?:\d{1,3}:)?\d\d:\d\d[.,]\d{2,3}/m.test(sample);
  if(!valid||body.includes('\0')||/^(?:#EXTM3U|<!doctype|<html|<\?xml|#EXT-X-)/im.test(sample))
    throw Error('文件内容无法确认为可读字幕，请手动检查');
  return Buffer.from(body,'utf8');
}
function chooseTrack(file,item,hit,language='all'){
  const direct=textExtension(file.filename);
  const candidates=direct?[{name:'',ext:direct,read:()=>file.bytes}]:
    /\.zip$/i.test(file.filename)?zipEntries(file.bytes):[];
  if(!candidates.length)throw Error('支持直载 SRT、ASS、SSA、VTT 及其 ZIP 字幕包，其他格式请手动下载');
  const expected=item.type==='Episode'&&Number.isInteger(item.indexNumber)?item.indexNumber:null;
  const season=Number.isInteger(item.parentIndexNumber)?item.parentIndexNumber:null;
  const provider=coordinates([hit.title,hit.release].join(' '));
  const select=[];
  for(const entry of candidates){
    const name=entry.name;
    const c=coordinates(name.replace(/\b(\d{1,2})x(\d{1,3})\b/ig,'S$1E$2')
      .replace(/(?:^|\/)Season[ ._-]*(\d+)\//ig,'/S$1/'));
    if(!c.episodes.length){
      const simple=name.match(/(?:^|\/)[[(]?(\d{1,3})(?:[)\]]|[ ._-])/);
      if(simple)c.episodes.push(Number(simple[1]));
    }
    if(expected!==null){
      if(season!=null&&c.seasons.some(n=>n!==season))continue;
      if(c.episodes.length){
        if(!c.episodes.includes(expected)||c.episodes.some(n=>n!==expected)||c.ranges.length)continue;
      }else if(!provider.episodes.includes(expected)||provider.ranges.length||provider.episodes.some(n=>n!==expected))continue;
      if(season!=null&&!c.seasons.includes(season)&&!(provider.seasons.length&&provider.seasons.every(n=>n===season)))continue;
    }else if(c.episodes.length||provider.episodes.length)continue;
    const bilingual=/双语|雙語|双字|中英|(?:chs|cht)[ ._-]*(?:eng|en)/i.test(name);
    const zh=bilingual||/中文|简体|簡體|繁體|繁体|(?:^|[ ._-])(?:zh|chi|zho|chs|cht|sc|tc)(?:[ ._-]|$)/i.test(name);
    const foreign=/(?:^|[ ._-])(?:en|eng|de|fr|ja|jp|jpn|ko|kor|es)(?:[ ._-]|$)/i.test(name);
    if(language!=='all'&&foreign&&!zh)continue;
    const score=(c.seasons.length?50:0)+(c.episodes.length?100:0)+(zh?12:foreign?-4:0)+
      (bilingual&&language==='bilingual'?10:0)+(/简体|簡體|chs|zh-hans/i.test(name)?3:0);
    select.push({...entry,score});
  }
  select.sort((a,b)=>b.score-a.score);
  if(!select.length||select[0].score===select[1]?.score)
    throw Error('无法唯一确定当前影片或本集对应的字幕，请手动选择');
  const chosen=select[0];
  return {bytes:decoded(chosen.read(),chosen.ext),ext:chosen.ext};
}
module.exports={chooseTrack};
