'use strict';
const $=id=>document.getElementById(id);
// Older cached HTML may not contain the new timeline. Create it before binding events.
if(!$('eventControls')){const controls=document.createElement('span');controls.id='eventControls';controls.hidden=true;controls.style.cssText='display:flex;align-items:center;gap:4px';document.querySelector('footer').insertBefore(controls,$('notice'));}
if(!$('eventProgress')){const slider=document.createElement('input');slider.id='eventProgress';slider.type='range';slider.min='0';slider.max='100';slider.step='0.1';slider.value='0';slider.style.width='120px';slider.setAttribute('aria-label','Posición del evento');$('eventControls').appendChild(slider);}
if(!$('eventTime')){const label=document.createElement('span');label.id='eventTime';label.textContent='0 / 100 s';$('eventControls').appendChild(label);}

let map=null,route=null,marker=null,baseLayer=null,baseName='',geoFailed=false;
const GEO_CREDIT='Eusko Jaurlaritza / Gobierno Vasco. geoEuskadi';
const OSM_CREDIT='© OpenStreetMap contributors';
const GEO_URL='https://www.geo.euskadi.eus/geoeuskadi/rest/services/U11/WMTS_ORTO/MapServer/WMTS/tile/1.0.0/U11_WMTS_ORTO/default/GoogleMapsCompatible/{z}/{y}/{x}.png';
const GEO_LABELS=GEO_URL.replaceAll('WMTS_ORTO','WMTS_HIBRIDO');
let labelsLayer=null;
const OSM_URL='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
function inGeo(p){return p&&p.lat>42.40&&p.lat<43.55&&p.lon>-3.5&&p.lon<-1.65}
function selectBase(name){if(!map||baseName===name)return;if(baseLayer)map.removeLayer(baseLayer);if(labelsLayer){map.removeLayer(labelsLayer);labelsLayer=null}baseName=name;const geo=name==='geo';const layer=L.tileLayer(geo?GEO_URL:OSM_URL,{maxNativeZoom:19,maxZoom:21,attribution:geo?GEO_CREDIT:OSM_CREDIT});baseLayer=layer;layer.on('tileerror',()=>{if(geo&&baseLayer===layer){geoFailed=true;selectBase('osm');note('GeoEuskadi no disponible; usando OpenStreetMap')}});layer.addTo(map);if(geo){labelsLayer=L.tileLayer(GEO_LABELS,{maxNativeZoom:19,maxZoom:21,zIndex:2});labelsLayer.on('tileerror',()=>{if(baseName==='geo'){geoFailed=true;selectBase('osm');note('Mapa híbrido no disponible; usando OpenStreetMap')}});labelsLayer.addTo(map);}}

