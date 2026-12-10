/* รูปหลักฐานจำเป็นสำหรับฟอร์มงาน: ตรวจเนื้อหาไฟล์ก่อนส่งเข้าคิว ไม่เชื่อเพียงชื่อไฟล์ */
(function(root){'use strict';
 // ขีดจำกัดนับจากไบต์ภาพจริง; Base64 มีขนาดใหญ่กว่าไบต์ต้นฉบับประมาณหนึ่งในสาม
 const MAX=5*1024*1024;
 function fail(message){const e=Error(message);e.code='PHOTO_REQUIRED';throw e;}
 // ตรวจชนิด MIME โครงสร้าง Base64 ขนาดจริง และลายเซ็นต้นไฟล์ก่อนคืนภาพเดิม
 function validate(file){
  if(!file||typeof file.base64!=='string'||!file.base64.length)fail('กรุณาแนบรูปหลักฐานอย่างน้อย 1 รูปก่อนส่งข้อมูล');
  if(!['image/jpeg','image/png','image/webp'].includes(file.mimeType))fail('ใช้รูป JPG PNG หรือ WEBP เท่านั้น');
  if(file.base64.length>Math.ceil(MAX/3)*4||file.base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(file.base64))fail('ข้อมูลรูปไม่ถูกต้อง หรือรูปมีขนาดเกิน 5 MB');
  let raw;try{raw=root.atob(file.base64);}catch(_){fail('อ่านเนื้อหารูปไม่ได้ กรุณาเลือกไฟล์รูปใหม่');}
  if(!raw.length||raw.length>MAX)fail('รูปต้องมีข้อมูลและขนาดไม่เกิน 5 MB');
 // อ่านเพียงส่วนหัวเพื่อแยก JPG/PNG/WEBP; ไม่ถือว่านามสกุลไฟล์เป็นหลักฐานชนิดภาพ
  const bytes=Array.from(raw.slice(0,12),c=>c.charCodeAt(0));
  const match=file.mimeType==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:file.mimeType==='image/png'?bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':raw.slice(0,4)==='RIFF'&&raw.slice(8,12)==='WEBP';
  if(!match)fail('เนื้อหาไฟล์ไม่ตรงกับชนิดรูป กรุณาแนบไฟล์ภาพจริง');
  return file;
 }
 // บีบเฉพาะไฟล์รูปที่ผู้ใช้เลือกใหม่; ไม่แตะเอกสารหรือรูปเดิมในระบบ
 const PHOTO_LIMIT=55*1024, MAX_PIXELS=65000000, DEFAULT_TYPES=['image/jpeg','image/png','image/webp'];
 const prepared=new WeakMap();
 function photoError(message,photoCode='read'){return Object.assign(Error(message),{code:'PHOTO_VALIDATION',photoCode});}
 function fileReader(blob,kind){
  return new Promise((resolve,reject)=>{
   const reader=new root.FileReader();
   const done=(error)=>{clearTimeout(timer);reader.onload=reader.onerror=reader.onabort=null;if(error)reject(error);else resolve(reader.result);};
   const timer=setTimeout(()=>{done(photoError('อ่านรูปใช้เวลานาน กรุณาเลือกไฟล์ใหม่'));try{reader.abort();}catch(_){}},15000);
   reader.onload=()=>done();
   reader.onerror=reader.onabort=()=>done(photoError('อ่านรูปไม่ได้ กรุณาเลือกไฟล์ใหม่'));
   try{if(kind==='bytes')reader.readAsArrayBuffer(blob);else reader.readAsDataURL(blob);}catch(_){done(photoError('อ่านรูปไม่ได้ กรุณาเลือกไฟล์ใหม่'));}
  });
 }
 function typeOf(bytes){
  const ascii=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
  if(ascii(0)==='RIFF'&&ascii(8)==='WEBP')return 'image/webp';
  if(ascii(4)==='ftyp'){
   const brands=Array.from({length:Math.floor((bytes.length-8)/4)},(_,i)=>8+4*i).filter(i=>i!==12).map(ascii);
   if(!brands.some(x=>x==='avif'||x==='avis')&&brands.some(x=>['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1'].includes(x)))return 'image/heic';
  }
  return '';
 }
 async function decode(blob,type){
  // Decode local bytes directly, including EXIF rotation, under strict img-src CSP.
  if(typeof root.createImageBitmap==='function'){
   try{
    const image=await root.createImageBitmap(blob,{imageOrientation:'from-image'});
    return {image,release:()=>image.close()};
   }catch(_){/* Some phones only decode their camera format through Image. */}
  }
  const dataUrl=await fileReader(blob,'url');
  return new Promise((resolve,reject)=>{
   const image=new root.Image();
   const release=()=>{image.removeAttribute('src');};
   const done=(error)=>{clearTimeout(timer);image.onload=image.onerror=null;if(error){release();reject(error);}else resolve({image,release});};
   const failure=()=>photoError(type==='image/heic'?'เครื่องนี้เปิดรูป HEIC ไม่ได้ กรุณาเลือก JPG หรือ PNG':'เปิดรูปนี้ไม่ได้ กรุณาเลือกไฟล์ที่เปิดดูได้หรือถ่ายใหม่',type==='image/heic'?'heic':'read');
   const timer=setTimeout(()=>done(failure()),15000);
   image.onerror=()=>done(failure());image.onload=()=>done();image.src=dataUrl;
  });
 }
 function jpeg(canvas,quality){
  return new Promise((resolve,reject)=>{
   const failed=()=>photoError('ย่อรูปไม่สำเร็จ กรุณาลองเลือกรูปใหม่หรือย่อก่อนแนบ');
   const timer=setTimeout(()=>reject(failed()),10000);
   try{canvas.toBlob(blob=>{clearTimeout(timer);if(!blob||!blob.size||blob.type!=='image/jpeg')reject(failed());else resolve(blob);},'image/jpeg',quality);}
   catch(_){clearTimeout(timer);reject(failed());}
  });
 }
 async function shrink(image){
  const canvas=root.document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw photoError('อุปกรณ์ย่อรูปไม่ได้ กรุณาลองเลือกรูปใหม่หรือย่อก่อนแนบ');
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height,edge=Math.max(w,h),floor=Math.min(edge,320);
  let next=Math.min(edge,1560);
  try{
   for(let round=0;round<9;round++){
    const scale=next/edge;
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    let low=next<=floor?.35:.58,high=.96;
    const top=await jpeg(canvas,high);
    if(top.size<=PHOTO_LIMIT)return top;
    let best=await jpeg(canvas,low);
    if(best.size<=PHOTO_LIMIT){
     // คงขนาดภาพและหาคุณภาพสูงสุดที่ยังไม่เกินเป้าหมาย
     for(let j=0;j<4;j++){const mid=(low+high)/2,trial=await jpeg(canvas,mid);if(trial.size<=PHOTO_LIMIT){best=trial;low=mid;}else high=mid;}
     return best;
    }
    if(next<=floor)break;
    next=Math.max(floor,Math.floor(next*Math.min(.88,Math.max(.66,Math.sqrt(PHOTO_LIMIT/best.size)*.98))));
   }
  }finally{canvas.width=1;canvas.height=1;}
  throw photoError('ย่อรูปให้ไม่เกิน 55 KB ไม่ได้ กรุณาเลือกภาพอื่นหรือย่อก่อนแนบ','dimensions');
 }
 function outputName(name,type){
  const suffix={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[type],input=String(name||'photo');
  const matches={'image/jpeg':/\.jpe?g$/i,'image/png':/\.png$/i,'image/webp':/\.webp$/i};
  return matches[type].test(input)?input:(input.replace(/\.[^.]+$/,'')||'photo')+suffix;
 }
 function typeMessage(types){return 'ใช้รูป '+types.map(t=>({'image/jpeg':'JPG','image/png':'PNG','image/webp':'WEBP','image/heic':'HEIC'}[t])).join(' / ')+' ที่เปิดดูได้เท่านั้น';}
 async function preparePhoto(file,types,maxInput){
  if(!file||!file.size)throw photoError('กรุณาแนบรูปที่เปิดดูได้ก่อนส่งข้อมูล');
  if(file.size>maxInput)throw photoError('รูปต้นฉบับต้องไม่เกิน '+Math.round(maxInput/1024/1024)+' MB ต่อไฟล์ กรุณาเลือกไฟล์ที่เล็กลง','dimensions');
  const type=typeOf(new Uint8Array(await fileReader(file.slice(0,64),'bytes')));
  const declared=String(file.type||'').toLowerCase(),compatible=!declared||declared===type||declared==='application/octet-stream'||
   (type==='image/jpeg'&&declared==='image/jpg')||(type==='image/heic'&&/^image\/hei[cf](?:-sequence)?$/.test(declared));
  if(!types.includes(type)||!compatible)throw photoError(typeMessage(types),'type');
  const typed=file.type===type?file:file.slice(0,file.size,type);
  const {image,release}=await decode(typed,type);
  try{
   const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
   if(!w||!h||w*h>MAX_PIXELS)throw photoError('รูปนี้มีความละเอียดสูงเกินไป กรุณาเลือกภาพที่เล็กลง','dimensions');
   // คงไฟล์เล็กเดิมโดยไม่เพิ่มขนาด; HEIC ต้องส่งเป็น JPEG ตามชนิดที่ชีตรับ
   const blob=type!=='image/heic'&&file.size<=PHOTO_LIMIT?typed:await shrink(image);
   const url=await fileReader(blob,'url'),base64=String(url).split(',')[1];
   if(!base64||blob.size>PHOTO_LIMIT)throw photoError('ย่อรูปนี้ไม่สำเร็จ กรุณาเลือกภาพใหม่');
   return validate({name:outputName(file.name,blob.type),mimeType:blob.type,base64});
  }finally{release();}
 }
 function read(file,{types=DEFAULT_TYPES,maxInput=MAX}={}){
  if(!file||typeof file!=='object')return Promise.reject(photoError('กรุณาแนบรูปที่เปิดดูได้ก่อนส่งข้อมูล'));
  const key=types.join(',')+':'+maxInput;
  let variants=prepared.get(file);
  if(!variants){variants=new Map();prepared.set(file,variants);}
  if(!variants.has(key)){const work=preparePhoto(file,types,maxInput).catch(e=>{variants.delete(key);throw e;});variants.set(key,work);}
  return variants.get(key);
 }
 // รองรับทั้ง imageBase64 ของฟอร์มเดิมและ photos ของฟอร์มใหม่ โดยจำกัดจำนวนภาพรวม
 function payload(data){const images=[];if(data.imageBase64)images.push({name:data.imageName,mimeType:data.mimeType,base64:data.imageBase64});if(Array.isArray(data.photos))images.push(...data.photos);if(images.length>3)fail('แนบได้ไม่เกิน 3 รูป');images.forEach(validate);return data;}
 async function readMany(files){const list=Array.from(files||[]);if(list.length>3)fail('แนบได้ไม่เกิน 3 รูป');const results=[];for(const file of list)results.push(await read(file));return results;}
 root.HubFormPhoto={validate,read,readMany,payload};if(typeof module!=='undefined')module.exports=root.HubFormPhoto;
})(typeof window==='undefined'?globalThis:window);
