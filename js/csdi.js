import { t, uiLang, onLanguageChange } from './i18n.js';
import { direct, fetchWithTimeout, map } from './map.js';

var departmentSummary=null;

// ---------- CSDI catalogue and WFS vector overlays ----------
// Only explicitly supported catalogue endpoints may provide WFS layers.
var csdiState = { query:'', department:'', page:0, pageSize:8, matches:[], selected:new Map(), searchSeq:0 };
var HKGEOTILES_WFS_URL='https://hkgeotiles.app/wfs';
var hkGeoTilesWfsCatalog=[],hkGeoTilesWfsSummary={key:'checking-wfs',n:0};
// Keep map view, viewport tile grid, WFS BBOX, and ArcGIS envelope in EPSG:3857.
var MAP_VIEW_CRS='EPSG:3857',WFS_BBOX_CRS='urn:ogc:def:crs:EPSG::3857';
var MERC_HALF=20037508.342789244,MERC_RAD=6378137;
function lonTo3857(lon){return lon*MERC_HALF/180;}
function latTo3857(lat){var c=Math.max(-85.05112878,Math.min(85.05112878,lat));return Math.log(Math.tan((90+c)*Math.PI/360))*MERC_RAD;}
function x3857ToLon(x){return x*180/MERC_HALF;}
function y3857ToLat(y){return (2*Math.atan(Math.exp(y/MERC_RAD))-Math.PI/2)*180/Math.PI;}
var HK_LAT0=22.1,HK_LON0=113.75,HK_LAT1=22.6,HK_LON1=114.55;
var HK_X0=Math.floor(lonTo3857(HK_LON0)),HK_Y0=Math.floor(latTo3857(HK_LAT0)),HK_X1=Math.ceil(lonTo3857(HK_LON1)),HK_Y1=Math.ceil(latTo3857(HK_LAT1));
var HK_EXTENT_3857=[HK_X0,HK_Y0,HK_X1,HK_Y1],TILE_METRES=5600;
var HK_TILE_ROWS=Math.ceil((HK_Y1-HK_Y0)/TILE_METRES),HK_TILE_COLS=Math.ceil((HK_X1-HK_X0)/TILE_METRES),HK_TILE_COUNT=HK_TILE_ROWS*HK_TILE_COLS;
function formatWfsBbox(extent){return extent[0]+','+extent[1]+','+extent[2]+','+extent[3]+','+WFS_BBOX_CRS;}
var HK_WFS_BBOX=formatWfsBbox(HK_EXTENT_3857);
function layerCacheKey(url,name){return url+'|'+name+'|'+MAP_VIEW_CRS+'|'+HK_WFS_BBOX+(isCsdiWfsUrl(url)?'|oid-order':'');}
var LARGE_WFS_THRESHOLD=20000,WFS_PAGE_SIZE=1000,LARGE_PAGE_DELAY_MS=250,MAX_AUTO_RETRY_ROUNDS=20;
var MIN_RETRY_PAGE_SIZE=200,MAX_REPEAT_RECOVERY=6,NO_PROGRESS_TIMEOUT_MS=8*60*1000;
var csdiResults = document.getElementById('csdi-results');
var csdiStatus = document.getElementById('csdi-search-status');
var selectedBox = document.getElementById('csdi-selected-box');
var selectedList = document.getElementById('csdi-selected');
// Assign each CSDI data provider a consistent, distinct visual key for this session.
// Different shapes and line patterns provide cues beyond colour alone.
var departmentStyles=new Map(),usedDepartmentHues=[];
function styleForDepartment(department){
  if(departmentStyles.has(department))return departmentStyles.get(department);
  var hash=2166136261;for(var i=0;i<department.length;i++){hash^=department.charCodeAt(i);hash=Math.imul(hash,16777619);}hash=hash>>>0;
  var base=hash%360,hue=base,minGap=Math.max(1,Math.min(16,Math.floor(250/(usedDepartmentHues.length+1))));
  var found=false;
  for(var gap=minGap;gap>=1 && !found;gap--){for(var j=0;j<360;j++){
    var candidate=(base+j*137)%360;
    if(usedDepartmentHues.every(function(h){var d=Math.abs(h-candidate);return Math.min(d,360-d)>=gap;})){hue=candidate;found=true;break;}
  }}
  usedDepartmentHues.push(hue);
  var color='hsl('+hue+', 72%, 36%)',fill='hsla('+hue+', 72%, 42%, 0.23)';
  var shape=(hash>>>9)%6,symbols=['●','▲','◆','■','⬟','★'];
  var pointOptions={radius:7,fill:new ol.style.Fill({color:color}),stroke:new ol.style.Stroke({color:'#ffffff',width:1.7})};
  var point;
  if(shape===0) point=new ol.style.Circle(pointOptions);
  else {pointOptions.points=shape===1?3:shape===4?5:shape===5?5:4;
    if(shape===2)pointOptions.angle=0;else if(shape===3)pointOptions.angle=Math.PI/4;
    if(shape===5)pointOptions.radius2=3.2;
    point=new ol.style.RegularShape(pointOptions);
  }
  var patterns=[[],[8,3],[3,3],[10,3,2,3]];
  var style=new ol.style.Style({stroke:new ol.style.Stroke({color:color,width:2.6,lineDash:patterns[(hash>>>18)%patterns.length]}),fill:new ol.style.Fill({color:fill}),image:point});
  var result={style:style,color:color,fill:fill,shape:shape,lineDash:patterns[(hash>>>18)%patterns.length],symbol:symbols[shape]};departmentStyles.set(department,result);return result;
}
// Legend reflects the distinct styles of selected WFS layers and CSDI providers.
var legend=document.getElementById('map-legend'),legendEntries=document.getElementById('legend-entries');
function svgNode(tag,attributes){var n=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.keys(attributes).forEach(function(k){n.setAttribute(k,attributes[k]);});return n;}
function legendIcon(style,point){
  var svg=svgNode('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false'});
  if(!point){
    var attrs={x:'1.5',y:'5',width:'21',height:'14',fill:style.fill,stroke:style.color,'stroke-width':'2.6'};
    if(style.lineDash.length)attrs['stroke-dasharray']=style.lineDash.join(' ');
    svg.append(svgNode('rect',attrs));
  }else if(style.shape===0){svg.append(svgNode('circle',{cx:'12',cy:'12',r:'7',fill:style.color,stroke:'#fff','stroke-width':'1.7'}));}
  else{
    var shape=style.shape,count=shape===1?3:shape===4||shape===5?5:4,angle=shape===3?Math.PI/4:0,vertices=shape===5?count*2:count,pts=[];
    for(var i=0;i<vertices;i++){var radius=shape===5&&i%2?3.2:7,a=angle-Math.PI/2+2*Math.PI*i/vertices;pts.push((12+radius*Math.cos(a)).toFixed(2)+','+(12+radius*Math.sin(a)).toFixed(2));}
    svg.append(svgNode('polygon',{points:pts.join(' '),fill:style.color,stroke:'#fff','stroke-width':'1.7','stroke-linejoin':'round'}));
  }
  var span=document.createElement('span');span.className='legend-mark';span.append(svg);return span;
}
function updateMapLegend(){
  var entries=new Map();csdiState.selected.forEach(function(item){entries.set(item.legendLabel,item.departmentStyle);});
  legend.hidden=entries.size===0;legendEntries.textContent='';
  Array.from(entries.keys()).sort(function(a,b){return a.localeCompare(b);}).forEach(function(name){
    var row=document.createElement('div');row.className='legend-row';
    var label=document.createElement('span');label.className='legend-name';label.textContent=name;
    var point=legendIcon(entries.get(name),true),area=legendIcon(entries.get(name),false);
    point.setAttribute('aria-label','Point style');area.setAttribute('aria-label','Area style');row.append(label,point,area);legendEntries.append(row);
  });
}
function localText(node,name){var child=direct(node,name)[0];return child ? child.textContent.trim() : '';}
function isCsdiWfsUrl(value){try{return new URL(value).hostname==='portal.csdi.gov.hk';}catch(e){return false;}}
function safeWfs(value){
  try {
    var u=new URL(value);
    if(u.protocol!=='https:')return null;
    var isCsdi=u.hostname==='portal.csdi.gov.hk'&&/^\/server\/services\/common\/[^/]+\/MapServer\/WFSServer\/?$/i.test(u.pathname);
    var isHkGeoTiles=u.hostname==='hkgeotiles.app'&&u.pathname==='/wfs';
    if(!isCsdi&&!isHkGeoTiles)return null;
    u.search='';u.hash='';return u.toString();
  }catch(e){return null;}
}
function wfsOutputFormat(url){
  if(isCsdiWfsUrl(url))return 'GEOJSON';
  try{
    var u=new URL(url);
    if(u.hostname==='hkgeotiles.app'&&u.pathname==='/wfs')return 'application/json';
  }catch(e){}
  return 'application/json';
}
var csdiArcGisQueryCache=new Map();
async function resolveCsdiArcGisQuery(url,typeName,signal){
  if(!isCsdiWfsUrl(url))return null;
  var key=url+'|'+typeName;
  if(csdiArcGisQueryCache.has(key))return csdiArcGisQueryCache.get(key);
  var pending=(async function(){
    try{
      var service=new URL(url),parts=typeName.split(':'),layerName=parts[parts.length-1].toLowerCase();
      service.pathname=service.pathname.replace('/server/services/','/server/rest/services/').replace(/\/WFSServer\/?$/i,'');service.search='f=pjson';service.hash='';
      var response=await fetch(service.toString(),{signal:signal});if(!response.ok)throw new Error('ArcGIS metadata HTTP '+response.status);
      var metadata=await response.json(),layers=Array.isArray(metadata.layers)?metadata.layers:[];
      var layer=layers.find(function(entry){return String(entry.name||'').toLowerCase()===layerName;});
      if(!layer||!Number.isInteger(layer.id))return null;
      var layerUrl=new URL(service.toString());layerUrl.search='';layerUrl.pathname+='/'+layer.id;
      var infoUrl=new URL(layerUrl.toString());infoUrl.search='f=pjson';
      var infoResponse=await fetch(infoUrl.toString(),{signal:signal});if(!infoResponse.ok)throw new Error('ArcGIS layer HTTP '+infoResponse.status);
      var info=await infoResponse.json(),oidField=info.objectIdField||info.objectIdFieldName||'';
      if(!oidField&&Array.isArray(info.fields)){var oid=info.fields.find(function(field){return field&&field.type==='esriFieldTypeOID'&&field.name;});if(oid)oidField=oid.name;}
      return {url:layerUrl.toString()+'/query',oidField:oidField||'OBJECTID'};
    }catch(err){if(err.name==='AbortError')throw err;console.warn('CSDI ArcGIS query unavailable; using WFS fallback:',err);return null;}
  })();
  csdiArcGisQueryCache.set(key,pending);
  return pending;
}
function applyArcGisTarget(item,resolved){
  if(!resolved)return;
  item.arcgisQueryUrl=typeof resolved==='string'?resolved:resolved.url;
  if(!item.oidField&&resolved.oidField)item.oidField=resolved.oidField;
}
function applyArcGisEnvelope(url,extent){
  var box=extent||HK_EXTENT_3857;
  url.searchParams.set('geometry',box.join(','));url.searchParams.set('geometryType','esriGeometryEnvelope');
  url.searchParams.set('inSR','3857');url.searchParams.set('spatialRel','esriSpatialRelIntersects');
}
function arcGisPageUrl(queryUrl,startIndex,count,oidField,extent){
  var url=new URL(queryUrl);
  url.searchParams.set('where','1=1');applyArcGisEnvelope(url,extent);url.searchParams.set('outFields','*');url.searchParams.set('f','geojson');
  url.searchParams.set('outSR','4326');url.searchParams.set('orderByFields',(oidField||'OBJECTID')+' ASC');url.searchParams.set('resultOffset',String(startIndex));url.searchParams.set('resultRecordCount',String(count));
  return url.toString();
}
function wfsPageUrl(item,startIndex,count,bbox){
  var u=new URL(item.url),params={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,outputFormat:wfsOutputFormat(item.url),srsName:MAP_VIEW_CRS,bbox:bbox||HK_WFS_BBOX,count:String(count),resultType:'results',startIndex:String(startIndex)};
  Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});return u.toString();
}
async function fetchDataPage(item,startIndex,count,signal,extent){
  if(item.arcgisQueryUrl&&item.transport!=='wfs'){
    try{
      var data=await fetchWfsPage(arcGisPageUrl(item.arcgisQueryUrl,startIndex,count,item.oidField,extent),signal);
      item.transport='arcgis';return data;
    }catch(err){
      if(err.name==='AbortError')throw err;
      if(startIndex>0||item.loaded>0)throw new Error('ArcGIS paging failed at offset '+startIndex+'; refusing to mix with WFS pagination');
      console.warn('CSDI ArcGIS page unavailable; using WFS fallback:',err);item.arcgisQueryUrl=null;item.transport='wfs';if(!extent){item.total=null;item.countChecked=false;}
    }
  }
  item.transport='wfs';return fetchWfsPage(wfsPageUrl(item,startIndex,count,extent?formatWfsBbox(extent):HK_WFS_BBOX),signal);
}
// Cache each WFS batch (gzipped), its compact EPSG:3857 spatial index, and checkpoint in IndexedDB.
// A cache expires 7 days after its first download, not after each access.
var WFS_CACHE_TTL=7*24*60*60*1000,cacheDbPromise=null;
function openWfsCache(){
  if(cacheDbPromise)return cacheDbPromise;
  cacheDbPromise=new Promise(function(resolve,reject){
    if(!window.indexedDB){reject(new Error('IndexedDB unavailable'));return;}
    var request=indexedDB.open('hkgeotiles-csdi-wfs-v1',2);
    request.onupgradeneeded=function(){
      var db=request.result;
      if(!db.objectStoreNames.contains('layers'))db.createObjectStore('layers',{keyPath:'key'});
      if(!db.objectStoreNames.contains('chunks')){var chunks=db.createObjectStore('chunks',{keyPath:['key','start']});chunks.createIndex('layerKey','key',{unique:false});}
      if(!db.objectStoreNames.contains('indexes')){var indexes=db.createObjectStore('indexes',{keyPath:['key','start']});indexes.createIndex('layerKey','key',{unique:false});}
    };
    request.onsuccess=function(){var db=request.result;db.onversionchange=function(){db.close();cacheDbPromise=null;};resolve(db);};
    request.onerror=function(){reject(request.error||new Error('IndexedDB unavailable'));};
    request.onblocked=function(){reject(new Error('IndexedDB upgrade blocked'));};
  });return cacheDbPromise;
}
async function encodeChunkPayload(features){
  var json=JSON.stringify(features);
  if(typeof CompressionStream==='function'&&typeof Blob==='function'&&typeof Response==='function'){
    try{
      var buf=await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      return {encoding:'gzip',data:new Uint8Array(buf),count:features.length};
    }catch(e){}
  }
  return {encoding:'json',data:json,count:features.length};
}
async function decodeChunkFeatures(record){
  if(!record)return null;
  if(Array.isArray(record.features))return record.features;
  if(record.encoding==='json'&&typeof record.data==='string')return JSON.parse(record.data);
  if(record.encoding==='gzip'&&record.data&&typeof DecompressionStream==='function'){
    var text=await new Response(new Blob([record.data]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(text);
  }
  return null;
}
function cacheRequest(store,key){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){var tx=db.transaction(store,'readonly'),req=tx.objectStore(store).get(key);req.onsuccess=function(){resolve(req.result||null);};req.onerror=function(){reject(req.error);};});});}
function cacheReadAllIndexes(key){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){var tx=db.transaction('indexes','readonly'),req=tx.objectStore('indexes').index('layerKey').getAll(IDBKeyRange.only(key));req.onsuccess=function(){resolve(req.result||[]);};req.onerror=function(){reject(req.error);};});});}
function cacheReadChunks(key,starts){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction('chunks','readonly'),store=tx.objectStore('chunks'),out=new Map();
  starts.forEach(function(start){var req=store.get([key,start]);req.onsuccess=function(){if(req.result)out.set(start,req.result);};});
  tx.oncomplete=function(){resolve(out);};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache read failed'));};
});});}
function deleteByLayerKey(store,key){var cur=store.index('layerKey').openKeyCursor(IDBKeyRange.only(key));cur.onsuccess=function(){var c=cur.result;if(c){store.delete(c.primaryKey);c.continue();}};}
function cacheDelete(key){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction(['layers','chunks','indexes'],'readwrite');tx.objectStore('layers').delete(key);
  deleteByLayerKey(tx.objectStore('chunks'),key);deleteByLayerKey(tx.objectStore('indexes'),key);
  tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache delete failed'));};
});});}
function cacheSave(item,encodedChunk,indexRec){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction(['layers','chunks','indexes'],'readwrite');
  if(encodedChunk)tx.objectStore('chunks').put({key:item.cacheKey,start:encodedChunk.start,encoding:encodedChunk.encoding,data:encodedChunk.data,count:encodedChunk.count,nextIndex:encodedChunk.nextIndex});
  if(indexRec)tx.objectStore('indexes').put(Object.assign({key:item.cacheKey},indexRec));
  tx.objectStore('layers').put({key:item.cacheKey,createdAt:item.cacheCreated,expiresAt:item.cacheCreated+WFS_CACHE_TTL,mode:item.mode||'full',transport:item.transport||null,oidField:item.oidField||null,nextIndex:item.nextIndex,loaded:item.loaded,total:item.total,countChecked:item.countChecked,complete:item.complete,seenPages:Array.from(item.seenPages),tiles:item.tiles?Array.from(item.tiles):[],tileBatches:item.tileBatches?Array.from(item.tileBatches):[]});
  tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache write failed'));};
});});}
function cacheSaveIndexes(key,records){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction('indexes','readwrite'),store=tx.objectStore('indexes');
  for(var i=0;i<records.length;i++){var r=records[i];store.put({key:key,start:r.start,count:r.count,rawCount:r.rawCount,bbox:r.bbox,kind:r.kind,indexOf:r.indexOf});}
  tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Index save failed'));};
});});}
async function cleanupExpiredWfsCaches(){
  // Re-read each record inside one readwrite transaction so a cache that was
  // refreshed after the scan is never deleted by stale metadata.
  try{var db=await openWfsCache();await new Promise(function(resolve,reject){
    var tx=db.transaction(['layers','chunks','indexes'],'readwrite'),layers=tx.objectStore('layers'),chunks=tx.objectStore('chunks'),indexes=tx.objectStore('indexes'),now=Date.now();
    layers.openCursor().onsuccess=function(ev){
      var c=ev.target.result;if(!c)return;
      var m=c.value;
      if(!m||!Number.isFinite(m.expiresAt)||m.expiresAt<=now){
        layers.delete(m.key);deleteByLayerKey(chunks,m.key);deleteByLayerKey(indexes,m.key);
      }
      c.continue();
    };
    tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache cleanup failed'));};
  });}catch(e){console.warn('WFS cache unavailable:',e);}
}
cleanupExpiredWfsCaches();
function cacheNote(item){return item.cacheProblem?t('cache-not-saved'):'';}
function formatItemStatus(item){
  if(!item.statusKey)return item.status||'';
  var flags=item.statusFlags||{},statusKey=item.statusKey==='status-loading'&&item.total===null?'status-loading-unknown':item.statusKey;
  if(statusKey==='status-viewed'&&!item.visibleTiles)statusKey='status-outside-hk';
  var vars={count:progressCount(item),loaded:item.loaded.toLocaleString(),total:Number.isInteger(item.total)?item.total.toLocaleString():'',note:flags.note?cacheNote(item):'',unknown:item.total===null?t('total-unavailable'):'',saved:item.cacheProblem?t('cache-not-saved'):t('saved-7-days'),usage:flags.usage||item.storageNote||'',shown:(item.shown||0).toLocaleString(),seconds:flags.seconds||0,attempt:flags.attempt||0};
  var text=t(statusKey,vars);
  if(item.renderMode==='viewport'&&item.loaded)text+=' '+t((item.layer&&item.layer.getVisible())||(item.areaLayer&&item.areaLayer.getVisible())?'status-view-features':'status-view-density',vars);
  return text;
}
function setItemStatus(item,key,flags){item.statusKey=key;item.statusFlags=flags||{};item.status=formatItemStatus(item);}
// Batch expensive clustering, but never hide a small/slow batch indefinitely.
const FEATURE_FLUSH_SIZE=500,FEATURE_FLUSH_DELAY=100;
function queueFeatures(item,features){
  for(var i=0;i<features.length;i++)item.pendingFeatures.push(features[i]);
  if(item.pendingFeatures.length>=FEATURE_FLUSH_SIZE)flushFeatures(item);
  else if(item.pendingFeatures.length&&!item.flushTimer)item.flushTimer=setTimeout(function(){item.flushTimer=null;flushFeatures(item);},FEATURE_FLUSH_DELAY);
}
function flushFeatures(item,gen){if(gen!==undefined&&(item.generation||0)!==gen)return;if(item.flushTimer){clearTimeout(item.flushTimer);item.flushTimer=null;}if(item.pendingFeatures.length){item.source.addFeatures(item.pendingFeatures);item.pendingFeatures=[];}}
function progressCount(item){
  var loaded=item.loaded.toLocaleString();
  if(item.mode==='tiles'){
    if(item.restoring||item.complete||!item.visibleTiles)return t('progress-loaded',{loaded:loaded});
    return t('tile-count',{covered:item.coveredTiles,tiles:item.visibleTiles});
  }
  return Number.isInteger(item.total)?t('progress-count',{loaded:loaded,total:item.total.toLocaleString()}):t('progress-loaded',{loaded:loaded});
}
async function fetchWfsTotal(item,signal){
  var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},30000),abort=function(){controller.abort();};
  if(signal.aborted){clearTimeout(timer);throw new DOMException('Aborted','AbortError');}signal.addEventListener('abort',abort,{once:true});
  function readTotal(body){
    var value=null;
    if(body.trim().charAt(0)==='{'){var json=JSON.parse(body);value=json.count!==undefined?json.count:json.numberMatched;}
    else{var xml=new DOMParser().parseFromString(body,'application/xml'),root=xml.documentElement;if(xml.querySelector('parsererror'))throw new Error('Invalid count response');value=root.getAttribute('numberMatched')||root.getAttribute('numberOfFeatures');}
    return /^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))?Number(value):null;
  }
  try{
    if(item.arcgisQueryUrl){
      var countUrl=new URL(item.arcgisQueryUrl);countUrl.searchParams.set('where','1=1');applyArcGisEnvelope(countUrl,HK_EXTENT_3857);countUrl.searchParams.set('f','json');countUrl.searchParams.set('returnCountOnly','true');
      var arcgisCount=await fetch(countUrl.toString(),{signal:controller.signal});if(!arcgisCount.ok)throw new Error('ArcGIS count HTTP '+arcgisCount.status);
      var arcgisTotal=readTotal(await arcgisCount.text());if(arcgisTotal!==null)return arcgisTotal;
    }
    var u=new URL(item.url),params={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,srsName:MAP_VIEW_CRS,bbox:HK_WFS_BBOX,resultType:'hits'};
    Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});var res=await fetch(u.toString(),{signal:controller.signal});if(!res.ok)throw new Error('Count HTTP '+res.status);
    var total=readTotal(await res.text());if(total!==null)return total;
    throw new Error('WFS hit count missing');
  }catch(firstError){
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    try{
      var sampleUrl=new URL(item.url),sampleParams={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,srsName:MAP_VIEW_CRS,bbox:HK_WFS_BBOX,count:'1',resultType:'results',startIndex:'0'};
      Object.keys(sampleParams).forEach(function(k){sampleUrl.searchParams.set(k,sampleParams[k]);});
      var sampleResponse=await fetch(sampleUrl.toString(),{signal:controller.signal});if(!sampleResponse.ok)throw new Error('Count fallback HTTP '+sampleResponse.status);
      var sampleTotal=readTotal(await sampleResponse.text());if(sampleTotal!==null)return sampleTotal;
    }catch(fallbackError){console.warn('WFS count unavailable:',fallbackError);}
    console.warn('WFS hit count unavailable, continuing by pages:',firstError);return null;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
function formatBytes(n){if(!Number.isFinite(n)||n<0)return '';if(n<1024*1024)return Math.max(1,Math.round(n/1024))+' KB';return (n/1024/1024).toFixed(n>=10*1024*1024?0:1)+' MB';}
async function noteStorage(item){try{if(!navigator.storage||!navigator.storage.estimate)return;var est=await navigator.storage.estimate();if(est&&est.quota)item.storageNote=formatBytes(est.usage||0)+' / '+formatBytes(est.quota);}catch(e){}}
async function writeCache(item,chunk,indexRec){
  if(item.cacheSkipped)return true;
  try{
    var encoded=null;
    if(chunk){var payload=await encodeChunkPayload(chunk.features);encoded={start:chunk.start,encoding:payload.encoding,data:payload.data,count:payload.count,nextIndex:chunk.nextIndex};}
    await cacheSave(item,encoded,indexRec||null);return true;
  }catch(e){item.cacheProblem=true;item.cacheChoicePending=true;await noteStorage(item);console.warn('Could not save WFS cache:',e);return false;}
}
function cacheChoiceStatus(item){setItemStatus(item,'status-cache-choice',{count:true,usage:item.storageNote||t('storage-unavailable')});}
function abortableDelay(signal,ms){return new Promise(function(resolve,reject){if(signal&&signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}var t=setTimeout(function(){if(signal)signal.removeEventListener('abort',onAbort);resolve();},ms);function onAbort(){clearTimeout(t);reject(new DOMException('Aborted','AbortError'));}if(signal)signal.addEventListener('abort',onAbort,{once:true});});}
function reduceRetryPageSize(size){return Math.max(MIN_RETRY_PAGE_SIZE,Math.floor(size/2));}
function relaxRetryPageSize(size){
  if(size>=WFS_PAGE_SIZE)return WFS_PAGE_SIZE;
  return Math.min(WFS_PAGE_SIZE,size<500?size*2:Math.round(size*1.5));
}
function waitUntilOnline(signal){
  if(typeof navigator==='undefined'||navigator.onLine!==false)return Promise.resolve();
  return new Promise(function(resolve,reject){
    if(signal&&signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    function done(){window.removeEventListener('online',done);if(signal)signal.removeEventListener('abort',onAbort);resolve();}
    function onAbort(){window.removeEventListener('online',done);reject(new DOMException('Aborted','AbortError'));}
    window.addEventListener('online',done,{once:true});
    if(signal)signal.addEventListener('abort',onAbort,{once:true});
  });
}
function parseWfsGml(text){
  var xml=new DOMParser().parseFromString(text,'application/xml');
  if(xml.querySelector('parsererror'))throw new Error('Invalid WFS XML response');
  var root=xml.documentElement,exception=Array.from(xml.getElementsByTagNameNS('*','ExceptionText'))[0];
  if(exception){var error=new Error(exception.textContent.trim()||'WFS exception');error.unsupportedOutputFormat=/outputformat|not supported/i.test(error.message);throw error;}
  if(root.localName!=='FeatureCollection')throw new Error('Not a WFS feature collection');
  var member=Array.from(xml.getElementsByTagNameNS('*','member'))[0]||Array.from(xml.getElementsByTagNameNS('*','featureMember'))[0];
  if(!member||!member.firstElementChild)return {type:'FeatureCollection',features:[]};
  var featureNode=member.firstElementChild,parser=new ol.format.WFS({version:'2.0.0',featureNS:featureNode.namespaceURI,featureType:featureNode.localName});
  var features=parser.readFeatures(text,{featureProjection:'EPSG:3857'});
  return new ol.format.GeoJSON().writeFeaturesObject(features,{featureProjection:'EPSG:3857',dataProjection:'EPSG:4326'});
}
function convertGeometry3857To4326(geometry){
  if(!geometry)return;
  if(geometry.type==='GeometryCollection'){(geometry.geometries||[]).forEach(convertGeometry3857To4326);return;}
  (function walk(c){
    if(!Array.isArray(c))return;
    if(typeof c[0]==='number'){
      if(Number.isFinite(c[0])&&Number.isFinite(c[1])){c[0]=x3857ToLon(c[0]);c[1]=y3857ToLat(c[1]);}
      return;
    }
    for(var i=0;i<c.length;i++)walk(c[i]);
  })(geometry.coordinates);
}
function parseWfsPage(text){
  var trimmed=text.trim(),data;
  if(trimmed.charAt(0)==='{')data=JSON.parse(text);
  else if(trimmed.charAt(0)==='<')data=parseWfsGml(text);
  else throw new Error('Unsupported WFS response');
  if(data.type!=='FeatureCollection'||!Array.isArray(data.features))throw new Error('Not a GeoJSON feature collection');
  var crsName=data.crs&&data.crs.properties&&String(data.crs.properties.name||'');
  if(/(?:^|:)(?:3857|102100|900913)\b/i.test(crsName)){
    for(var i=0;i<data.features.length;i++)if(data.features[i])convertGeometry3857To4326(data.features[i].geometry);
    delete data.crs;
  }
  return data;
}
// Retry transient WFS failures and fall back to each provider's default format
// when it explicitly rejects the requested GeoJSON output format.
async function fetchWfsPage(url,signal){
  var lastErr,requestUrl=url;
  for(var attempt=0;attempt<5;attempt++){
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    try{
      var response=await fetchWithTimeout(requestUrl,{signal:signal},45000);
      if(!response.ok){
        var httpErr=new Error('HTTP '+response.status);
        var retryAfter=response.headers&&response.headers.get('Retry-After');
        if(retryAfter&&/^\d+$/.test(retryAfter.trim()))httpErr.retryAfterMs=Math.min(60000,Number(retryAfter.trim())*1000);
        else if(response.status===429||response.status===503)httpErr.retryAfterMs=Math.min(30000,2000*Math.pow(2,attempt));
        throw httpErr;
      }
      return parseWfsPage(await response.text());
    }catch(e){
      if(e.name==='AbortError')throw e;
      if(e.unsupportedOutputFormat){
        var fallback=new URL(requestUrl);
        if(fallback.searchParams.has('outputFormat')){fallback.searchParams.delete('outputFormat');requestUrl=fallback.toString();continue;}
      }
      lastErr=e;
      if(attempt<4){
        var backoff=e.retryAfterMs||Math.min(16000,1000*Math.pow(2,attempt));
        await abortableDelay(signal,backoff+Math.floor(Math.random()*400));
      }
    }
  }
  throw lastErr;
}
function resetItemMemory(item){
  item.renderToken=(item.renderToken||0)+1;
  if(item.renderTimer){clearTimeout(item.renderTimer);item.renderTimer=null;}
  if(item.overviewTimer){clearTimeout(item.overviewTimer);item.overviewTimer=null;}
  item.source.clear();if(item.overviewLayer)item.overviewLayer.setVisible(false);
  item.layer.setVisible(true);if(item.areaLayer)item.areaLayer.setVisible(true);
  item.loaded=0;item.nextIndex=0;item.total=null;item.countChecked=false;item.seenPages=new Set();
  item.mode=null;item.transport=null;item.tiles=new Set();item.tileBatches=new Set();item.tileProgress=new Map();
  item.seenFeatures=new Set();item.pendingFeatures=[];item.indexed=0;item.chunkOf=null;item.indexOf=null;
  item.kind=null;item.bbox=null;item.chunkCache=null;item.hasAreas=false;item.lastOverviewAt=0;item.renderMode=null;item.shown=0;
}
async function refreshWfs(item,key){
  if(item.refreshing)return;
  item.refreshing=true;item.generation=(item.generation||0)+1;
  if(item.controller){var old=item.controller;item.controller=null;item.pauseRequested=false;old.abort();}
  item.blocked=true;setItemStatus(item,'status-clearing');showSelected();
  try{
    try{await cacheDelete(item.cacheKey);}catch(e){item.cacheProblem=true;}
    if(csdiState.selected.get(key)!==item)return;
    resetItemMemory(item);item.complete=false;item.blocked=false;item.cacheChecked=true;item.cacheCreated=Date.now();item.cacheChoicePending=false;item.cacheSkipped=false;item.oidField=null;
    loadWfs(item,key);
  }finally{item.refreshing=false;if(csdiState.selected.get(key)===item)showSelected();}
}
function updateWfsRowStatuses(){
  document.querySelectorAll('.wfs-layer-row').forEach(function(row){
    var item=csdiState.selected.get(row.dataset.key),status=row.querySelector('.wfs-inline-status');
    if(!status)return;
    status.hidden=!item;status.textContent=item?formatItemStatus(item):'';
  });
}
function showSelected(){
  selectedList.textContent=''; selectedBox.hidden=csdiState.selected.size===0;
  csdiState.selected.forEach(function(item,key){
    var row=document.createElement('label');row.className='row';
    var box=document.createElement('input'); box.type='checkbox';box.checked=true;
    box.setAttribute('aria-label',t('remove-layer',{label:item.label}));
    box.addEventListener('change',function(){removeCsdi(key);});
    var title=document.createElement('span');title.textContent=item.label;
    var stat=document.createElement('div');stat.className='csdi-layer-status';stat.textContent=formatItemStatus(item);stat.setAttribute('role','status');
    var symbol=document.createElement('span');symbol.className='department-symbol';symbol.style.color=item.departmentStyle.color;symbol.textContent=item.departmentStyle.symbol;symbol.setAttribute('aria-hidden','true');
    var provider=document.createElement('div');provider.className='department-label';provider.textContent=item.department;
    row.append(box,symbol,title);selectedList.append(row,provider,stat);
    if(item.cacheChoicePending){
      var skipSave=document.createElement('button');skipSave.type='button';skipSave.className='csdi-btn';skipSave.textContent=t('continue-without-saving');
      skipSave.addEventListener('click',function(){item.cacheSkipped=true;item.cacheChoicePending=false;item.blocked=false;loadWfs(item,key);});
      var retrySave=document.createElement('button');retrySave.type='button';retrySave.className='csdi-btn';retrySave.textContent=t('retry-save');
      retrySave.addEventListener('click',function(){item.cacheProblem=false;item.cacheChoicePending=false;item.cacheSkipped=false;item.blocked=false;loadWfs(item,key);});
      selectedList.append(skipSave,retrySave);
    }else if(!item.complete && !item.blocked && item.statusKey!=='status-viewed'){
      var action=document.createElement('button');action.type='button';action.className='csdi-btn';
      action.textContent=item.controller?t('pause-loading'):t('resume-loading');
      action.addEventListener('click',function(){if(item.controller){item.pauseRequested=true;item.controller.abort();}else loadWfs(item,key);});
      selectedList.append(action);
    }
    if((item.complete||item.blocked||item.statusKey==='status-viewed')&&!item.refreshing){var refreshButton=document.createElement('button');refreshButton.type='button';refreshButton.className='csdi-btn';refreshButton.textContent=t('refresh-data');refreshButton.addEventListener('click',function(){refreshWfs(item,key);});selectedList.append(refreshButton);}
  });
  updateWfsRowStatuses();
}
function removeCsdi(key){
  var item=csdiState.selected.get(key); if(!item) return;
  if(item.controller)item.controller.abort();
  resetItemMemory(item);
  map.removeLayer(item.layer);if(item.areaLayer)map.removeLayer(item.areaLayer);if(item.overviewLayer)map.removeLayer(item.overviewLayer);csdiState.selected.delete(key);
  document.querySelectorAll('.csdi-types input[type=checkbox]').forEach(function(box){if(box.dataset.key===key)box.checked=false;});
  showSelected();updateMapLegend();
}
var clusterStyleCache=new Map();
// Dense point layers render as count bubbles; single features keep department styles.
function clusterStyleFor(departmentStyle,size){
  var key=departmentStyle.color+'|'+size;
  if(clusterStyleCache.has(key))return clusterStyleCache.get(key);
  var radius=size<10?13:size<100?16:size<1000?19:22;
  var style=new ol.style.Style({image:new ol.style.Circle({radius:radius,fill:new ol.style.Fill({color:departmentStyle.color}),stroke:new ol.style.Stroke({color:'#ffffff',width:2.4})}),text:new ol.style.Text({text:size>999?Math.floor(size/100)/10+'k':String(size),fill:new ol.style.Fill({color:'#ffffff'}),font:'600 12px system-ui, sans-serif'})});
  clusterStyleCache.set(key,style);return style;
}
var POINT_RENDER_CAP=5000,AREA_RENDER_CAP=1500;
function eachCoordinate(geometry,fn){
  if(!geometry)return;
  if(geometry.type==='GeometryCollection'){(geometry.geometries||[]).forEach(function(part){eachCoordinate(part,fn);});return;}
  (function walk(c){
    if(!Array.isArray(c))return;
    if(typeof c[0]==='number'){if(Number.isFinite(c[0])&&Number.isFinite(c[1]))fn(c[0],c[1]);return;}
    for(var i=0;i<c.length;i++)walk(c[i]);
  })(geometry.coordinates);
}
function geometryKind(type){if(type==='Point'||type==='MultiPoint')return 0;if(type==='LineString'||type==='MultiLineString')return 1;return 2;}
function buildChunkIndex(start,raw){
  var count=raw.length,bbox=new Float32Array(count*4),kind=new Uint8Array(count),indexOf=new Uint16Array(count),out=0;
  for(var i=0;i<count;i++){
    var g=raw[i]&&raw[i].geometry;if(!g)continue;
    var minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,pts=0;
    eachCoordinate(g,function(lon,lat){
      var x=lonTo3857(lon),y=latTo3857(lat);
      if(x<minX)minX=x;if(y<minY)minY=y;if(x>maxX)maxX=x;if(y>maxY)maxY=y;pts++;
    });
    if(!pts)continue;
    var b4=out*4;bbox[b4]=minX;bbox[b4+1]=minY;bbox[b4+2]=maxX;bbox[b4+3]=maxY;
    kind[out]=geometryKind(g.type);indexOf[out]=i;out++;
  }
  return {start:start,count:out,rawCount:count,bbox:out===count?bbox:bbox.slice(0,out*4),kind:out===count?kind:kind.slice(0,out),indexOf:out===count?indexOf:indexOf.slice(0,out)};
}
function ensureSpatialIndex(item,needed){
  if(item.bbox&&item.bbox.length>=needed*4)return;
  var cap=Math.max(needed,item.bbox?item.bbox.length/4:0,2048);cap=Math.ceil(cap*1.5);
  var bbox=new Float32Array(cap*4),starts=item.mode==='tiles'?(item.chunkOf||[]):new Uint32Array(cap),indexes=new Uint16Array(cap),kind=new Uint8Array(cap);
  if(Array.isArray(starts))starts.length=cap;
  if(item.indexed){
    bbox.set(item.bbox.subarray(0,item.indexed*4));
    if(starts!==item.chunkOf)starts.set(item.chunkOf.subarray(0,item.indexed));
    indexes.set(item.indexOf.subarray(0,item.indexed));
    kind.set(item.kind.subarray(0,item.indexed));
  }
  item.bbox=bbox;item.chunkOf=starts;item.indexOf=indexes;item.kind=kind;
}
function rememberChunk(item,start,raw){
  if(!item.chunkCache)item.chunkCache=new Map();
  item.chunkCache.delete(start);item.chunkCache.set(start,raw);
  if(item.mode==='tiles'&&item.cacheSkipped)return;
  while(item.chunkCache.size>24)item.chunkCache.delete(item.chunkCache.keys().next().value);
}
function appendChunkIndex(item,rec){
  if(!rec||!rec.count)return;
  ensureSpatialIndex(item,item.indexed+rec.count);
  var base=item.indexed,n=rec.count;
  var bbox=rec.bbox instanceof Float32Array?rec.bbox:new Float32Array(rec.bbox);
  var kind=rec.kind instanceof Uint8Array?rec.kind:new Uint8Array(rec.kind);
  var indexOf=rec.indexOf instanceof Uint16Array?rec.indexOf:new Uint16Array(rec.indexOf);
  item.bbox.set(bbox.subarray(0,n*4),base*4);
  item.kind.set(kind.subarray(0,n),base);
  item.indexOf.set(indexOf.subarray(0,n),base);
  item.chunkOf.fill(rec.start,base,base+n);
  if(!item.hasAreas){for(var i=0;i<n;i++)if(kind[i]){item.hasAreas=true;break;}}
  item.indexed=base+n;
}
function rememberFeatures(item,start,raw){
  if(!raw||!raw.length||item.mode==='tiles')return null;
  rememberChunk(item,start,raw);
  var rec=buildChunkIndex(start,raw);
  appendChunkIndex(item,rec);
  return rec;
}
function viewExtent3857(){
  var size=map.getSize();if(!size||!size[0]||!size[1])return null;
  var view=map.getView(),proj=view.getProjection(),extent=view.calculateExtent(size);
  return proj&&proj.getCode()!==MAP_VIEW_CRS?ol.proj.transformExtent(extent,proj,MAP_VIEW_CRS):extent;
}
function bboxHits(bbox,n,extent){var i4=n*4;return bbox[i4+2]+2>=extent[0]&&bbox[i4]-2<=extent[2]&&bbox[i4+3]+2>=extent[1]&&bbox[i4+1]-2<=extent[3];}
function showFeatureLayers(item){if(item.overviewLayer)item.overviewLayer.setVisible(false);item.layer.setVisible(true);if(item.areaLayer)item.areaLayer.setVisible(true);}
function scheduleOverviewRefresh(item){
  if(!item.overviewSource)return;
  var now=Date.now();
  if(!item.lastOverviewAt||now-item.lastOverviewAt>=250){item.lastOverviewAt=now;item.overviewSource.refresh();return;}
  if(!item.overviewTimer)item.overviewTimer=setTimeout(function(){item.overviewTimer=null;item.lastOverviewAt=Date.now();if(item.overviewLayer&&item.overviewLayer.getVisible())item.overviewSource.refresh();},250);
}
function drawOverviewCanvas(item,canvas,extent,pixelRatio){
  if(!item.indexed||!item.bbox)return;
  var ctx=canvas.getContext('2d');if(!ctx)return;
  var w=canvas.width,h=canvas.height,minX=extent[0],minY=extent[1],maxX=extent[2],maxY=extent[3];
  if(maxX<=minX||maxY<=minY)return;
  var sx=w/(maxX-minX),sy=h/(maxY-minY),bbox=item.bbox,kind=item.kind,total=item.indexed;
  var minDot=Math.max(2,2.4*pixelRatio),halfDot=minDot*0.5,minBox=Math.max(1.5,1.6*pixelRatio);
  var color=item.departmentStyle.color,areaFill=item.departmentStyle.fill.replace(/[\d.]+\)$/,'0.46)');
  ctx.lineWidth=Math.max(1,pixelRatio*0.85);ctx.strokeStyle=color;
  var lastKind=-1;
  for(var n=0;n<total;n++){
    var i4=n*4,x0=bbox[i4],y0=bbox[i4+1],x1=bbox[i4+2],y1=bbox[i4+3];
    if(x1<minX||x0>maxX||y1<minY||y0>maxY)continue;
    var k=kind[n],px0=(x0-minX)*sx,py0=(maxY-y1)*sy;
    if(k===0){
      if(lastKind!==0){ctx.fillStyle=color;lastKind=0;}
      ctx.fillRect(px0-halfDot,py0-halfDot,minDot,minDot);
    }else{
      if(lastKind!==1){ctx.fillStyle=areaFill;lastKind=1;}
      var rw=Math.max(minBox,(x1-x0)*sx),rh=Math.max(minBox,(y1-y0)*sy);
      ctx.fillRect(px0,py0,rw,rh);
      if(rw>=3.5||rh>=3.5)ctx.strokeRect(px0,py0,rw,rh);
    }
  }
}
function applyOverview(item,hitCount){
  if(item.renderTimer){clearTimeout(item.renderTimer);item.renderTimer=null;}
  item.source.clear();
  item.layer.setVisible(false);if(item.areaLayer)item.areaLayer.setVisible(false);
  if(item.overviewLayer){item.overviewLayer.setVisible(true);scheduleOverviewRefresh(item);}
  item.shown=hitCount;
}
function pointFeatureAt(item,n){
  var i4=n*4,x=(item.bbox[i4]+item.bbox[i4+2])*0.5,y=(item.bbox[i4+1]+item.bbox[i4+3])*0.5;
  var ll=ol.proj.toLonLat([x,y]),point=new ol.Feature(new ol.geom.Point([x,y]));
  point.set('csdiPageStart',item.chunkOf[n]);point.set('csdiFeatureIndex',item.indexOf[n]);point.set('longitude',ll[0]);point.set('latitude',ll[1]);return point;
}
function applyIndexedPoints(item,hits){
  showFeatureLayers(item);item.source.clear();
  var pts=[];for(var i=0;i<hits.length&&pts.length<POINT_RENDER_CAP;i++)pts.push(pointFeatureAt(item,hits[i]));
  if(pts.length)item.source.addFeatures(pts);item.shown=pts.length;
}
function renderViewport(item){
  if(!item.bbox)return;
  var token=item.renderToken=(item.renderToken||0)+1,extent=viewExtent3857();if(!extent)return;
  var hits=[],areas=0,bbox=item.bbox,kind=item.kind,total=item.indexed;
  for(var n=0;n<total;n++){if(!bboxHits(bbox,n,extent))continue;hits.push(n);if(kind[n])areas++;}
  if((areas>0&&areas>AREA_RENDER_CAP)||(areas===0&&hits.length>POINT_RENDER_CAP)){applyOverview(item,hits.length);return;}
  if(!areas){applyIndexedPoints(item,hits);return;}
  if(item.overviewLayer){item.overviewLayer.setVisible(true);scheduleOverviewRefresh(item);}
  clearTimeout(item.renderTimer);
  item.renderTimer=setTimeout(function(){drawViewportGeometries(item,token,hits);},140);
}
async function loadChunksForPages(item,pages){
  var missing=[],resolved=new Map();
  for(var i=0;i<pages.length;i++){
    var p=pages[i],cached=item.chunkCache&&item.chunkCache.get(p);
    if(cached)resolved.set(p,cached);else missing.push(p);
  }
  if(!missing.length)return resolved;
  try{
    var records=await cacheReadChunks(item.cacheKey,missing);
    var entries=Array.from(records.entries());
    await Promise.all(entries.map(async function(entry){
      var features=await decodeChunkFeatures(entry[1]);
      if(features){rememberChunk(item,entry[0],features);resolved.set(entry[0],features);}
    }));
  }catch(e){console.warn('Viewport chunk read failed:',e);}
  return resolved;
}
async function drawViewportGeometries(item,token,hits){
  var areaHits=[],pointHits=[];
  for(var i=0;i<hits.length;i++){(item.kind[hits[i]]?areaHits:pointHits).push(hits[i]);}
  if(areaHits.length>AREA_RENDER_CAP)areaHits=areaHits.slice(0,AREA_RENDER_CAP);
  var byChunk=new Map();
  for(var a=0;a<areaHits.length;a++){var start=item.chunkOf[areaHits[a]];if(!byChunk.has(start))byChunk.set(start,[]);byChunk.get(start).push(areaHits[a]);}
  var starts=Array.from(byChunk.keys()).sort(function(a,b){return byChunk.get(b).length-byChunk.get(a).length;});
  var raws=[],metas=[];
  for(var offset=0;offset<starts.length&&raws.length<AREA_RENDER_CAP;offset+=16){
    if(item.renderToken!==token)return;
    var batchPages=starts.slice(offset,offset+16),chunkMap=await loadChunksForPages(item,batchPages);
    if(item.renderToken!==token)return;
    for(var s=0;s<batchPages.length&&raws.length<AREA_RENDER_CAP;s++){
      var page=batchPages[s],raw=chunkMap.get(page);if(!raw)continue;
      var members=byChunk.get(page);
      for(var m=0;m<members.length&&raws.length<AREA_RENDER_CAP;m++){var index=item.indexOf[members[m]],feature=raw[index];if(!feature)continue;raws.push(feature);metas.push({start:page,index:index});}
    }
    await new Promise(function(resolve){setTimeout(resolve,0);});
  }
  if(item.renderToken!==token)return;
  var features=raws.length?new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:raws},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'}):[];
  for(var f=0;f<features.length;f++){features[f].set('csdiPageStart',metas[f].start);features[f].set('csdiFeatureIndex',metas[f].index);}
  var room=POINT_RENDER_CAP-features.length,pts=[];
  for(var p=0;p<pointHits.length&&pts.length<room;p++)pts.push(pointFeatureAt(item,pointHits[p]));
  showFeatureLayers(item);item.source.clear();
  if(features.length||pts.length)item.source.addFeatures(features.concat(pts));
  item.shown=features.length+pts.length;if(csdiState.selected.size)showSelected();
}
function publishFeatures(item,features,raw,start,preIndexed){
  if(!preIndexed)rememberFeatures(item,start,raw);
  var large=item.mode!=='tiles'&&((Number.isInteger(item.total)&&item.total>LARGE_WFS_THRESHOLD)||item.loaded>LARGE_WFS_THRESHOLD);
  if(large){if(item.renderMode!=='viewport'){item.renderMode='viewport';item.source.clear();}renderViewport(item);return;}
  if(features)queueFeatures(item,features);
}
async function resolveCachedEntry(item,pageStart,featureIndex,fallback){
  try{
    var raw=item.chunkCache&&item.chunkCache.get(pageStart);
    if(!raw){var rec=await cacheRequest('chunks',[item.cacheKey,pageStart]);raw=await decodeChunkFeatures(rec);if(raw)rememberChunk(item,pageStart,raw);}
    var entry=Array.isArray(raw)?raw[featureIndex]:null;
    if(entry)return Object.assign({},entry.properties||{},entry.id!=null?{id:entry.id}:{});
  }catch(e){console.warn('Saved feature lookup failed:',e);}
  return fallback||{};
}
async function resolveCachedFeature(item,feature){
  return resolveCachedEntry(item,feature.get('csdiPageStart'),feature.get('csdiFeatureIndex'),{longitude:feature.get('longitude'),latitude:feature.get('latitude')});
}
function inspectOverviewAt(item,coordinate,resolution){
  if(!item.indexed||!item.bbox||!item.overviewLayer||!item.overviewLayer.getVisible())return null;
  var pad=Math.max(4,(resolution||1)*6),minX=coordinate[0]-pad,minY=coordinate[1]-pad,maxX=coordinate[0]+pad,maxY=coordinate[1]+pad;
  var bbox=item.bbox,total=item.indexed,matches=[],count=0;
  for(var n=0;n<total;n++){
    var i4=n*4;
    if(bbox[i4+2]<minX||bbox[i4]>maxX||bbox[i4+3]<minY||bbox[i4+1]>maxY)continue;
    count++;if(matches.length<5)matches.push({start:item.chunkOf[n],index:item.indexOf[n]});
  }
  if(!count)return null;
  if(count>5)return {count:count};
  return {count:count,load:function(){return Promise.all(matches.map(function(m){return resolveCachedEntry(item,m.start,m.index,{});}));}};
}
async function selectedHkGeoTilesWfsForExport(){
  var snapshots=[];
  for(var entry of csdiState.selected){
    var item=entry[1],features=[],itemUrl;
    try{itemUrl=new URL(item.url);}catch(error){continue;}
    if(itemUrl.hostname!=='hkgeotiles.app'||itemUrl.pathname.replace(/\/+$/,'')!=='/wfs')continue;
    if(item.indexed){
      var starts=Array.from(new Set(Array.from(item.chunkOf.slice(0,item.indexed))));
      for(var offset=0;offset<starts.length;offset+=16){
        var pages=starts.slice(offset,offset+16),chunks=await loadChunksForPages(item,pages);
        pages.forEach(function(start){var raw=chunks.get(start);if(!raw)throw new Error('Loaded WFS data unavailable for export: '+item.label);raw.forEach(function(feature){features.push(feature);});});
      }
    }else{
      var points=item.layer.getSource().getSource().getFeatures(),areas=item.areaLayer.getSource().getFeatures();
      features=new ol.format.GeoJSON().writeFeaturesObject(points.concat(areas,item.pendingFeatures||[]),{featureProjection:'EPSG:3857',dataProjection:'EPSG:4326'}).features;
    }
    var style=item.departmentStyle;
    snapshots.push({id:entry[0],title:item.label,url:item.url,name:item.name,visible:true,loaded:features.length,total:item.total,complete:item.complete&&item.mode!=='tiles',style:{color:style.color,fill:style.fill,shape:style.shape,lineDash:style.lineDash},data:{type:'FeatureCollection',features:features}});
  }
  return snapshots;
}
export { selectedHkGeoTilesWfsForExport };