function initMap(){if(map||!window.L)return;try{map=L.map('map',{zoomControl:false}).setView([43.263,-2.935],19);selectBase('geo');route=L.polyline([],{color:'#1683bd',weight:5}).addTo(map);marker=L.circleMarker([43.263,-2.935],{radius:7,color:'white',fillColor:'#1683bd',fillOpacity:1});draw(points,lastPosition)}catch(e){map=null;note('Mapa no disponible: '+e.message)}}
let active=false,starting=false,session='',stream=null,rec=null,chunks=[],points=[],lastRace=0,bleDevice=null,watch=null,wake=null,view='live',latest=null,objectUrl=null,playPoints=[],hold=null,held=false,savePending=false,stopPending=false,startAt=0,bufferStart=0,lastPosition=null,db;
const note=s=>$('notice').textContent=s;
const dbReady=new Promise((resolve,reject)=>{const r=indexedDB.open('ad-replay',1);r.onupgradeneeded=()=>r.result.createObjectStore('events',{keyPath:'id'});r.onsuccess=()=>{db=r.result;resolve(db)};r.onerror=()=>reject(r.error)});
async function store(e){await dbReady;return new Promise((ok,no)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').put(e);tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error)})}
async function events(){await dbReady;return new Promise((ok,no)=>{const r=db.transaction('events').objectStore('events').getAll();r.onsuccess=()=>ok(r.result.sort((a,b)=>b.created-a.created));r.onerror=()=>no(r.error)})}
function point(lat,lon,speed,source,accuracy){const t=performance.now();if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;if(source==='RaceBox')lastRace=t;else if(lastRace&&t-lastRace<2500)return;const p={t,lat,lon,speed:Number.isFinite(speed)?speed:null,source,accuracy};lastPosition=p;if(active){points.push(p);points=points.filter(x=>x.t>=t-115000)}$('gps').textContent=source+(p.speed===null?'':' · '+Math.round(p.speed)+' km/h')+(source==='GPS interno'&&accuracy?' · ±'+Math.round(accuracy)+' m':'');if(view==='live')draw(points,p)}
function draw(data,p){if(!map||!route||!marker)return;route.setLatLngs(data.map(x=>[x.lat,x.lon]));if(p){selectBase(!geoFailed&&inGeo(p)?'geo':'osm');marker.setLatLng([p.lat,p.lon]);if(!map.hasLayer(marker))marker.addTo(map);map.setView([p.lat,p.lon],19,{animate:false})}else if(map.hasLayer(marker)){map.removeLayer(marker)}}
function gpsStart(retry=false){if(!navigator.geolocation){note('GPS interno no disponible');return}if(retry&&watch!==null){navigator.geolocation.clearWatch(watch);watch=null}if(watch!==null)return;$('gps').textContent='Buscando ubicación…';watch=navigator.geolocation.watchPosition(p=>{point(p.coords.latitude,p.coords.longitude,p.coords.speed===null?null:p.coords.speed*3.6,'GPS interno',p.coords.accuracy);if($('gpsRetry'))$('gpsRetry').hidden=true},e=>{if(lastRace&&performance.now()-lastRace<=2500)return;$('gps').textContent=e.code===1?'GPS: permiso denegado':'GPS: buscando señal';if($('gpsRetry'))$('gpsRetry').hidden=false;if(e.code===1){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;note('Activa el permiso de ubicación del navegador y pulsa Activar GPS.')}},{enableHighAccuracy:true,maximumAge:0,timeout:15000})}
let pending=new Uint8Array();
function parse(chunk){const x=new Uint8Array(pending.length+chunk.length);x.set(pending);x.set(chunk,pending.length);let i=0;while(i+6<=x.length){if(x[i]!==181||x[i+1]!==98){i++;continue}const n=x[i+4]+256*x[i+5];if(n>1024){i++;continue}if(i+n+8>x.length)break;let a=0,b=0;for(let j=i+2;j<i+6+n;j++){a=(a+x[j])&255;b=(b+a)&255}if(a===x[i+6+n]&&b===x[i+7+n]&&x[i+2]===255&&x[i+3]===1&&n===80){const d=new DataView(x.buffer,i+6,n);if(d.getUint8(20)>=3)point(d.getInt32(28,true)/1e7,d.getInt32(24,true)/1e7,d.getInt32(48,true)*.0036,'RaceBox',null)}i+=n+8}pending=x.slice(i)}
$('ble').onclick=async()=>{gpsStart(true);if(!navigator.bluetooth){note('Bluetooth web no disponible; usando GPS interno');return}try{const svc='6e400001-b5a3-f393-e0a9-e50e24dcca9e';bleDevice=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'RaceBox'},{namePrefix:'Racebox'}],optionalServices:[svc]});bleDevice.addEventListener('gattserverdisconnected',()=>{lastRace=0;note('RaceBox desconectado; GPS interno activo')});const server=await bleDevice.gatt.connect();const service=await server.getPrimaryService(svc);const ch=await service.getCharacteristic('6e400003-b5a3-f393-e0a9-e50e24dcca9e');pending=new Uint8Array();ch.addEventListener('characteristicvaluechanged',e=>{const d=e.target.value;parse(new Uint8Array(d.buffer,d.byteOffset,d.byteLength))});await ch.startNotifications();note('RaceBox conectado; esperando posición válida')}catch(e){lastRace=0;note('No se pudo conectar RaceBox; GPS interno activo')}};
setInterval(()=>{if(lastRace&&performance.now()-lastRace>2500){lastRace=0;$('gps').textContent='GPS interno · esperando posición'}},1000);
async function lock(){try{if(navigator.wakeLock&&active&&!document.hidden)wake=await navigator.wakeLock.request('screen')}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(active){if(document.hidden)note('Aviso: el navegador puede interrumpir la grabación');else lock()}});
function show(v){view=v;$('eventControls').hidden=v!=='event';if(v!=='event'){playGeneration++;stopPartTimer();}$('main').hidden=v==='library';$('library').hidden=v!=='library';$('live').hidden=v==='event';$('play').hidden=v!=='event';$('last').hidden=v!=='live';$('lib').hidden=v!=='live';$('back').hidden=v==='live';if(v!=='event'){$('play').pause();$('play').removeAttribute('src');$('play').load();if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null}if(v==='live'){draw(points,lastPosition);$('live').play().catch(()=>{})}setTimeout(()=>{if(map)map.invalidateSize()},100)}
// Record independent short MP4/WebM files. Each rotation starts a new recorder.
// This is a prototype: rotation can introduce gaps. Events retain a playlist, not a joined MP4.
let segmentTimer=null,segments=[],segmentStart=0,recordMime='';
function makeRecorder(){const mime=['video/webm;codecs=vp8','video/webm','video/mp4'].find(x=>MediaRecorder.isTypeSupported(x));return mime?new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2000000}):new MediaRecorder(stream)}
function beginSegment(){if(!active)return;const r=makeRecorder();rec=r;const parts=[];const begin=performance.now();segmentStart=begin;r.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};r.onerror=()=>note('Error de grabación');r.onstop=()=>{const end=performance.now();const blob=new Blob(parts,{type:r.mimeType||recordMime});if(blob.size)segments.push({start:begin,end,blob});segments=segments.filter(s=>s.end>=end-115000);void flushIncidents(!active);if(active&&!stopPending){try{beginSegment()}catch(e){note('Error al reanudar captura');finish()}}};r.start();recordMime=r.mimeType;segmentTimer=setTimeout(()=>{if(r.state==='recording')r.stop()},5000)}
async function start(){if(exporting){note('Espera a que termine la exportación');return}if(active||starting||flushing||incidents.length)return;starting=true;try{if(!window.isSecureContext)throw Error('Abre la aplicación mediante HTTPS');if(!navigator.mediaDevices)throw Error('Cámara no disponible en este navegador');note('Solicitando permiso de cámara…');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});$('live').srcObject=stream;await $('live').play();gpsStart();if(!window.MediaRecorder)throw Error('Grabación no compatible');await dbReady;session=new Date().toISOString();segments=[];points=[];latest=null;active=true;stopPending=false;startAt=performance.now();beginSegment();gpsStart();lock();$('rec').textContent='● REC';$('mark').textContent='Incidencia';if($('stop'))$('stop').hidden=false;note('Clase iniciada')}catch(e){active=false;if(stream)stream.getTracks().forEach(t=>t.stop());note('No se pudo iniciar: '+e.name+' — '+e.message)}finally{starting=false}}
const incidents=[];let flushing=false;
function save(){if(!active||flushing)return;const mark=performance.now();if(mark-startAt<50000){note('Espera '+Math.ceil((50000-mark+startAt)/1000)+' s para disponer de los 50 segundos previos');return}if(incidents.length>=4){note('Hay cuatro incidencias en curso');return}incidents.push({id:crypto.randomUUID(),session,mark,created:Date.now(),mapSource:baseName});note('Incidencia marcada · capturando 50 segundos posteriores')}
async function flushIncidents(force=false){if(flushing)return;flushing=true;try{const available=segments.at(-1)?.end||0;for(const event of [...incidents]){const target=event.mark+50000;if(!force&&available<target)continue;const from=event.mark-50000,end=Math.min(target,available);incidents.splice(incidents.indexOf(event),1);try{const selected=segments.filter(s=>s.end>from&&s.start<end).map(s=>({blob:s.blob,start:s.start-from,end:s.end-from}));if(!selected.length||selected[0].start>500||end<=event.mark)throw Error('Búfer incompleto');const incomplete=end<target||selected.some((s,i)=>i>0&&s.start-selected[i-1].end>500);const e={id:event.id,session:event.session,created:event.created,windowStart:event.created-50000,duration:end-from,markOffset:50000,incomplete,mapSource:event.mapSource,segments:selected,points:points.filter(p=>p.t>=from&&p.t<=end).map(p=>({...p,t:p.t-from}))};await store(e);latest=e;note(incomplete?'Incidencia incompleta guardada':'Incidencia guardada · 100 s');if(view==='library')library()}catch(err){note('No se pudo guardar: '+err.message)}}}finally{flushing=false}}
function finish(){if(!active)return;active=false;stopPending=true;clearTimeout(segmentTimer);if(rec&&rec.state==='recording')rec.stop();else void flushIncidents(true);if(stream)stream.getTracks().forEach(t=>t.stop());$('live').srcObject=null;if(watch!==null){navigator.geolocation.clearWatch(watch);watch=null}if(wake)wake.release().catch(()=>{});$('rec').textContent='Detenido';$('mark').textContent='Iniciar clase';if($('stop'))$('stop').hidden=true;note('Clase finalizada')}
let partIndex=0,playingEvent=null,playGeneration=0,partTimer=null,partLoading=false;
function stopPartTimer(){clearInterval(partTimer);partTimer=null}
function updatePosition(t){if(!playingEvent)return;t=Math.max(0,Math.min(playingEvent.duration,t));$('eventProgress').value=t/1000;$('eventTime').textContent=Math.floor(t/1000)+' / '+Math.round(playingEvent.duration/1000)+' s'+(playingEvent.markOffset!=null?' · marca 50 s':'');let p=playPoints[0];for(const x of playPoints){if(x.t>t)break;p=x}if(p)draw(playPoints,p)}
function playPart(i,offset){stopPartTimer();if(view!=='event'||!playingEvent)return;const video=$('play');if(i>=playingEvent.segments.length){updatePosition(playingEvent.duration);return}const generation=++playGeneration;partIndex=i;partLoading=true;const s=playingEvent.segments[i];video.onended=null;video.onloadedmetadata=null;video.onerror=null;video.pause();if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(s.blob);video.src=objectUrl;const target=Math.max(0,offset??-s.start/1000);let advanced=false;const next=()=>{if(advanced||generation!==playGeneration||view!=='event')return;advanced=true;stopPartTimer();if(i+1<playingEvent.segments.length&&s.end<playingEvent.duration)playPart(i+1,0);else{video.pause();updatePosition(playingEvent.duration)}};
 video.onerror=()=>{if(generation===playGeneration){note('Error en fragmento '+(i+1));next()}};
 video.onended=next;
 video.onloadedmetadata=()=>{if(generation!==playGeneration)return;if(target>0){try{video.currentTime=target}catch(e){}}partLoading=false;video.play().catch(()=>{note('Pulsa reproducir para continuar')});partTimer=setInterval(()=>{if(generation!==playGeneration||view!=='event'){stopPartTimer();return}if(partLoading||video.paused)return;const t=s.start+video.currentTime*1000;updatePosition(t);if(t>=playingEvent.duration||video.currentTime*1000>=s.end-s.start+100)next()},100)};
 video.load();
}
$('play').ontimeupdate=()=>{if(view==='event'&&playingEvent&&!partLoading){const s=playingEvent.segments[partIndex];if(s)updatePosition(s.start+$('play').currentTime*1000)}};
function play(e){playingEvent=e;playPoints=e.points;show('event');$('eventControls').hidden=false;$('eventProgress').max=e.duration/1000;updatePosition(0);draw(playPoints,playPoints[0]);playPart(0)}
$('eventProgress').onchange=()=>{if(!playingEvent)return;const t=Number($('eventProgress').value)*1000;let i=playingEvent.segments.findIndex(s=>s.end>t);if(i<0)i=playingEvent.segments.length-1;playPart(i,Math.max(0,(t-playingEvent.segments[i].start)/1000))};

