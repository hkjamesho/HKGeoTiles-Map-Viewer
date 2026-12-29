import { t, uiLang, onLanguageChange } from './i18n.js';
import { direct, fetchWithTimeout, map } from './map.js';

var departmentSummary=null;

// ---------- CSDI catalogue and WFS vector overlays ----------
// Only explicitly supported catalogue endpoints may provide WFS layers.
var csdiState = { query:'', department:'', page:0, pageSize:8, matches:[], selected:new Map(), searchSeq:0 };
var HKGEOTILES_WFS_URL='https://hkgeotiles.app/wfs';
var hkGeoTilesWfsCatalog=[],hkGeoTilesWfsSummary={key:'checking-wfs',n:0};
var HK_WFS_BBOX = '22.1,113.75,22.6,114.55'; // WFS 2.0 EPSG:4326: latitude, longitude
// Large layers load viewport tiles instead of the whole Hong Kong bbox.
var HK_LAT0=22.1,HK_LON0=113.75,HK_LAT1=22.6,HK_LON1=114.55,TILE_DEG=0.05;
var HK_TILE_ROWS=Math.ceil((HK_LAT1-HK_LAT0)/TILE_DEG),HK_TILE_COLS=Math.ceil((HK_LON1-HK_LON0)/TILE_DEG),HK_TILE_COUNT=HK_TILE_ROWS*HK_TILE_COLS;
var LARGE_WFS_THRESHOLD=20000,WFS_PAGE_SIZE=1000;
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
  try{
    var u=new URL(url);
    if(u.hostname==='hkgeotiles.app'&&u.pathname==='/wfs')return 'application/json';
  }catch(e){}
  return 'application/json';
}
function wfsRequestUrl(url){
  try{
    var u=new URL(url),useProxy=location.protocol==='https:'||location.hostname.endsWith('.railway.app');
    if(!useProxy)return url;
    if(u.hostname==='hkgeotiles.app'&&u.pathname==='/wfs'){
      var proxy=new URL('/proxy/hkgeotiles-wfs',location.origin);proxy.search=u.search;return proxy.toString();
    }
    if(u.hostname==='portal.csdi.gov.hk'&&u.pathname.startsWith('/server/rest/')){
      var csdiProxy=new URL('/proxy/csdi-wfs'+u.pathname,location.origin);csdiProxy.search=u.search;return csdiProxy.toString();
    }
    if(isCsdiWfsUrl(url)){
      var csdiWfsProxy=new URL('/proxy/csdi-wfs'+u.pathname,location.origin);csdiWfsProxy.search=u.search;return csdiWfsProxy.toString();
    }
  }catch(e){}
  return url;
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
      var response=await fetch(wfsRequestUrl(service.toString()),{signal:signal});if(!response.ok)throw new Error('ArcGIS metadata HTTP '+response.status);
      var metadata=await response.json(),layers=Array.isArray(metadata.layers)?metadata.layers:[];
      var layer=layers.find(function(entry){return String(entry.name||'').toLowerCase()===layerName;});
      if(!layer||!Number.isInteger(layer.id))return null;
      service.search='';service.pathname+='/'+layer.id+'/query';return service.toString();
    }catch(err){if(err.name==='AbortError')throw err;console.warn('CSDI ArcGIS query unavailable; using WFS fallback:',err);return null;}
  })();
  csdiArcGisQueryCache.set(key,pending);
  return pending;
}
function arcGisPageUrl(queryUrl,startIndex,count){
  var url=new URL(queryUrl);
  url.searchParams.set('where','1=1');url.searchParams.set('outFields','*');url.searchParams.set('f','geojson');
  url.searchParams.set('outSR','4326');url.searchParams.set('resultOffset',String(startIndex));url.searchParams.set('resultRecordCount',String(count));
  return url.toString();
}
function wfsPageUrl(item,startIndex,count){
  var u=new URL(item.url),params={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,outputFormat:wfsOutputFormat(item.url),srsName:'EPSG:4326',bbox:HK_WFS_BBOX,count:String(count),resultType:'results',startIndex:String(startIndex)};
  Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});return u.toString();
}
async function fetchDataPage(item,startIndex,count,signal){
  if(item.arcgisQueryUrl){
    try{return await fetchWfsPage(wfsRequestUrl(arcGisPageUrl(item.arcgisQueryUrl,startIndex,count)),signal);}
    catch(err){if(err.name==='AbortError')throw err;console.warn('CSDI ArcGIS page unavailable; using WFS fallback:',err);item.arcgisQueryUrl=null;}
  }
  return fetchWfsPage(wfsRequestUrl(wfsPageUrl(item,startIndex,count)),signal);
}
// Cache each WFS batch and its checkpoint together in IndexedDB.
// A cache expires 7 days after its first download, not after each access.
var WFS_CACHE_TTL=7*24*60*60*1000,cacheDbPromise=null;
function openWfsCache(){
  if(cacheDbPromise)return cacheDbPromise;
  cacheDbPromise=new Promise(function(resolve,reject){
    if(!window.indexedDB){reject(new Error('IndexedDB unavailable'));return;}
    var request=indexedDB.open('hkgeotiles-csdi-wfs-v1',1);
    request.onupgradeneeded=function(){var db=request.result;db.createObjectStore('layers',{keyPath:'key'});var chunks=db.createObjectStore('chunks',{keyPath:['key','start']});chunks.createIndex('layerKey','key',{unique:false});};
    request.onsuccess=function(){var db=request.result;db.onversionchange=function(){db.close();cacheDbPromise=null;};resolve(db);};
    request.onerror=function(){reject(request.error||new Error('IndexedDB unavailable'));};
    request.onblocked=function(){reject(new Error('IndexedDB upgrade blocked'));};
  });return cacheDbPromise;
}
function cacheRequest(store,key){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){var tx=db.transaction(store,'readonly'),req=tx.objectStore(store).get(key);req.onsuccess=function(){resolve(req.result||null);};req.onerror=function(){reject(req.error);};});});}
function cacheDelete(key){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction(['layers','chunks'],'readwrite'),chunks=tx.objectStore('chunks'),index=chunks.index('layerKey');tx.objectStore('layers').delete(key);
  var cur=index.openKeyCursor(IDBKeyRange.only(key));cur.onsuccess=function(){var c=cur.result;if(c){chunks.delete(c.primaryKey);c.continue();}};
  tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache delete failed'));};
});});}
function cacheSave(item,chunk){return openWfsCache().then(function(db){return new Promise(function(resolve,reject){
  var tx=db.transaction(['layers','chunks'],'readwrite');
  if(chunk)tx.objectStore('chunks').put({key:item.cacheKey,start:chunk.start,features:chunk.features,nextIndex:chunk.nextIndex});
  tx.objectStore('layers').put({key:item.cacheKey,createdAt:item.cacheCreated,expiresAt:item.cacheCreated+WFS_CACHE_TTL,mode:item.mode||'full',nextIndex:item.nextIndex,loaded:item.loaded,total:item.total,countChecked:item.countChecked,complete:item.complete,seenPages:Array.from(item.seenPages),tiles:item.tiles?Array.from(item.tiles):[],tileBatches:item.tileBatches?Array.from(item.tileBatches):[]});
  tx.oncomplete=function(){resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Cache write failed'));};
});});}
async function cleanupExpiredWfsCaches(){
  // Re-read each record inside one readwrite transaction so a cache that was
  // refreshed after the scan is never deleted by stale metadata.
  try{var db=await openWfsCache();await new Promise(function(resolve,reject){
    var tx=db.transaction(['layers','chunks'],'readwrite'),layers=tx.objectStore('layers'),chunks=tx.objectStore('chunks'),index=chunks.index('layerKey'),now=Date.now();
    layers.openCursor().onsuccess=function(ev){
      var c=ev.target.result;if(!c)return;
      var m=c.value;
      if(!m||!Number.isFinite(m.expiresAt)||m.expiresAt<=now){
        layers.delete(m.key);
        var cur=index.openKeyCursor(IDBKeyRange.only(m.key));
        cur.onsuccess=function(e2){var cc=e2.target.result;if(cc){chunks.delete(cc.primaryKey);cc.continue();}};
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
  var vars={count:progressCount(item),loaded:item.loaded.toLocaleString(),total:Number.isInteger(item.total)?item.total.toLocaleString():'',note:flags.note?cacheNote(item):'',unknown:item.total===null?t('total-unavailable'):'',saved:item.cacheProblem?t('cache-not-saved'):t('saved-7-days')};
  return t(statusKey,vars);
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
      var countUrl=new URL(item.arcgisQueryUrl);countUrl.searchParams.set('where','1=1');countUrl.searchParams.set('f','json');countUrl.searchParams.set('returnCountOnly','true');countUrl.searchParams.set('outSR','4326');
      var arcgisCount=await fetch(wfsRequestUrl(countUrl.toString()),{signal:controller.signal});if(!arcgisCount.ok)throw new Error('ArcGIS count HTTP '+arcgisCount.status);
      var arcgisTotal=readTotal(await arcgisCount.text());if(arcgisTotal!==null)return arcgisTotal;
    }
    var u=new URL(item.url),params={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,srsName:'EPSG:4326',bbox:HK_WFS_BBOX,resultType:'hits'};
    Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});var res=await fetch(wfsRequestUrl(u.toString()),{signal:controller.signal});if(!res.ok)throw new Error('Count HTTP '+res.status);
    var total=readTotal(await res.text());if(total!==null)return total;
    throw new Error('WFS hit count missing');
  }catch(firstError){
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    try{
      var sampleUrl=new URL(item.url),sampleParams={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,srsName:'EPSG:4326',bbox:HK_WFS_BBOX,count:'1',resultType:'results',startIndex:'0'};
      Object.keys(sampleParams).forEach(function(k){sampleUrl.searchParams.set(k,sampleParams[k]);});
      var sampleResponse=await fetch(wfsRequestUrl(sampleUrl.toString()),{signal:controller.signal});if(!sampleResponse.ok)throw new Error('Count fallback HTTP '+sampleResponse.status);
      var sampleTotal=readTotal(await sampleResponse.text());if(sampleTotal!==null)return sampleTotal;
    }catch(fallbackError){console.warn('WFS count unavailable:',fallbackError);}
    console.warn('WFS hit count unavailable, continuing by pages:',firstError);return null;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
async function writeCache(item,chunk){if(item.cacheProblem)return;try{await cacheSave(item,chunk);}catch(e){item.cacheProblem=true;console.warn('Could not save WFS cache:',e);}}
function abortableDelay(signal,ms){return new Promise(function(resolve,reject){var t=setTimeout(function(){signal.removeEventListener('abort',onAbort);resolve();},ms);function onAbort(){clearTimeout(t);reject(new DOMException('Aborted','AbortError'));}signal.addEventListener('abort',onAbort,{once:true});});}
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
function parseWfsPage(text){
  var trimmed=text.trim(),data;
  if(trimmed.charAt(0)==='{')data=JSON.parse(text);
  else if(trimmed.charAt(0)==='<')data=parseWfsGml(text);
  else throw new Error('Unsupported WFS response');
  if(data.type!=='FeatureCollection'||!Array.isArray(data.features))throw new Error('Not a GeoJSON feature collection');
  return data;
}
// Retry transient WFS failures and fall back to each provider's default format
// when it explicitly rejects the requested GeoJSON output format.
async function fetchWfsPage(url,signal){
  var lastErr,requestUrl=url;
  for(var attempt=0;attempt<5;attempt++){
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    try{
      var response=await fetchWithTimeout(requestUrl,{signal:signal},45000);if(!response.ok)throw new Error('HTTP '+response.status);
      return parseWfsPage(await response.text());
    }catch(e){
      if(e.name==='AbortError')throw e;
      if(e.unsupportedOutputFormat){
        var fallback=new URL(requestUrl);
        if(fallback.searchParams.has('outputFormat')){fallback.searchParams.delete('outputFormat');requestUrl=fallback.toString();continue;}
      }
      lastErr=e;if(attempt<4)await abortableDelay(signal,Math.min(16000,1000*Math.pow(2,attempt)));
    }
  }
  throw lastErr;
}
async function refreshWfs(item,key){
  if(item.refreshing)return;
  item.refreshing=true;item.generation=(item.generation||0)+1;
  if(item.controller){var old=item.controller;item.controller=null;item.pauseRequested=false;old.abort();}
  item.blocked=true;setItemStatus(item,'status-clearing');showSelected();
  try{
    try{await cacheDelete(item.cacheKey);}catch(e){item.cacheProblem=true;}
    if(csdiState.selected.get(key)!==item)return;
    item.source.clear();item.loaded=0;item.nextIndex=0;item.total=null;item.countChecked=false;item.complete=false;item.blocked=false;item.cacheChecked=true;item.cacheCreated=Date.now();item.seenPages=new Set();item.mode=null;item.tiles=new Set();item.tileBatches=new Set();item.tileProgress=new Map();item.seenFeatures=new Set();item.pendingFeatures=[];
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
    if(!item.complete && !item.blocked){
      var action=document.createElement('button');action.type='button';action.className='csdi-btn';
      action.textContent=item.controller?t('pause-loading'):t('resume-loading');
      action.addEventListener('click',function(){if(item.controller){item.pauseRequested=true;item.controller.abort();}else loadWfs(item,key);});
      selectedList.append(action);
    }
    if((item.complete||item.blocked)&&!item.refreshing){var refreshButton=document.createElement('button');refreshButton.type='button';refreshButton.className='csdi-btn';refreshButton.textContent=t('refresh-data');refreshButton.addEventListener('click',function(){refreshWfs(item,key);});selectedList.append(refreshButton);}
  });
  updateWfsRowStatuses();
}
function removeCsdi(key){
  var item=csdiState.selected.get(key); if(!item) return;
  if(item.controller)item.controller.abort();map.removeLayer(item.layer);if(item.areaLayer)map.removeLayer(item.areaLayer);csdiState.selected.delete(key);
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
  layer.set('csdiWfsLabel',department+' — '+dataset+' — '+title);areaLayer.set('csdiWfsLabel',department+' — '+dataset+' — '+title);
  map.addLayer(areaLayer);
  map.addLayer(layer);var item={url:url,name:name,label:dataset+' — '+title,department:department,legendLabel:legendLabel,departmentStyle:departmentStyle,layer:layer,areaLayer:areaLayer,source:src,status:t('status-loading-hk'),statusKey:'status-loading-hk',controller:null,loaded:0,nextIndex:0,total:null,countChecked:false,complete:false,blocked:false,seenPages:new Set(),cacheKey:key+'|EPSG:4326|'+HK_WFS_BBOX,cacheCreated:Date.now(),cacheChecked:false,cacheProblem:false,refreshing:false,restoring:false,generation:0,mode:null,tiles:new Set(),tileBatches:new Set(),tileProgress:new Map(),seenFeatures:new Set(),pendingFeatures:[]};csdiState.selected.set(key,item);
  document.querySelectorAll('.csdi-types input[type=checkbox]').forEach(function(box){if(box.dataset.key===key)box.checked=true;});
  showSelected();updateMapLegend();loadWfs(item,key);
}
async function loadWfs(item,key){
  if(item.controller||item.complete||item.blocked)return;
  var pageSize=WFS_PAGE_SIZE,controller=new AbortController(),gen=item.generation||0;item.controller=controller;item.pauseRequested=false;
  setItemStatus(item,'status-checking-saved');showSelected();
  try{
    if(!item.cacheChecked){
      item.restoring=true;
      try{
        var meta=await cacheRequest('layers',item.cacheKey);
        if(meta&&(!Number.isFinite(meta.expiresAt)||!Number.isFinite(meta.createdAt)||meta.expiresAt<=Date.now())){await cacheDelete(item.cacheKey);meta=null;}
        if(meta&&meta.mode==='tiles'&&isCsdiWfsUrl(item.url)){await cacheDelete(item.cacheKey);meta=null;}
        if(meta){
          var metaNext=Number.isSafeInteger(meta.nextIndex)&&meta.nextIndex>=0?meta.nextIndex:-1;
          if(metaNext<0)throw new Error('Saved WFS metadata invalid');
          item.cacheCreated=meta.createdAt;item.total=Number.isSafeInteger(meta.total)&&meta.total>=0?meta.total:null;item.countChecked=!!meta.countChecked;
          item.mode=meta.mode==='tiles'?'tiles':'full';
          item.seenPages=new Set(Array.isArray(meta.seenPages)?meta.seenPages:[]);
          if(item.mode==='tiles'){
            var tileList=Array.isArray(meta.tiles)?meta.tiles:[],batchList=Array.isArray(meta.tileBatches)?meta.tileBatches:[];
            var restoreTileBatch=async function(batchKey){
              if(controller.signal.aborted){var abortBatch=new DOMException('Aborted','AbortError');abortBatch.duringRestore=true;throw abortBatch;}
              var separator=batchKey.lastIndexOf('@'),tileKey=batchKey.slice(0,separator),batchStart=Number(batchKey.slice(separator+1));
              if(separator<0||typeof tileKey!=='string'||!Number.isSafeInteger(batchStart)||batchStart<0)throw new Error('Saved WFS metadata invalid');
              var batch=await cacheRequest('chunks',[item.cacheKey,batchKey]);
              if(!batch||batch.start!==batchKey||!Array.isArray(batch.features))throw new Error('Saved WFS batch missing');
              for(var tf=0;tf<batch.features.length;tf++)item.seenFeatures.add(featureIdOf(batch.features[tf]));
              var restoredBatch=new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:batch.features},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
              queueFeatures(item,restoredBatch);item.tileBatches.add(batchKey);item.loaded+=batch.features.length;
              var restoredNext=Number.isSafeInteger(batch.nextIndex)&&batch.nextIndex>=batchStart?batch.nextIndex:batchStart+batch.features.length;
              item.tileProgress.set(tileKey,Math.max(item.tileProgress.get(tileKey)||0,restoredNext));
              setItemStatus(item,'status-restoring',{count:true});showSelected();await new Promise(function(resolve){setTimeout(resolve,0);});
            };
            if(batchList.length){for(var tb=0;tb<batchList.length;tb++)await restoreTileBatch(batchList[tb]);}
            for(var ti=0;ti<tileList.length;ti++){
              if(typeof tileList[ti]!=='string')throw new Error('Saved WFS metadata invalid');
              item.tiles.add(tileList[ti]);
              if(batchList.length)continue;
              var legacyKey=tileList[ti],legacyChunk=await cacheRequest('chunks',[item.cacheKey,legacyKey]);
              if(!legacyChunk||legacyChunk.start!==legacyKey||!Array.isArray(legacyChunk.features))throw new Error('Saved WFS batch missing');
              for(var lf=0;lf<legacyChunk.features.length;lf++)item.seenFeatures.add(featureIdOf(legacyChunk.features[lf]));
              var legacyFeatures=new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:legacyChunk.features},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
              queueFeatures(item,legacyFeatures);item.loaded+=legacyChunk.features.length;
              setItemStatus(item,'status-restoring',{count:true});showSelected();await new Promise(function(resolve){setTimeout(resolve,0);});
            }
          }else{
            var cursor=0;
            while(cursor<metaNext){
              if(controller.signal.aborted){var abortErr=new DOMException('Aborted','AbortError');abortErr.duringRestore=true;throw abortErr;}
              var cached=await cacheRequest('chunks',[item.cacheKey,cursor]);
              if(!cached||cached.start!==cursor||!Array.isArray(cached.features)||!cached.features.length||cursor+cached.features.length>metaNext)throw new Error('Saved WFS batch missing');
              var restored=new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:cached.features},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
              queueFeatures(item,restored);cursor+=cached.features.length;item.loaded=cursor;item.nextIndex=cursor;
              setItemStatus(item,'status-restoring',{count:true});showSelected();await new Promise(function(resolve){setTimeout(resolve,0);});
            }
          }
          if(meta.complete){item.complete=true;item.restoring=false;item.cacheChecked=true;setItemStatus(item,'status-restored',{count:true});return;}
        }
      }catch(e){
        if(e.name==='AbortError'){
          // Pause during restore: keep the saved data and reset the in-memory
          // state so Resume restarts the restore from the first saved batch.
          item.source.clear();item.loaded=0;item.nextIndex=0;item.total=null;item.countChecked=false;item.seenPages=new Set();item.mode=null;item.tiles=new Set();item.tileBatches=new Set();item.tileProgress=new Map();item.seenFeatures=new Set();item.pendingFeatures=[];item.restoring=false;
          throw e;
        }
        console.warn('Cannot restore WFS cache:',e);item.source.clear();item.loaded=0;item.nextIndex=0;item.total=null;item.countChecked=false;item.seenPages=new Set();item.mode=null;item.tiles=new Set();item.tileBatches=new Set();item.tileProgress=new Map();item.seenFeatures=new Set();item.pendingFeatures=[];item.cacheCreated=Date.now();
        try{await cacheDelete(item.cacheKey);}catch(err){item.cacheProblem=true;}
      }
      item.restoring=false;
      item.cacheChecked=true;
    }
    if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
    if(!item.arcgisQueryUrl&&isCsdiWfsUrl(item.url))item.arcgisQueryUrl=await resolveCsdiArcGisQuery(item.url,item.name,controller.signal);
    if(!item.countChecked){
      setItemStatus(item,'status-checking-total',{note:true});showSelected();
      item.total=await fetchWfsTotal(item,controller.signal);item.countChecked=true;
      await writeCache(item,null);
    }
    if(item.mode===null){item.mode=isCsdiWfsUrl(item.url)?'full':item.total===null||item.total>LARGE_WFS_THRESHOLD?'tiles':'full';}
    if(item.mode==='tiles'){await loadWfsTiles(item,key,controller,gen,pageSize);return;}
    while(true){
      if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
      setItemStatus(item,'status-loading',{count:true,note:true});showSelected();
      var data=await fetchDataPage(item,item.nextIndex,pageSize,controller.signal);
      if(item.controller!==controller||csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      var raw=data.features;
      if(!raw.length){
        if(item.total!==null&&item.loaded!==item.total){item.blocked=true;setItemStatus(item,'status-incomplete',{note:true});return;}
        item.complete=true;await writeCache(item,null);break;
      }
      var first=raw[0],props=first.properties||{},firstKey=String(first.id||props.GmlID||props.OBJECTID||JSON.stringify(first));
      if(item.seenPages.has(firstKey)){item.blocked=true;setItemStatus(item,'status-repeated',{count:true,note:true});return;}
      var features=new ol.format.GeoJSON().readFeatures(data,{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'}),start=item.nextIndex;
      item.seenPages.add(firstKey);item.loaded+=raw.length;item.nextIndex+=raw.length;
      await writeCache(item,{start:start,features:raw});
      if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      queueFeatures(item,features);setItemStatus(item,'status-loading',{count:true,note:true});showSelected();
      if(raw.length<pageSize){
        if(item.total!==null&&item.loaded<item.total){item.blocked=true;setItemStatus(item,'status-incomplete',{note:true});return;}
        item.complete=true;await writeCache(item,null);break;
      }
      await new Promise(function(resolve){setTimeout(resolve,0);});
    }
    setItemStatus(item,item.total===null?'status-loaded-unknown':'status-loaded-hk',{count:true});
  }catch(err){
    if((item.generation||0)===gen){
      if(err.name==='AbortError'){if(item.pauseRequested)setItemStatus(item,err.duringRestore?'status-paused-restore':'status-paused',{count:true,note:true});}
      else{setItemStatus(item,'status-interrupted',{count:true,note:true});console.warn('CSDI WFS:',err);}
    }
  }finally{flushFeatures(item,gen);if(item.controller===controller)item.controller=null;if(csdiState.selected.get(key)===item)showSelected();}
}
function featureIdOf(f){var p=f.properties||{};return String(f.id||p.GmlID||p.OBJECTID||JSON.stringify(f));}
function tileBbox(tile){
  var parts=tile.split(':'),lat0=HK_LAT0+Number(parts[0])*TILE_DEG,lon0=HK_LON0+Number(parts[1])*TILE_DEG;
  var round=function(v){return Math.round(v*10000)/10000;};
  return round(lat0)+','+round(lon0)+','+round(Math.min(HK_LAT1,lat0+TILE_DEG))+','+round(Math.min(HK_LON1,lon0+TILE_DEG));
}
function visibleTileKeys(){
  var size=map.getSize();if(!size)return [];
  var extent=ol.proj.transformExtent(map.getView().calculateExtent(size),'EPSG:3857','EPSG:4326');
  var lonMin=Math.max(HK_LON0,extent[0]),latMin=Math.max(HK_LAT0,extent[1]),lonMax=Math.min(HK_LON1,extent[2]),latMax=Math.min(HK_LAT1,extent[3]);
  if(lonMin>=lonMax||latMin>=latMax)return [];
  var j0=Math.max(0,Math.floor((lonMin-HK_LON0)/TILE_DEG)),j1=Math.min(HK_TILE_COLS-1,Math.floor((lonMax-HK_LON0)/TILE_DEG-1e-9));
  var i0=Math.max(0,Math.floor((latMin-HK_LAT0)/TILE_DEG)),i1=Math.min(HK_TILE_ROWS-1,Math.floor((latMax-HK_LAT0)/TILE_DEG-1e-9));
  var keys=[];for(var i=i0;i<=i1;i++)for(var j=j0;j<=j1;j++)keys.push(i+':'+j);
  // Start near the map centre so visible features appear sooner.
  var centre=ol.proj.toLonLat(map.getView().getCenter());
  keys.sort(function(a,b){function distance(key){var p=key.split(':');var lat=HK_LAT0+(Number(p[0])+0.5)*TILE_DEG,lon=HK_LON0+(Number(p[1])+0.5)*TILE_DEG;return Math.pow(lat-centre[1],2)+Math.pow((lon-centre[0])*Math.cos(centre[1]*Math.PI/180),2);}return distance(a)-distance(b);});
  return keys;
}
// Load a large layer one viewport tile at a time and checkpoint every page.
async function loadWfsTiles(item,key,controller,gen,pageSize){
  var deferred=new Set(),consecutiveFailures=0;
  while(true){
    if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
    if(item.tiles.size>=HK_TILE_COUNT){
      if(item.total!==null&&item.loaded!==item.total){item.blocked=true;setItemStatus(item,'status-incomplete',{note:true});return;}
      item.complete=true;await writeCache(item,null);
      setItemStatus(item,'status-loaded-hk',{count:true});showSelected();return;
    }
    var pending=visibleTileKeys().filter(function(tileKey){return !item.tiles.has(tileKey)&&!deferred.has(tileKey);});
    if(!pending.length){
      setItemStatus(item,deferred.size?'status-areas-failed':'status-viewed',{count:true,note:true});showSelected();return;
    }
    var tile=pending[0],bbox=tileBbox(tile),start=item.tileProgress.get(tile)||0,seen=new Set();
    while(true){
      if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
      setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
      var u=new URL(item.url),params={service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:item.name,outputFormat:wfsOutputFormat(item.url),srsName:'EPSG:4326',bbox:bbox,count:String(pageSize),resultType:'results',startIndex:String(start)};
      Object.keys(params).forEach(function(k){u.searchParams.set(k,params[k]);});
      var data;
      try{data=await fetchWfsPage(wfsRequestUrl(u.toString()),controller.signal);}
      catch(err){if(err.name==='AbortError')throw err;console.warn('CSDI WFS map area unavailable:',err);deferred.add(tile);consecutiveFailures++;break;}
      if(item.controller!==controller||csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      var raw=data.features;
      if(!raw.length)break;
      var firstKey=featureIdOf(raw[0]),batchStart=start;
      if(seen.has(firstKey)){item.blocked=true;setItemStatus(item,'status-repeated',{count:true,note:true});return;}
      seen.add(firstKey);start+=raw.length;
      var fresh=[];
      for(var c=0;c<raw.length;c++){var id=featureIdOf(raw[c]);if(item.seenFeatures.has(id))continue;item.seenFeatures.add(id);fresh.push(raw[c]);}
      if(fresh.length){
        var features=new ol.format.GeoJSON().readFeatures({type:'FeatureCollection',features:fresh},{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
        queueFeatures(item,features);item.loaded+=fresh.length;
      }
      var batchKey=tile+'@'+batchStart;
      item.tileBatches.add(batchKey);item.tileProgress.set(tile,start);
      await writeCache(item,{start:batchKey,features:fresh,nextIndex:start});
      if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
      setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
      if(raw.length<pageSize)break;
      await new Promise(function(resolve){setTimeout(resolve,0);});
    }
    if(deferred.has(tile)){
      if(consecutiveFailures>=3){setItemStatus(item,'status-areas-failed',{count:true,note:true});showSelected();return;}
      continue;
    }
    consecutiveFailures=0;item.tiles.add(tile);
    await writeCache(item,null);
    if(csdiState.selected.get(key)!==item||(item.generation||0)!==gen)return;
    setItemStatus(item,'status-loading-area',{count:true,note:true});showSelected();
    await new Promise(function(resolve){setTimeout(resolve,0);});
  }
}
var csdiMoveTimer=null;
map.on('moveend',function(){
  clearTimeout(csdiMoveTimer);
  csdiMoveTimer=setTimeout(function(){
    csdiState.selected.forEach(function(item,key){if(item.mode==='tiles'&&!item.complete&&!item.blocked&&!item.controller)loadWfs(item,key);});
  },300);
});
function safeGeoJsonFilename(value){return (value||'wfs-layer').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,100)||'wfs-layer';}
async function downloadWfsGeoJson(url,name,title,button){
  button.disabled=true;button.textContent='…';button.title=t('downloading-geojson');button.setAttribute('aria-label',button.title);
  try{
    var features=[],startIndex=0,pageSize=WFS_PAGE_SIZE,seenPages=new Set(),arcgisQueryUrl=await resolveCsdiArcGisQuery(url,name,new AbortController().signal);
    var downloadItem={url:url,name:name,arcgisQueryUrl:arcgisQueryUrl};
    while(true){
      var data=await fetchDataPage(downloadItem,startIndex,pageSize,new AbortController().signal),raw=data.features;
      if(!raw.length)break;
      var pageKey=featureIdOf(raw[0]);if(seenPages.has(pageKey))break;
      seenPages.add(pageKey);features.push.apply(features,raw);startIndex+=raw.length;
      if(raw.length<pageSize)break;
    }
    if(!features.length)throw new Error('No features found');
    var collection={type:'FeatureCollection',name:name,features:features},blob=new Blob([JSON.stringify(collection)],{type:'application/geo+json'}),objectUrl=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=objectUrl;link.download=safeGeoJsonFilename(title||name)+'.geojson';document.body.append(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(objectUrl);},1000);
    button.textContent='✓';button.title=t('downloaded-geojson',{n:features.length});button.setAttribute('aria-label',button.title);
  }catch(err){
    button.textContent='!';button.title=t('download-geojson-failed');button.setAttribute('aria-label',button.title);console.warn('WFS GeoJSON download:',err);
  }finally{button.disabled=false;setTimeout(function(){button.textContent='↓';button.title=t('download-geojson',{title:title||name});button.setAttribute('aria-label',button.title);},1800);}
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