function addCsdi(url,name,title,dataset,department){
  var key=url+'|'+name;if(csdiState.selected.has(key))return;
  department=department||'Other data providers';
  var isHkGeoTiles=url===HKGEOTILES_WFS_URL;
  var styleKey=isHkGeoTiles?'HKGeoTiles.app|'+name:department;
  var departmentStyle=styleForDepartment(styleKey),legendLabel=isHkGeoTiles?title:department;
  // Points render through a cluster source; lines and polygons use a plain layer.
  var pointSrc=new ol.source.Vector(),areaSrc=new ol.source.Vector();
  var src={clear:function(){pointSrc.clear();areaSrc.clear();},addFeatures:function(features){
    var pts=[],areas=[];
    features.forEach(function(f){var g=f.getGeometry();if(g&&g.getType()==='Point')pts.push(f);else areas.push(f);});
    if(pts.length)pointSrc.addFeatures(pts);if(areas.length)areaSrc.addFeatures(areas);
  }};
  var clustered=new ol.source.Cluster({source:pointSrc,distance:36,minDistance:18});
  var layer=new ol.layer.Vector({source:clustered,style:function(feature){
    var members=feature.get('features');
    if(members&&members.length>1)return clusterStyleFor(departmentStyle,members.length);
    return departmentStyle.style;
  },zIndex:1000+csdiState.selected.size});
  var areaLayer=new ol.layer.Vector({source:areaSrc,style:departmentStyle.style,zIndex:999+csdiState.selected.size});
  var labelText=department+' — '+dataset+' — '+title;
  layer.set('csdiWfsLabel',labelText);areaLayer.set('csdiWfsLabel',labelText);
  var item=null;
  var overviewSource=new ol.source.ImageCanvas({ratio:1,canvasFunction:function(extent,resolution,pixelRatio,size){
    var canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(size[0]));canvas.height=Math.max(1,Math.round(size[1]));
    if(item)drawOverviewCanvas(item,canvas,extent,pixelRatio);
    return canvas;
  }});
  var overviewLayer=new ol.layer.Image({source:overviewSource,visible:false,zIndex:998+csdiState.selected.size});
  overviewLayer.set('csdiWfsLabel',labelText);
  map.addLayer(overviewLayer);
  map.addLayer(areaLayer);
  map.addLayer(layer);
  item={url:url,name:name,label:dataset+' — '+title,department:department,legendLabel:legendLabel,departmentStyle:departmentStyle,layer:layer,areaLayer:areaLayer,overviewLayer:overviewLayer,overviewSource:overviewSource,source:src,status:t('status-loading-hk'),statusKey:'status-loading-hk',controller:null,loaded:0,nextIndex:0,total:null,countChecked:false,complete:false,blocked:false,seenPages:new Set(),cacheKey:layerCacheKey(url,name),cacheCreated:Date.now(),cacheChecked:false,cacheProblem:false,cacheSkipped:false,cacheChoicePending:false,storageNote:'',refreshing:false,restoring:false,generation:0,mode:null,transport:null,oidField:null,tiles:new Set(),tileBatches:new Set(),tileProgress:new Map(),seenFeatures:new Set(),pendingFeatures:[],indexed:0,chunkOf:null,indexOf:null,kind:null,bbox:null,chunkCache:null,hasAreas:false,renderToken:0,renderTimer:null,overviewTimer:null,lastOverviewAt:0,renderMode:null,shown:0};
  var resolveFeature=function(feature){return resolveCachedFeature(item,feature);};layer.set('csdiResolveFeature',resolveFeature);areaLayer.set('csdiResolveFeature',resolveFeature);
  overviewLayer.set('csdiOverviewQuery',function(coord,res){return inspectOverviewAt(item,coord,res);});
  csdiState.selected.set(key,item);
  document.querySelectorAll('.csdi-types input[type=checkbox]').forEach(function(box){if(box.dataset.key===key)box.checked=true;});
  showSelected();updateMapLegend();loadWfs(item,key);
}
async function loadWfs(item,key){
  if(item.controller||item.complete||item.blocked)return;
  var pageSize=WFS_PAGE_SIZE,pageSizeDynamic=pageSize,controller=new AbortController(),gen=item.generation||0;item.controller=controller;item.pauseRequested=false;
  setItemStatus(item,'status-checking-saved');showSelected();
  try{
    if(!item.cacheChecked){
      item.restoring=true;
      try{
        var meta=await cacheRequest('layers',item.cacheKey);
        if(meta&&(!Number.isFinite(meta.expiresAt)||!Number.isFinite(meta.createdAt)||meta.expiresAt<=Date.now())){await cacheDelete(item.cacheKey);meta=null;}
        if(meta&&!meta.complete&&meta.mode!=='tiles'&&meta.total>LARGE_WFS_THRESHOLD){await cacheDelete(item.cacheKey);meta=null;}
        if(meta){
          var metaNext=Number.isSafeInteger(meta.nextIndex)&&meta.nextIndex>=0?meta.nextIndex:-1;
          if(metaNext<0)throw new Error('Saved WFS metadata invalid');
          item.cacheCreated=meta.createdAt;item.total=Number.isSafeInteger(meta.total)&&meta.total>=0?meta.total:null;item.countChecked=!!meta.countChecked;
          item.mode=meta.mode==='tiles'?'tiles':'full';item.transport=meta.transport==='arcgis'||meta.transport==='wfs'?meta.transport:null;
          item.oidField=typeof meta.oidField==='string'&&meta.oidField?meta.oidField:null;
          if(item.mode==='tiles'||item.total>LARGE_WFS_THRESHOLD)item.renderMode='viewport';
          item.seenPages=new Set(Array.isArray(meta.seenPages)?meta.seenPages:[]);
          if(item.mode==='tiles'){
            var tileList=Array.isArray(meta.tiles)?meta.tiles:[],batchList=Array.isArray(meta.tileBatches)?meta.tileBatches:[];
            var tileIndexes=new Map((await cacheReadAllIndexes(item.cacheKey)).map(function(record){return [record.start,record];}));
            var restoreTileBatch=async function(batchKey){
              if(controller.signal.aborted){var abortBatch=new DOMException('Aborted','AbortError');abortBatch.duringRestore=true;throw abortBatch;}
              var separator=batchKey.lastIndexOf('@'),tileKey=batchKey.slice(0,separator),batchStart=Number(batchKey.slice(separator+1));
              if(separator<0||typeof tileKey!=='string'||!Number.isSafeInteger(batchStart)||batchStart<0)throw new Error('Saved WFS metadata invalid');
              var index=tileIndexes.get(batchKey);
              if(!index||!Array.isArray(index.ids)){
                var batch=await cacheRequest('chunks',[item.cacheKey,batchKey]),batchFeatures=await decodeChunkFeatures(batch);
                if(!batch||batch.start!==batchKey||!Array.isArray(batchFeatures))throw new Error('Saved WFS batch missing');
                index=buildChunkIndex(batchKey,batchFeatures);
                index.ids=batchFeatures.map(function(feature){return featureIdOf(feature,item.oidField);});
                index.nextIndex=batch.nextIndex||batchStart+batchFeatures.length;
              }
              index.ids.forEach(function(id){item.seenFeatures.add(id);});
              appendChunkIndex(item,index);item.tileBatches.add(batchKey);item.loaded+=index.rawCount;
              item.tileProgress.set(tileKey,Math.max(item.tileProgress.get(tileKey)||0,index.nextIndex));
            };
            if(batchList.length){for(var tb=0;tb<batchList.length;tb++)await restoreTileBatch(batchList[tb]);}
            for(var ti=0;ti<tileList.length;ti++){
              if(typeof tileList[ti]!=='string')throw new Error('Saved WFS metadata invalid');
              item.tiles.add(tileList[ti]);
              if(batchList.length)continue;
              var legacyKey=tileList[ti],legacyChunk=await cacheRequest('chunks',[item.cacheKey,legacyKey]),legacyRaw=await decodeChunkFeatures(legacyChunk);
              if(!legacyChunk||legacyChunk.start!==legacyKey||!Array.isArray(legacyRaw))throw new Error('Saved WFS batch missing');
              for(var lf=0;lf<legacyRaw.length;lf++)item.seenFeatures.add(featureIdOf(legacyRaw[lf]));
              appendChunkIndex(item,buildChunkIndex(legacyKey,legacyRaw));item.loaded+=legacyRaw.length;
              setItemStatus(item,'status-restoring',{count:true});showSelected();await new Promise(function(resolve){setTimeout(resolve,0);});
            }
          }else{
            var fastRestored=false;
            if(item.renderMode==='viewport'&&metaNext>0){
              var indexList=await cacheReadAllIndexes(item.cacheKey);
              if(indexList&&indexList.length){
                indexList.sort(function(a,b){return a.start-b.start;});
                var idxCursor=0,valid=true;
                for(var ii=0;ii<indexList.length;ii++){
                  var rec=indexList[ii],step=Number.isSafeInteger(rec.rawCount)&&rec.rawCount>0?rec.rawCount:rec.count;
                  if(rec.start!==idxCursor||step<=0||idxCursor+step>metaNext){valid=false;break;}
                  idxCursor+=step;
                }
                if(valid&&idxCursor===metaNext){
                  var totalIndexed=0;for(var ti2=0;ti2<indexList.length;ti2++)totalIndexed+=indexList[ti2].count||0;
                  ensureSpatialIndex(item,totalIndexed);
                  for(var ri=0;ri<indexList.length;ri++)appendChunkIndex(item,indexList[ri]);
                  item.loaded=metaNext;item.nextIndex=metaNext;fastRestored=true;
                }
              }
            }
            if(!fastRestored){
              var cursor=0,builtIndexes=[];
              while(cursor<metaNext){
                if(controller.signal.aborted){var abortErr=new DOMException('Aborted','AbortError');abortErr.duringRestore=true;throw abortErr;}
                var cached=await cacheRequest('chunks',[item.cacheKey,cursor]),cachedRaw=await decodeChunkFeatures(cached);
                if(!cached||cached.start!==cursor||!Array.isArray(cachedRaw)||!cachedRaw.length||cursor+cachedRaw.length>metaNext)throw new Error('Saved WFS batch missing');
                var pageStart=cursor,builtRec=rememberFeatures(item,pageStart,cachedRaw);
                if(builtRec)builtIndexes.push(builtRec);
                cursor+=cachedRaw.length;item.loaded=cursor;item.nextIndex=cursor;
                if(item.renderMode!=='viewport'){var restored=new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:cachedRaw},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});queueFeatures(item,restored);}
                setItemStatus(item,'status-restoring',{count:true});showSelected();await new Promise(function(resolve){setTimeout(resolve,0);});
              }
              if(builtIndexes.length){try{await cacheSaveIndexes(item.cacheKey,builtIndexes);}catch(idxErr){}}
            }
          }
          if(item.renderMode==='viewport')renderViewport(item);if(meta.complete){item.complete=true;item.restoring=false;item.cacheChecked=true;setItemStatus(item,'status-restored',{count:true});return;}
        }
      }catch(e){
        if(e.name==='AbortError'){
          // Pause during restore: keep the saved data and reset the in-memory
          // state so Resume restarts the restore from the first saved batch.
          resetItemMemory(item);item.restoring=false;
          throw e;
        }
        console.warn('Cannot restore WFS cache:',e);resetItemMemory(item);item.cacheCreated=Date.now();
        try{await cacheDelete(item.cacheKey);}catch(err){item.cacheProblem=true;}
      }
      item.restoring=false;
      item.cacheChecked=true;
    }
    if(!item.arcgisQueryUrl&&item.transport!=='wfs'&&isCsdiWfsUrl(item.url)){
      applyArcGisTarget(item,await resolveCsdiArcGisQuery(item.url,item.name,controller.signal));
    }
    var consecutiveFailures=0,cleanPages=0,pageDelay=LARGE_PAGE_DELAY_MS,repeatRecoveries=0;
    var noProgressSince=Date.now();
    if(!item.countChecked){
      setItemStatus(item,'status-checking-total',{note:true});showSelected();
      item.total=await fetchWfsTotal(item,controller.signal);item.countChecked=true;
      if(!item.nextIndex&&item.total>LARGE_WFS_THRESHOLD){item.mode='tiles';item.renderMode='viewport';}
      if(!await writeCache(item,null)){cacheChoiceStatus(item);return;}
    }
    if(item.mode==='tiles')return await loadWfsTiles(item,key,controller,gen,pageSize);
    while(true){
      if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
      if(Date.now()-noProgressSince>NO_PROGRESS_TIMEOUT_MS)throw new Error('WFS loading made no progress for over '+Math.round(NO_PROGRESS_TIMEOUT_MS/60000)+' minutes');
      setItemStatus(item,'status-loading',{count:true,note:true});showSelected();
      var data,requestedPageSize=pageSizeDynamic;
      try{
        data=await fetchDataPage(item,item.nextIndex,requestedPageSize,controller.signal);
        consecutiveFailures=0;cleanPages++;
        if(cleanPages>=5&&pageDelay>LARGE_PAGE_DELAY_MS)pageDelay=Math.max(LARGE_PAGE_DELAY_MS,Math.round(pageDelay*0.8));
        if(cleanPages>=3&&pageSizeDynamic<WFS_PAGE_SIZE)pageSizeDynamic=relaxRetryPageSize(pageSizeDynamic);
      }catch(pageErr){
        if(pageErr.name==='AbortError')throw pageErr;
        consecutiveFailures++;cleanPages=0;
        if(consecutiveFailures>MAX_AUTO_RETRY_ROUNDS)throw pageErr;
        if(consecutiveFailures>=2)pageSizeDynamic=reduceRetryPageSize(pageSizeDynamic);
        pageDelay=Math.min(2000,Math.max(600,Math.round(pageDelay*1.5)));
        var waitMs=Math.min(60000,4000*Math.pow(2,Math.min(consecutiveFailures-1,4)))+Math.floor(Math.random()*1000);
        setItemStatus(item,'status-retrying',{count:true,note:true,seconds:Math.ceil(waitMs/1000),attempt:consecutiveFailures});showSelected();
        console.warn('CSDI WFS page failed; retrying in '+Math.ceil(waitMs/1000)+'s (attempt '+consecutiveFailures+'):',pageErr);
        await waitUntilOnline(controller.signal);
        await abortableDelay(controller.signal,waitMs);
        continue;
      }
      if(item.controller!==controller||csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      var raw=data.features;
      if(!raw.length){
        if(item.total!==null&&item.loaded!==item.total){item.blocked=true;setItemStatus(item,'status-incomplete',{note:true});return;}
        item.complete=true;if(!await writeCache(item,null)){cacheChoiceStatus(item);return;}if(item.renderMode==='viewport')renderViewport(item);break;
      }
      var firstKey=featureIdOf(raw[0],item.oidField);
      if(item.seenPages.has(firstKey)){
        repeatRecoveries++;consecutiveFailures++;cleanPages=0;
        if(repeatRecoveries<=MAX_REPEAT_RECOVERY&&consecutiveFailures<=MAX_AUTO_RETRY_ROUNDS){
          pageSizeDynamic=reduceRetryPageSize(pageSizeDynamic);
          pageDelay=Math.min(2000,Math.max(600,Math.round(pageDelay*1.4)));
          var repeatWait=Math.min(60000,5000*Math.pow(2,Math.min(repeatRecoveries-1,4)))+Math.floor(Math.random()*1200);
          setItemStatus(item,'status-retrying',{count:true,note:true,seconds:Math.ceil(repeatWait/1000),attempt:consecutiveFailures});showSelected();
          console.warn('CSDI WFS repeated page at offset '+item.nextIndex+'; retrying with smaller page size ('+pageSizeDynamic+').');
          await waitUntilOnline(controller.signal);
          await abortableDelay(controller.signal,repeatWait);
          continue;
        }
        item.blocked=true;setItemStatus(item,'status-repeated',{count:true,note:true});return;
      }
      repeatRecoveries=0;
      var start=item.nextIndex,large=item.mode!=='tiles'&&((Number.isInteger(item.total)&&item.total>LARGE_WFS_THRESHOLD)||item.loaded+raw.length>LARGE_WFS_THRESHOLD);
      var features=large?null:new ol.format.GeoJSON().readFeatures(data,{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
      var indexRec=buildChunkIndex(start,raw);
      item.seenPages.add(firstKey);item.loaded+=raw.length;item.nextIndex+=raw.length;
      if(!await writeCache(item,{start:start,features:raw},indexRec)){item.seenPages.delete(firstKey);item.loaded-=raw.length;item.nextIndex=start;cacheChoiceStatus(item);return;}
      if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      rememberChunk(item,start,raw);appendChunkIndex(item,indexRec);
      noProgressSince=Date.now();
      publishFeatures(item,features,raw,start,true);setItemStatus(item,'status-loading',{count:true,note:true});showSelected();
      if(raw.length<requestedPageSize){
        if(item.total!==null&&item.loaded<item.total){item.blocked=true;setItemStatus(item,'status-incomplete',{note:true});return;}
        item.complete=true;if(!await writeCache(item,null)){cacheChoiceStatus(item);return;}if(item.renderMode==='viewport')renderViewport(item);break;
      }
      await abortableDelay(controller.signal,(large||(isCsdiWfsUrl(item.url)&&item.loaded>=WFS_PAGE_SIZE*5))?pageDelay:0);
    }
    setItemStatus(item,item.total===null?'status-loaded-unknown':'status-loaded-hk',{count:true});
  }catch(err){
    if((item.generation||0)===gen){
      if(err.name==='AbortError'){if(item.pauseRequested)setItemStatus(item,err.duringRestore?'status-paused-restore':'status-paused',{count:true,note:true});}
      else{setItemStatus(item,'status-interrupted',{count:true,note:true});console.warn('CSDI WFS:',err);}
    }
  }finally{flushFeatures(item,gen);if(item.controller===controller)item.controller=null;if(csdiState.selected.get(key)===item)showSelected();}
}
function featureIdOf(f,oidField){var p=f.properties||{};return String(f.id||p.GmlID||(oidField&&p[oidField])||p.OBJECTID||p.objectid||JSON.stringify(f));}
function tileExtent(tile){
  var parts=tile.split(':'),y0=HK_Y0+Number(parts[0])*TILE_METRES,x0=HK_X0+Number(parts[1])*TILE_METRES;
  return [x0,y0,Math.min(HK_X1,x0+TILE_METRES),Math.min(HK_Y1,y0+TILE_METRES)];
}
function tileBbox(tile){return formatWfsBbox(tileExtent(tile));}
function visibleTileKeys(){
  var extent=viewExtent3857();if(!extent)return [];
  var xMin=Math.max(HK_X0,extent[0]),yMin=Math.max(HK_Y0,extent[1]),xMax=Math.min(HK_X1,extent[2]),yMax=Math.min(HK_Y1,extent[3]);
  if(xMin>=xMax||yMin>=yMax)return [];
  var j0=Math.max(0,Math.floor((xMin-HK_X0)/TILE_METRES+1e-9)),j1=Math.min(HK_TILE_COLS-1,Math.floor((xMax-HK_X0)/TILE_METRES-1e-9));
  var i0=Math.max(0,Math.floor((yMin-HK_Y0)/TILE_METRES+1e-9)),i1=Math.min(HK_TILE_ROWS-1,Math.floor((yMax-HK_Y0)/TILE_METRES-1e-9));
  var keys=[];for(var i=i0;i<=i1;i++)for(var j=j0;j<=j1;j++)keys.push(i+':'+j);
  // Start near the map centre so visible features appear sooner.
  var view=map.getView(),centre=view.getCenter(),proj=view.getProjection();
  if(centre&&proj&&proj.getCode()!==MAP_VIEW_CRS)centre=ol.proj.transform(centre,proj,MAP_VIEW_CRS);
  if(centre)keys.sort(function(a,b){function distance(key){var e=tileExtent(key),cx=(e[0]+e[2])*0.5,cy=(e[1]+e[3])*0.5;return Math.pow(cx-centre[0],2)+Math.pow(cy-centre[1],2);}return distance(a)-distance(b);});
  return keys;
}
// Load a large layer one viewport tile at a time and checkpoint every page.
async function loadWfsTiles(item,key,controller,gen,pageSize){
  var deferred=new Set();
  tileLoop: while(true){
    if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
    var visible=visibleTileKeys(),missing=visible.filter(function(tileKey){return !item.tiles.has(tileKey);});
    item.visibleTiles=visible.length;item.coveredTiles=visible.length-missing.length;
    if(item.tiles.size>=HK_TILE_COUNT){
      item.complete=true;if(!await writeCache(item,null)){item.complete=false;cacheChoiceStatus(item);return;}
      setItemStatus(item,'status-tiles-complete',{count:true});showSelected();return;
    }
    var tile=missing.find(function(tileKey){return !deferred.has(tileKey);});
    if(!tile){
      setItemStatus(item,missing.length?'status-areas-failed':'status-viewed',{count:true,note:true});showSelected();return;
    }
    var extent=tileExtent(tile),start=item.tileProgress.get(tile)||0,tileFailures=0,tilePageSize=pageSize,tileWait=0;
    while(true){
      if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
      if((start||tileFailures)&&!visibleTileKeys().includes(tile))continue tileLoop;
      var data,raw,firstKey,request=new AbortController();
      var cancelRequest=function(){request.abort();};
      controller.signal.addEventListener('abort',cancelRequest,{once:true});
      item.tileRequest={tile:tile,cancel:cancelRequest};
      try{
        if(tileWait){await waitUntilOnline(request.signal);await abortableDelay(request.signal,tileWait);}
        setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
        data=await fetchDataPage(item,start,tilePageSize,request.signal,extent);
        raw=data.features;
        firstKey=raw.length?tile+'|'+featureIdOf(raw[0],item.oidField):null;
        if(firstKey&&item.seenPages.has(firstKey))throw new Error('Repeated WFS page for '+tile+' at '+start);
        tileFailures=0;tileWait=0;
      }catch(err){
        if(request.signal.aborted&&!controller.signal.aborted)continue tileLoop;
        if(err.name==='AbortError')throw err;
        tileFailures++;
        if(tileFailures>=MAX_REPEAT_RECOVERY){console.warn('CSDI WFS map area deferred after retries:',err);deferred.add(tile);break;}
        tilePageSize=reduceRetryPageSize(tilePageSize);
        tileWait=Math.min(45000,3000*Math.pow(2,Math.min(tileFailures-1,4)))+Math.floor(Math.random()*900);
        setItemStatus(item,'status-retrying',{count:true,note:true,seconds:Math.ceil(tileWait/1000),attempt:tileFailures});showSelected();
        continue;
      }finally{
        controller.signal.removeEventListener('abort',cancelRequest);
        if(item.controller===controller)item.tileRequest=null;
      }
      if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
      if(item.controller!==controller||csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      if(!raw.length)break;
      var batchKey=tile+'@'+start,fresh=[],ids=[];
      for(var index=0;index<raw.length;index++){
        var id=featureIdOf(raw[index],item.oidField);
        if(item.seenFeatures.has(id))continue;
        item.seenFeatures.add(id);ids.push(id);fresh.push(raw[index]);
      }
      start+=raw.length;
      var indexRec=buildChunkIndex(batchKey,fresh);indexRec.ids=ids;indexRec.nextIndex=start;
      item.seenPages.add(firstKey);item.tileBatches.add(batchKey);item.loaded+=fresh.length;
      if(!await writeCache(item,{start:batchKey,features:fresh,nextIndex:start},indexRec)){
        ids.forEach(function(id){item.seenFeatures.delete(id);});
        item.seenPages.delete(firstKey);item.tileBatches.delete(batchKey);item.loaded-=fresh.length;
        cacheChoiceStatus(item);return;
      }
      if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      item.tileProgress.set(tile,start);rememberChunk(item,batchKey,fresh);appendChunkIndex(item,indexRec);renderViewport(item);
      setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
      if(raw.length<tilePageSize)break;
      if(tilePageSize<pageSize)tilePageSize=relaxRetryPageSize(tilePageSize);
      await abortableDelay(controller.signal,LARGE_PAGE_DELAY_MS);
    }
    if(deferred.has(tile))continue;
    item.tiles.add(tile);
    if(!await writeCache(item,null)){item.tiles.delete(tile);cacheChoiceStatus(item);return;}
    if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
    setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
    await abortableDelay(controller.signal,LARGE_PAGE_DELAY_MS);
  }
}
var csdiMoveTimer=null;
map.on(['moveend','change:size'],function(){
  clearTimeout(csdiMoveTimer);
  csdiMoveTimer=setTimeout(function(){
    csdiState.selected.forEach(function(item,key){
      if(item.renderMode==='viewport'){renderViewport(item);showSelected();}
      if(item.tileRequest&&!visibleTileKeys().includes(item.tileRequest.tile))item.tileRequest.cancel();
      if(item.mode==='tiles'&&!item.pauseRequested&&!item.complete&&!item.blocked&&!item.controller&&!item.cacheChoicePending)loadWfs(item,key);
    });
  },300);
});
function safeGeoJsonFilename(value){return (value||'wfs-layer').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,100)||'wfs-layer';}
function saveDownloadedFile(blob,filename){var objectUrl=URL.createObjectURL(blob),link=document.createElement('a');link.href=objectUrl;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(objectUrl);},60000);}
async function downloadWfsGeoJson(url,name,title,button){
  button.disabled=true;button.textContent='…';button.title=t('downloading-geojson');button.setAttribute('aria-label',button.title);
  var writable=null,opfsRoot=null,opfsName='',cancelled=false,pickerUsed=false;
  try{
    var filename=safeGeoJsonFilename(title||name)+'.geojson';
    if(window.showSaveFilePicker){
      try{var handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'GeoJSON',accept:{'application/geo+json':['.geojson']}}]});writable=await handle.createWritable();pickerUsed=true;}
      catch(err){if(err&&err.name==='AbortError'){cancelled=true;return;}console.warn('File picker unavailable; using a streamed fallback:',err);}
    }
    var parts=[],startIndex=0,featureCount=0,pageSize=WFS_PAGE_SIZE,seenPages=new Set(),controller=new AbortController(),first=true;
    var cacheKey=layerCacheKey(url,name);
    var cachedMeta=null;
    try{var m=await cacheRequest('layers',cacheKey);if(m&&m.complete&&m.mode==='full'&&Number.isFinite(m.expiresAt)&&m.expiresAt>Date.now()&&Number.isSafeInteger(m.nextIndex)&&m.nextIndex>0)cachedMeta=m;}catch(e){}
    var expectedTotal=cachedMeta?(Number.isSafeInteger(cachedMeta.total)?cachedMeta.total:cachedMeta.nextIndex):null;
    var downloadItem={url:url,name:name,arcgisQueryUrl:null,oidField:null,transport:null,loaded:0,countChecked:false};
    if(!cachedMeta){
      applyArcGisTarget(downloadItem,await resolveCsdiArcGisQuery(url,name,controller.signal));
      expectedTotal=await fetchWfsTotal(downloadItem,controller.signal);downloadItem.countChecked=true;
    }
    if(!writable&&navigator.storage&&navigator.storage.getDirectory){opfsRoot=await navigator.storage.getDirectory();opfsName='csdi-download-'+Date.now()+'.geojson';writable=await (await opfsRoot.getFileHandle(opfsName,{create:true})).createWritable();}
    if(!writable&&expectedTotal!==null&&expectedTotal>LARGE_WFS_THRESHOLD)throw new Error('This browser cannot stream a large GeoJSON download');
    var writePart=async function(text){if(writable)await writable.write(text);else parts.push(text);};
    await writePart('{"type":"FeatureCollection","name":'+JSON.stringify(name)+',"features":[');
    if(cachedMeta){
      var cursor=0;
      while(cursor<cachedMeta.nextIndex){
        var rec=await cacheRequest('chunks',[cacheKey,cursor]),raw=await decodeChunkFeatures(rec);
        if(!rec||!Array.isArray(raw)||!raw.length)throw new Error('Cached WFS chunk missing at '+cursor);
        var encoded=[];for(var ci=0;ci<raw.length;ci++)encoded.push((first?'':',')+JSON.stringify(raw[ci])),first=false;
        await writePart(encoded.join(''));featureCount+=raw.length;cursor+=raw.length;
        button.title=t('status-loading',{loaded:featureCount.toLocaleString(),total:Number.isInteger(expectedTotal)?expectedTotal.toLocaleString():featureCount.toLocaleString(),note:''});button.setAttribute('aria-label',button.title);
        await new Promise(function(resolve){setTimeout(resolve,0);});
      }
    }else{
      var dlFailures=0,dlDelay=LARGE_PAGE_DELAY_MS,dlPageSize=pageSize,dlRepeatRecoveries=0;
      while(true){
        downloadItem.loaded=featureCount;
        if(!downloadItem.countChecked){expectedTotal=await fetchWfsTotal(downloadItem,controller.signal);downloadItem.countChecked=true;}
        var data,requestedDownloadPageSize=dlPageSize;
        try{
          data=await fetchDataPage(downloadItem,startIndex,requestedDownloadPageSize,controller.signal);
          dlFailures=0;
          if(dlPageSize<WFS_PAGE_SIZE)dlPageSize=relaxRetryPageSize(dlPageSize);
        }catch(dlErr){
          if(dlErr.name==='AbortError')throw dlErr;
          dlFailures++;if(dlFailures>MAX_AUTO_RETRY_ROUNDS)throw dlErr;
          if(dlFailures>=2)dlPageSize=reduceRetryPageSize(dlPageSize);
          dlDelay=Math.min(2000,Math.max(600,Math.round(dlDelay*1.5)));
          var dlWait=Math.min(60000,4000*Math.pow(2,Math.min(dlFailures-1,4)))+Math.floor(Math.random()*1000);
          button.title=t('status-retrying',{seconds:Math.ceil(dlWait/1000),attempt:dlFailures,count:featureCount.toLocaleString(),note:''});button.setAttribute('aria-label',button.title);
          console.warn('WFS download page failed; retrying in '+Math.ceil(dlWait/1000)+'s:',dlErr);
          await waitUntilOnline(controller.signal);
          await abortableDelay(controller.signal,dlWait);
          continue;
        }
        var raw=data.features;
        if(!raw.length)break;
        var pageKey=featureIdOf(raw[0],downloadItem.oidField);
        if(seenPages.has(pageKey)){
          dlRepeatRecoveries++;dlFailures++;
          if(dlRepeatRecoveries<=MAX_REPEAT_RECOVERY&&dlFailures<=MAX_AUTO_RETRY_ROUNDS){
            dlPageSize=reduceRetryPageSize(dlPageSize);
            var repeatedWait=Math.min(60000,5000*Math.pow(2,Math.min(dlRepeatRecoveries-1,4)))+Math.floor(Math.random()*1200);
            button.title=t('status-retrying',{seconds:Math.ceil(repeatedWait/1000),attempt:dlFailures,count:featureCount.toLocaleString(),note:''});button.setAttribute('aria-label',button.title);
            await waitUntilOnline(controller.signal);
            await abortableDelay(controller.signal,repeatedWait);
            continue;
          }
          throw new Error('Repeated WFS page at offset '+startIndex);
        }
        dlRepeatRecoveries=0;
        seenPages.add(pageKey);
        var encoded=[];for(var fi=0;fi<raw.length;fi++)encoded.push((first?'':',')+JSON.stringify(raw[fi])),first=false;
        await writePart(encoded.join(''));featureCount+=raw.length;startIndex+=raw.length;
        button.title=t('status-loading',{loaded:featureCount.toLocaleString(),total:Number.isInteger(expectedTotal)?expectedTotal.toLocaleString():featureCount.toLocaleString(),note:''});button.setAttribute('aria-label',button.title);
        if(raw.length<requestedDownloadPageSize)break;
        if(expectedTotal!==null&&featureCount>expectedTotal)throw new Error('Feature count exceeded reported total');
        await abortableDelay(controller.signal,(isCsdiWfsUrl(url)&&((expectedTotal!==null&&expectedTotal>LARGE_WFS_THRESHOLD)||featureCount>=WFS_PAGE_SIZE*5))?dlDelay:0);
      }
    }
    if(!featureCount)throw new Error('No features found');
    if(expectedTotal!==null&&featureCount!==expectedTotal)throw new Error('Incomplete download: '+featureCount+' of '+expectedTotal+' features');
    await writePart(']}');
    if(writable){await writable.close();writable=null;}
    if(opfsRoot&&opfsName){var stored=await (await opfsRoot.getFileHandle(opfsName)).getFile();saveDownloadedFile(stored,filename);var cleanupRoot=opfsRoot,cleanupName=opfsName;setTimeout(function(){cleanupRoot.removeEntry(cleanupName).catch(function(){});},60000);opfsName='';}
    else if(!pickerUsed)saveDownloadedFile(new Blob(parts,{type:'application/geo+json'}),filename);
    button.textContent='✓';button.title=t('downloaded-geojson',{n:featureCount});button.setAttribute('aria-label',button.title);
  }catch(err){
    if(writable){try{await writable.abort();}catch(abortErr){}}
    if(opfsRoot&&opfsName){try{await opfsRoot.removeEntry(opfsName);}catch(removeErr){}}
    button.textContent='!';button.title=t('download-geojson-failed');button.setAttribute('aria-label',button.title);console.warn('WFS GeoJSON download:',err);
  }finally{button.disabled=false;if(cancelled){button.textContent='↓';button.title=t('download-geojson',{title:title||name});button.setAttribute('aria-label',button.title);}else setTimeout(function(){button.textContent='↓';button.title=t('download-geojson',{title:title||name});button.setAttribute('aria-label',button.title);},1800);}
}
function createWfsLayerRow(url,name,title,dataset,department){
  var key=url+'|'+name,row=document.createElement('div');row.className='wfs-layer-row';row.dataset.key=key;
  var label=document.createElement('label'),cb=document.createElement('input');label.className='row';cb.type='checkbox';cb.dataset.key=key;cb.checked=csdiState.selected.has(key);
  cb.addEventListener('change',function(){if(cb.checked)addCsdi(url,name,title,dataset,department);else removeCsdi(key);});
  var text=document.createElement('span');text.textContent=title;label.append(cb,text);
  var download=document.createElement('button');download.type='button';download.className='wfs-download';download.textContent='↓';
  download.title=t('download-geojson',{title:title||name});download.setAttribute('aria-label',download.title);
  download.addEventListener('click',function(){downloadWfsGeoJson(url,name,title,download);});
  var status=document.createElement('div');status.className='wfs-inline-status';status.hidden=true;status.setAttribute('role','status');
  row.append(label,download,status);
  var selected=csdiState.selected.get(key);if(selected){status.hidden=false;status.textContent=formatItemStatus(selected);}
  return row;
}
function renderHkGeoTilesWfsCatalog(){
  var list=document.getElementById('hkgeotiles-wfs-list'),status=document.getElementById('hkgeotiles-wfs-status');
  status.textContent=t(hkGeoTilesWfsSummary.key,hkGeoTilesWfsSummary);list.textContent='';
  hkGeoTilesWfsCatalog.forEach(function(entry){list.append(createWfsLayerRow(HKGEOTILES_WFS_URL,entry.name,entry.title,'HKGeoTiles.app','HKGeoTiles.app'));});
}
async function refreshHkGeoTilesWfsCatalog(){
  var button=document.getElementById('refresh-hkgeotiles-wfs');button.disabled=true;hkGeoTilesWfsSummary={key:'checking-wfs'};renderHkGeoTilesWfsCatalog();
  try{
    var u=new URL(HKGEOTILES_WFS_URL);u.searchParams.set('service','WFS');u.searchParams.set('version','2.0.0');u.searchParams.set('request','GetCapabilities');
    var res=await fetchWithTimeout(u.toString(),{cache:'no-store'},30000);if(!res.ok)throw new Error('HTTP '+res.status);
    var xml=new DOMParser().parseFromString(await res.text(),'application/xml');if(xml.querySelector('parsererror'))throw new Error('Invalid XML');
    var featureList=Array.from(xml.getElementsByTagNameNS('*','FeatureTypeList'))[0],types=featureList?direct(featureList,'FeatureType'):[];
    var seen=new Set();hkGeoTilesWfsCatalog=types.map(function(node){return {name:localText(node,'Name'),title:localText(node,'Title')||localText(node,'Name')};}).filter(function(entry){if(!entry.name||seen.has(entry.name))return false;seen.add(entry.name);return true;}).sort(function(a,b){return a.title.localeCompare(b.title);});
    if(!hkGeoTilesWfsCatalog.length)throw new Error('No feature types found');
    hkGeoTilesWfsSummary={key:'synced-wfs',n:hkGeoTilesWfsCatalog.length};
  }catch(err){hkGeoTilesWfsSummary={key:'wfs-catalogue-failed'};console.warn('HKGeoTiles WFS catalogue:',err);}
  finally{button.disabled=false;renderHkGeoTilesWfsCatalog();}
}
document.getElementById('refresh-hkgeotiles-wfs').addEventListener('click',refreshHkGeoTilesWfsCatalog);
refreshHkGeoTilesWfsCatalog();
if(navigator.storage&&navigator.storage.getDirectory){
  navigator.storage.getDirectory().then(async function(root){
    if(!root||!root.entries)return;
    for await(var entry of root.entries()){
      if(entry[0].indexOf('csdi-download-')===0)root.removeEntry(entry[0]).catch(function(){});
    }
  }).catch(function(){});
}
async function expandDataset(url,dataset,department,container,button){
  button.disabled=true;button.textContent=t('loading-layers');
  try{
    var u=new URL(url);u.searchParams.set('service','WFS');u.searchParams.set('version','2.0.0');u.searchParams.set('request','GetCapabilities');
    var res=await fetchWithTimeout(u.toString(),{},30000);if(!res.ok)throw new Error('HTTP '+res.status);
    var xml=new DOMParser().parseFromString(await res.text(),'application/xml');if(xml.querySelector('parsererror'))throw new Error('Invalid XML');
    var list=Array.from(xml.getElementsByTagNameNS('*','FeatureTypeList'))[0];
    var types=list?direct(list,'FeatureType'):[];container.textContent='';
    if(!types.length){container.textContent=t('no-wfs-layers');container.className='csdi-note';}
    types.forEach(function(t){var name=localText(t,'Name'),title=localText(t,'Title')||name;if(name)container.append(createWfsLayerRow(url,name,title,dataset,department));});
    button.textContent=t('hide-layers');button.disabled=false;
    button.onclick=function(){container.hidden=!container.hidden;button.textContent=container.hidden?t('show-layers'):t('hide-layers');};
  }catch(err){container.textContent=t('wfs-layers-failed');container.className='csdi-note';button.textContent=t('retry');button.disabled=false;console.warn('CSDI capabilities:',err);}
}
function localTexts(node,name){return direct(node,name).map(function(child){return child.textContent.trim();}).filter(Boolean);}
function readCsdiRecord(rec){
  var link=direct(rec,'references').find(function(r){return (r.getAttribute('scheme')||'').toLowerCase()==='wfs';});
  var url=link&&safeWfs(link.textContent.trim());if(!url)return null;
  return {name:localText(rec,'title')||t('untitled'),nameTc:localText(rec,'title_tc'),nameSc:localText(rec,'title_sc'),url:url,creator:localText(rec,'creator')||t('other-providers'),subjects:localTexts(rec,'subject'),abstract:localText(rec,'abstract'),abstractTc:localText(rec,'abstract_tc'),abstractSc:localText(rec,'abstract_sc')};
}
function appendDataset(target,record,options){
  options=options||{};
  var row=document.createElement('div');row.className='csdi-result';
  var cjk=uiLang==='zh'||(options.query&&/[\u3400-\u9fff]/.test(options.query));
  var primary=cjk&&(record.nameTc||record.nameSc)?(record.nameTc||record.nameSc):record.name;
  var title=document.createElement('strong');title.textContent=primary;
  var button=document.createElement('button');button.type='button';button.className='csdi-btn';button.textContent=t('show-layers');
  var types=document.createElement('div');types.className='csdi-types';button.onclick=function(){expandDataset(record.url,record.name,record.creator,types,button);};
  row.append(title);
  if(options.showMeta){
    var alt=primary===record.name?(record.nameTc||''):record.name,parts=[record.creator];
    if(alt&&alt!==primary)parts.push(alt);if(options.hint)parts.push(options.hint);
    var meta=document.createElement('div');meta.className='csdi-meta';meta.textContent=parts.join(' · ');row.append(meta);
  }
  row.append(button,types);target.append(row);
}
var departmentIndex=null, departmentLoading=false, departmentLoadPromise=null;
function switchCsdiTab(which,moveFocus){
  ['search','departments'].forEach(function(name){var active=name===which,tab=document.getElementById('csdi-tab-'+name);tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;document.getElementById('csdi-'+name+'-panel').hidden=!active;if(active&&moveFocus)tab.focus();});
  if(which==='departments'&&!departmentIndex&&!departmentLoading)loadDepartments();
}
function loadDepartments(){
  if(catalogueRecords)return Promise.resolve(catalogueRecords);
  if(departmentLoadPromise)return departmentLoadPromise;
  departmentLoading=true;var status=document.getElementById('csdi-dept-status'),select=document.getElementById('csdi-dept-select');
  departmentSummary={key:'loading-dept'};renderDepartmentStatus();select.disabled=true;
  departmentLoadPromise=(async function(){
    var all=[],seen=new Set(),pageSize=2000,done=0;
    async function fetchDepartmentPage(start){
      var u=new URL('https://portal.csdi.gov.hk/geoportal/csw');
      var params={service:'CSW',version:'2.0.2',request:'GetRecords',typeNames:'csw:Record',outputSchema:'http://www.opengis.net/cat/csw/2.0.2',resultType:'results',startPosition:String(start),maxRecords:String(pageSize),elementSetName:'full',sortBy:'dc:identifier:A'};
      Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});
      var response=await fetchWithTimeout(u.toString(),{},45000);if(!response.ok)throw new Error('HTTP '+response.status);
      var xml=new DOMParser().parseFromString(await response.text(),'application/xml');if(xml.querySelector('parsererror'))throw new Error('Invalid catalogue XML');
      var results=Array.from(xml.getElementsByTagNameNS('*','SearchResults'))[0];if(!results)throw new Error('Missing catalogue results');
      var records=direct(results,'Record');
      records.forEach(function(rec){var row=readCsdiRecord(rec);if(row&&!seen.has(row.url)){seen.add(row.url);all.push(row);}});
      done+=records.length;var total=Number(results.getAttribute('numberOfRecordsMatched'))||0;
      departmentSummary={key:'scanning',done:Math.min(done,total).toLocaleString(),total:total.toLocaleString()};renderDepartmentStatus();
      return {total:total,next:Number(results.getAttribute('nextRecord'))||0};
    }
    var first=await fetchDepartmentPage(1),starts=[];
    for(var start=first.next;start>0 && start<=first.total;start+=pageSize)starts.push(start);
    async function worker(){while(starts.length)await fetchDepartmentPage(starts.shift());}
    await Promise.all(Array.from({length:Math.min(3,starts.length)},worker));
    departmentIndex=new Map();all.forEach(function(r){if(!departmentIndex.has(r.creator))departmentIndex.set(r.creator,[]);departmentIndex.get(r.creator).push(r);});
    catalogueRecords=all;
    fillDepartmentSelect(select,'choose-department');
    fillDepartmentSelect(document.getElementById('csdi-search-dept'),'all-departments');
    departmentSummary={key:'wfs-ready',datasets:all.length.toLocaleString(),departments:departmentIndex.size.toLocaleString()};renderDepartmentStatus();
    return all;
  })();
  departmentLoadPromise.then(function(){departmentLoading=false;},function(err){departmentLoading=false;departmentLoadPromise=null;departmentSummary={key:'dept-failed'};renderDepartmentStatus();console.warn('CSDI departments:',err);});
  return departmentLoadPromise;
}
document.getElementById('csdi-tab-search').addEventListener('click',function(){switchCsdiTab('search');});
document.getElementById('csdi-tab-departments').addEventListener('click',function(){switchCsdiTab('departments');});
document.querySelector('.csdi-tabs').addEventListener('keydown',function(e){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  var tabs=Array.from(e.currentTarget.querySelectorAll('[role="tab"]'));
  var index=tabs.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  switchCsdiTab(tabs[next].id==='csdi-tab-search'?'search':'departments',true);
});
function renderDepartmentStatus(){var el=document.getElementById('csdi-dept-status');if(el&&departmentSummary)el.textContent=t(departmentSummary.key,departmentSummary);}
function fillDepartmentSelect(select,placeholderKey){
  var current=select.value;select.textContent='';
  var placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=t(placeholderKey);select.append(placeholder);
  Array.from(departmentIndex.keys()).sort(function(a,b){return a.localeCompare(b);}).forEach(function(name){var option=document.createElement('option');option.value=name;option.textContent=name+' ('+departmentIndex.get(name).length+')';select.append(option);});
  if(current&&departmentIndex.has(current))select.value=current;select.disabled=false;
}
document.getElementById('csdi-dept-select').addEventListener('change',function(e){
  var target=document.getElementById('csdi-dept-results');target.textContent='';
  if(!departmentIndex||!departmentIndex.has(e.target.value))return;
  departmentIndex.get(e.target.value).sort(function(a,b){return a.name.localeCompare(b.name);}).forEach(function(row){appendDataset(target,row);});
});
function searchTokens(query){
  return query.toLowerCase().split(/[\s,;/+]+/).filter(function(token){return token.length>1||/[\u3400-\u9fff]/.test(token);});
}
function scoreCsdiRecord(record,query,tokens){
  var titles=[record.name,record.nameTc,record.nameSc].filter(Boolean).join('\n').toLowerCase();
  var subjects=(record.subjects||[]).join('\n').toLowerCase(),creator=(record.creator||'').toLowerCase();
  var abstracts=[record.abstract,record.abstractTc,record.abstractSc].filter(Boolean).join('\n').toLowerCase(),phrase=query.toLowerCase(),score=0;
  if(titles.split('\n').indexOf(phrase)>=0)score+=120;else if(titles.indexOf(phrase)>=0)score+=50;
  for(var i=0;i<tokens.length;i++){
    var token=tokens[i],hit=false;
    if(titles.indexOf(token)>=0){score+=24;hit=true;}
    if(creator.indexOf(token)>=0){score+=12;hit=true;}
    if(subjects.indexOf(token)>=0){score+=8;hit=true;}
    if(abstracts.indexOf(token)>=0){score+=3;hit=true;}
    if(!hit)return 0;
  }
  return score|| (phrase?0:1);
}
function matchHint(record,tokens){
  var titles=[record.name,record.nameTc,record.nameSc].join(' ').toLowerCase();
  var subject=(record.subjects||[]).find(function(item){var text=item.toLowerCase();return tokens.some(function(token){return text.indexOf(token)>=0&&titles.indexOf(token)<0;});});
  return subject?t('keyword-prefix')+subject:'';
}
function renderSearchPage(){
  var total=csdiState.matches.length,start=csdiState.page*csdiState.pageSize,page=csdiState.matches.slice(start,start+csdiState.pageSize);
  csdiResults.textContent='';
  page.forEach(function(item){appendDataset(csdiResults,item.record,{showMeta:true,query:csdiState.query,hint:item.hint});});
  var pager=document.getElementById('csdi-pager'),from=total?start+1:0,to=Math.min(total,start+csdiState.pageSize);
  pager.hidden=total<=csdiState.pageSize;document.getElementById('csdi-page').textContent=t('page-range',{from:from,to:to,total:total});
  document.getElementById('csdi-prev').disabled=start<=0;document.getElementById('csdi-next').disabled=to>=total;
}
async function searchCsdi(page){
  var query=csdiState.query,department=csdiState.department,seq=++csdiState.searchSeq;
  csdiStatus.textContent=departmentIndex?t('searching'):t('preparing');csdiResults.textContent='';document.getElementById('csdi-pager').hidden=true;
  try{
    await loadDepartments();if(seq!==csdiState.searchSeq)return;
    var tokens=query?searchTokens(query):[];
    if(query&&!tokens.length){csdiStatus.textContent=t('need-keyword');return;}
    var matches=[];
    (catalogueRecords||[]).forEach(function(record){
      if(department&&record.creator!==department)return;
      var score=query?scoreCsdiRecord(record,query,tokens):1;if(!score)return;
      matches.push({record:record,score:score,hint:query?matchHint(record,tokens):''});
    });
    matches.sort(function(a,b){return b.score-a.score||a.record.name.localeCompare(b.record.name);});
    csdiState.matches=matches;csdiState.page=Math.max(0,Math.min(page||0,Math.ceil(matches.length/csdiState.pageSize)-1));
    var scope=department?t('in-dept',{name:department}):'',label=query?t('match-query',{query:query})+scope:scope;
    csdiStatus.textContent=matches.length?t('search-count',{n:matches.length,s:matches.length===1?'':'s',label:label}):t('search-none',{query:query?t('match-query',{query:query}):'',scope:scope});
    renderSearchPage();
  }catch(err){if(seq!==csdiState.searchSeq)return;csdiStatus.textContent=t('search-failed');console.warn('CSDI catalogue:',err);}
}
var csdiSearchTimer=null,catalogueRecords=null;
function queueCsdiSearch(){clearTimeout(csdiSearchTimer);csdiSearchTimer=setTimeout(function(){var q=document.getElementById('csdi-query').value.trim(),department=document.getElementById('csdi-search-dept').value;if(q&&!searchTokens(q).length&&!department)return;csdiState.query=q;csdiState.department=department;if(!q&&!department){csdiResults.textContent='';csdiStatus.textContent='';document.getElementById('csdi-pager').hidden=true;return;}searchCsdi(0);},250);}
document.getElementById('csdi-search-form').addEventListener('submit',function(e){e.preventDefault();clearTimeout(csdiSearchTimer);var q=document.getElementById('csdi-query').value.trim(),department=document.getElementById('csdi-search-dept').value;csdiState.query=q;csdiState.department=department;if(!q&&!department)return;searchCsdi(0);});
document.getElementById('csdi-query').addEventListener('input',queueCsdiSearch);
document.getElementById('csdi-search-dept').addEventListener('change',function(){csdiState.department=this.value;if(csdiState.query||this.value)searchCsdi(0);else{csdiResults.textContent='';csdiStatus.textContent='';document.getElementById('csdi-pager').hidden=true;}});
document.getElementById('csdi-prev').addEventListener('click',function(){if(csdiState.page>0){csdiState.page--;renderSearchPage();}});
document.getElementById('csdi-next').addEventListener('click',function(){if((csdiState.page+1)*csdiState.pageSize<csdiState.matches.length){csdiState.page++;renderSearchPage();}});

onLanguageChange(function(){
  showSelected();renderHkGeoTilesWfsCatalog();
  if(departmentIndex){
    fillDepartmentSelect(document.getElementById('csdi-dept-select'),'choose-department');
    fillDepartmentSelect(document.getElementById('csdi-search-dept'),'all-departments');
    var dept=document.getElementById('csdi-dept-select').value,target=document.getElementById('csdi-dept-results');
    if(dept&&departmentIndex.has(dept)){target.textContent='';departmentIndex.get(dept).slice().sort(function(a,b){return a.name.localeCompare(b.name);}).forEach(function(row){appendDataset(target,row);});}
  }
  if((csdiState.query||csdiState.department)&&catalogueRecords)searchCsdi(csdiState.page);
});