let exporting=false,libraryGeneration=0;
const exportCache=new Map();
function eventName(e){return 'ADReplay_'+new Date(e.created).toISOString().replace(/[:.]/g,'-')+'_'+String(e.id).slice(0,8)}
function gpxFile(e){const valid=(e.points||[]).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180&&Number.isFinite(p.t));if(!valid.length)return null;const t0=e.windowStart??(e.created-e.duration);const xml='<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="AD Replay" xmlns="http://www.topografix.com/GPX/1/1"><metadata><time>'+new Date(t0).toISOString()+'</time></metadata><trk><name>'+eventName(e)+'</name><trkseg>'+valid.map(p=>'<trkpt lat="'+p.lat+'" lon="'+p.lon+'"><time>'+new Date(t0+p.t).toISOString()+'</time></trkpt>').join('')+'</trkseg></trk></gpx>';return new File([xml],eventName(e)+'.gpx',{type:'application/gpx+xml'})}
function downloadFile(f){const u=URL.createObjectURL(f);const a=document.createElement('a');a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}
function waitMedia(v,event,action,ms=12000){return new Promise((ok,no)=>{let timer;const clean=()=>{clearTimeout(timer);v.removeEventListener(event,done);v.removeEventListener('error',bad)};const done=()=>{clean();ok()};const bad=()=>{clean();no(Error('No se pudo leer el vídeo ('+event+')'))};v.addEventListener(event,done,{once:true});v.addEventListener('error',bad,{once:true});timer=setTimeout(bad,ms);try{action()}catch(e){clean();no(e)}})}

async function prepareExportMap(e,progress){
 const pts=(e.points||[]).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Number.isFinite(p.t)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180).sort((a,b)=>a.t-b.t);
 if(!pts.length)throw Error('Esta incidencia no contiene GPS. No se puede reconstruir el mapa real.');
 const z=19,n=2**z,world=n*256,W=640,H=720;
 function project(p){const a=Math.max(-85.05112878,Math.min(85.05112878,p.lat))*Math.PI/180;return {x:(p.lon+180)/360*world,y:(1-Math.asinh(Math.tan(a))/Math.PI)/2*world}}
 const path=pts.map(p=>({...project(p),t:p.t,speed:p.speed,source:p.source}));
 const keys=new Map(),tiles=new Map();
 function range(p,cb){for(let y=Math.floor((p.y-H/2)/256);y<=Math.floor((p.y+H/2)/256);y++)for(let x=Math.floor((p.x-W/2)/256);x<=Math.floor((p.x+W/2)/256);x++){if(y<0||y>=n)continue;const xx=((x%n)+n)%n;cb(x,y,xx+'/'+y)}}
 for(const p of path)range(p,(x,y,k)=>keys.set(k,true));
 if(keys.size>240)throw Error('El recorrido requiere demasiadas teselas; revisa los saltos de GPS.');
 let useGeo=e.mapSource==='geo'||(!e.mapSource&&pts.every(inGeo));let credit=useGeo?GEO_CREDIT:OSM_CREDIT;let queue=[...keys.keys()];let done=0;
 // Fetch only tiles needed for this saved event, at normal street zoom.
 async function worker(){while(queue.length){const k=queue.shift();const img=new Image();img.crossOrigin='anonymous';await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('Tiempo agotado al cargar OpenStreetMap')),15000);img.onload=()=>{clearTimeout(timer);ok()};img.onerror=()=>{clearTimeout(timer);no(Error('No se pudo cargar OpenStreetMap. Comprueba internet.'))};const [x,y]=k.split('/');img.src=(useGeo?GEO_URL:OSM_URL).replace('{z}',z).replace('{x}',x).replace('{y}',y)});if(useGeo){const labels=new Image();labels.crossOrigin='anonymous';await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('Tiempo agotado al cargar etiquetas')),15000);labels.onload=()=>{clearTimeout(timer);ok()};labels.onerror=()=>{clearTimeout(timer);no(Error('Etiquetas no disponibles'))};const [x,y]=k.split('/');labels.src=GEO_LABELS.replace('{z}',z).replace('{x}',x).replace('{y}',y)});const tile=document.createElement('canvas');tile.width=tile.height=256;const c=tile.getContext('2d');c.drawImage(img,0,0,256,256);c.drawImage(labels,0,0,256,256);tiles.set(k,tile)}else tiles.set(k,img);progress(Math.round(++done/keys.size*100));}}
 if(useGeo){try{while(queue.length)await worker()}catch(err){useGeo=false;credit=OSM_CREDIT;tiles.clear();queue=[...keys.keys()];done=0;note('GeoEuskadi no disponible para exportación; usando OpenStreetMap');await worker()}}else await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));
 let idx=0;
 return function drawMap(ctx,t){
  while(idx+1<path.length&&path[idx+1].t<=t)idx++;
  while(idx>0&&path[idx].t>t)idx--;
  const p=path[idx],q=path[Math.min(idx+1,path.length-1)],f=q.t>p.t?Math.max(0,Math.min(1,(t-p.t)/(q.t-p.t))):0;
  const center={x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f};
  const left=center.x-W/2,top=center.y-H/2;
  ctx.save();ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();ctx.fillStyle='#e7ebe3';ctx.fillRect(0,0,W,H);
  range(center,(x,y,k)=>{const img=tiles.get(k);if(img)ctx.drawImage(img,Math.round(x*256-left),Math.round(y*256-top),256,256)});
  ctx.beginPath();path.forEach((v,i)=>{const x=v.x-left,y=v.y-top;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle='#ffffff';ctx.lineWidth=8;ctx.stroke();ctx.strokeStyle='#1683bd';ctx.lineWidth=5;ctx.stroke();
  if(t>=path[0].t&&t<=path[path.length-1].t+3000){ctx.beginPath();ctx.arc(W/2,H/2,8,0,Math.PI*2);ctx.fillStyle='#1683bd';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke()}
  ctx.fillStyle='rgba(255,255,255,.92)';ctx.fillRect(10,10,220,36);ctx.font='bold 17px sans-serif';ctx.fillStyle='#142630';ctx.fillText(t<path[0].t||t>path[path.length-1].t+3000?'GPS sin muestra':(Number.isFinite(p.speed)?Math.round(p.speed)+' km/h · ':'')+(p.source||'GPS'),18,34);
  ctx.font='12px sans-serif';const label=credit;const width=ctx.measureText(label).width+12;ctx.fillStyle='rgba(255,255,255,.9)';ctx.fillRect(W-width,H-23,width,23);ctx.fillStyle='#142630';ctx.fillText(label,W-width+6,H-7);
  ctx.restore();
 }
}

async function exportVideo(e,progress){
 if(!e.segments||!e.segments.length)throw Error('No hay vídeo guardado');
 if(!window.MediaRecorder||!window.HTMLCanvasElement||!HTMLCanvasElement.prototype.captureStream)throw Error('Este navegador no permite unir vídeos. Prueba en Chrome de ordenador o Android.');
 const formats=['video/mp4;codecs=avc1.42001f','video/mp4','video/webm;codecs=vp8','video/webm'];
 const mime=formats.find(x=>MediaRecorder.isTypeSupported(x));
 if(!mime)throw Error('Formato de exportación no compatible');
 const drawExportMap=await prepareExportMap(e,p=>progress('Mapa '+p+' %'));let exportTime=0;
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';video.style.cssText='position:fixed;left:0;top:0;width:320px;height:180px;pointer-events:none;z-index:9998';document.body.appendChild(video);
 const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const ctx=canvas.getContext('2d');const panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;background:#142630;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:12px';const message=document.createElement('strong');message.textContent='Exportando mapa + vídeo';canvas.style.cssText='width:100%;max-height:75vh;object-fit:contain';panel.append(message,canvas);document.body.appendChild(panel);const output=canvas.captureStream(25);let encoder,url,raf,parts=[],failure=null,processed=0;
 try{
  encoder=new MediaRecorder(output,{mimeType:mime,videoBitsPerSecond:2500000});
  encoder.ondataavailable=ev=>{if(ev.data.size)parts.push(ev.data)};
  encoder.onerror=ev=>{failure=ev.error||Error('Error de codificación')};
  const paint=()=>{drawExportMap(ctx,exportTime);ctx.fillStyle='black';ctx.fillRect(640,0,640,720);if(video.readyState>=2){const w=video.videoWidth,h=video.videoHeight;if(w&&h){const k=Math.min(640/w,720/h);ctx.drawImage(video,640+(640-w*k)/2,(720-h*k)/2,w*k,h*k)}}ctx.fillStyle='#ffffff';ctx.fillRect(639,0,2,720);message.textContent='Exportando mapa + vídeo · '+Math.floor(exportTime/1000)+' / '+Math.round(e.duration/1000)+' s'};
  const sorted=e.segments.slice().sort((a,b)=>a.start-b.start);
  for(const seg of sorted){
   if(failure)throw failure;
   const lower=Math.max(0,seg.start),upper=Math.min(e.duration,seg.end);if(upper<=lower)continue;
   if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(seg.blob);
   await waitMedia(video,'loadeddata',()=>{video.src=url;video.load()});
   const from=(lower-seg.start)/1000;let to=(upper-seg.start)/1000;
   if(Number.isFinite(video.duration))to=Math.min(to,video.duration);
   if(to<=from+.02)throw Error('Un fragmento no contiene el intervalo esperado');
   if(Math.abs(video.currentTime-from)>.03)await waitMedia(video,'seeked',()=>{video.currentTime=from});
   exportTime=lower;paint();await video.play();
   if(encoder.state==='inactive')encoder.start(1000);else if(encoder.state==='paused')encoder.resume();
   await new Promise((ok,no)=>{let last=video.currentTime,changed=performance.now();const tick=()=>{if(failure){no(failure);return}const now=video.currentTime;exportTime=Math.min(e.duration,seg.start+now*1000);paint();if(now>last+.01){last=now;changed=performance.now()}progress(Math.min(99,Math.round((processed+Math.max(0,now-from)*1000)/e.duration*100)));if(video.ended||now>=to-.025){video.pause();ok();return}if(performance.now()-changed>10000){no(Error('La reproducción se ha interrumpido'));return}raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick)});
   processed+=Math.max(0,Math.min(video.currentTime,to)-from)*1000;
   if(encoder.state==='recording')encoder.pause();
  }
  if(encoder.state==='inactive'||processed<e.duration-1500)throw Error('El vídeo original está incompleto ('+Math.round(processed/1000)+' s recuperados de '+Math.round(e.duration/1000)+' s)');
  await new Promise((ok,no)=>{encoder.onstop=ok;encoder.onerror=ev=>no(ev.error||Error('Error de exportación'));encoder.stop()});
  const type=encoder.mimeType||mime,ext=type.includes('mp4')?'mp4':'webm';const f=new File(parts,eventName(e)+'_mapa-video_v021.'+ext,{type:type.split(';')[0]});if(!f.size)throw Error('Archivo vacío');const check=document.createElement('video');const checkUrl=URL.createObjectURL(f);try{await waitMedia(check,'loadedmetadata',()=>{check.src=checkUrl;check.load()});if(check.videoWidth!==1280||check.videoHeight!==720)throw Error('La exportación no tiene las dimensiones de la composición');}finally{check.removeAttribute('src');check.load();URL.revokeObjectURL(checkUrl)}progress(100);return f;
 }finally{cancelAnimationFrame(raf);if(encoder&&encoder.state!=='inactive')try{encoder.stop()}catch(_){}output.getTracks().forEach(t=>t.stop());video.pause();video.removeAttribute('src');video.load();video.remove();panel.remove();if(url)URL.revokeObjectURL(url)}
}
async function removeEvent(e){if(!confirm('¿Eliminar definitivamente esta incidencia y sus datos GPS?'))return;await dbReady;await new Promise((ok,no)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').delete(e.id);tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error)});exportCache.delete(e.id);if(latest&&latest.id===e.id)latest=null;note('Incidencia eliminada');if(view==='library')library()}
function eventRow(e,label){
 const row=document.createElement('article');row.className='eventRow';
 const open=document.createElement('button');open.textContent=label+' · '+Math.round(e.duration/1000)+' s'+(e.incomplete?' · incompleta':'');open.onclick=()=>play(e);row.append(open);
 const tools=document.createElement('div');tools.className='eventActions';row.append(tools);
 const info=document.createElement('small');row.append(info);
 const button=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;tools.append(b);return b};
 const gpx=gpxFile(e);let prepared=exportCache.get(e.id);
 const prepare=async()=>{if(prepared)return;if(active||starting){info.textContent='Finaliza la clase antes de preparar el vídeo.';return}if(exporting){info.textContent='Ya se está preparando otro vídeo.';return}exporting=true;dl.disabled=true;share.disabled=true;del.disabled=true;let lock=null;try{try{lock=await navigator.wakeLock?.request('screen')}catch(_){}prepared=await exportVideo(e,p=>{info.textContent='Preparando mapa + vídeo: '+(typeof p==='number'?p+' %':p)+'. Mantén esta pantalla abierta.'});exportCache.set(e.id,prepared);info.textContent='Vídeo preparado ('+prepared.name.split('.').pop().toUpperCase()+'). Pulsa Descargar mapa + vídeo o Compartir.'}catch(err){info.textContent='No se pudo unir el vídeo: '+err.message}finally{exporting=false;dl.disabled=false;share.disabled=false;del.disabled=false;if(lock)lock.release().catch(()=>{});refresh()}};
 const dl=button('Preparar mapa + vídeo',()=>{if(prepared)downloadFile(prepared);else prepare()});const preview=button('Ver exportación',()=>{if(!prepared)return;const overlay=document.createElement('div');overlay.style.cssText='position:fixed;inset:0;background:#142630;z-index:10000;display:flex;flex-direction:column;padding:10px';const v=document.createElement('video');v.controls=true;v.playsInline=true;v.style.cssText='flex:1;min-height:0;width:100%;object-fit:contain';const url=URL.createObjectURL(prepared);v.src=url;const close=document.createElement('button');close.textContent='Cerrar vista previa';close.onclick=()=>{v.pause();overlay.remove();URL.revokeObjectURL(url)};overlay.append(v,close);document.body.appendChild(overlay);v.play().catch(()=>{})});
 if(gpx)button('GPX',()=>downloadFile(gpx));
 const share=button('Compartir',async()=>{if(!prepared){await prepare();return}const files=gpx?[prepared,gpx]:[prepared];try{if(navigator.canShare&&navigator.canShare({files})){await navigator.share({files,title:'AD Replay'});return}if(navigator.canShare&&navigator.canShare({files:[prepared]})){await navigator.share({files:[prepared],title:'AD Replay'});info.textContent='Vídeo compartido; GPX disponible por separado.';return}info.textContent='Compartir no disponible. Usa Descargar mapa + vídeo y GPX.'}catch(err){if(err.name!=='AbortError')info.textContent='No se pudo compartir; utiliza la descarga.'}});
 const del=button('Eliminar',()=>removeEvent(e).catch(err=>{info.textContent=err.message}));del.className='deleteEvent';
 function refresh(){dl.textContent=prepared?'Descargar mapa + vídeo':'Preparar mapa + vídeo';preview.disabled=!prepared}
 refresh();if(!gpx)info.textContent='Sin datos GPS guardados.';return row
}
async function library(){show('library');const generation=++libraryGeneration;try{const q=$('search').value.toLowerCase();const list=await events();if(view!=='library'||generation!==libraryGeneration)return;$('items').replaceChildren();for(const e of list){const label=new Date(e.created).toLocaleString()+' · Clase '+new Date(e.session).toLocaleString();if(!label.toLowerCase().includes(q))continue;$('items').append(eventRow(e,label))}}catch(e){note(e.message)}}
$('search').oninput=library;$('lib').onclick=library;$('back').onclick=()=>show('live');$('last').onclick=async()=>{const e=latest||(await events())[0];if(e)play(e);else note('Sin incidencias')};
$('mark').onpointerdown=e=>{held=false;hold=setTimeout(()=>{if(active){held=true;finish()}},3000);try{e.currentTarget.setPointerCapture(e.pointerId)}catch(err){}};$('mark').onpointerup=()=>clearTimeout(hold);$('mark').onpointercancel=()=>{clearTimeout(hold);held=true};$('mark').onclick=()=>{if(held){held=false;return}if(active)save();else start()};$('mark').oncontextmenu=e=>e.preventDefault();
if(!navigator.bluetooth)$('ble').textContent='GPS interno disponible';navigator.storage?.persist?.().catch(()=>{});show('live');note('Preparado · Web 0.2.2');
initMap();if(!map){note('Mapa no cargado; cámara y GPS disponibles');let tries=0;const retry=setInterval(()=>{initMap();if(map||++tries>=20)clearInterval(retry)},500)}

if($('stop')){$('stop').hidden=!active;$('stop').onclick=()=>{if(active&&confirm('¿Finalizar la clase y detener la grabación?'))finish()};}

if($('gpsRetry'))$('gpsRetry').onclick=()=>gpsStart(true);
