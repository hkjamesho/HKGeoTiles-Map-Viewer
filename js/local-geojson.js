import { t, onLanguageChange } from './i18n.js';
import { map } from './map.js';

var LOCAL_DB_NAME='hkgeotiles-local-geojson-v1',LOCAL_STORE='files',MAX_FILE_SIZE=50*1024*1024;
var localDbPromise=null,localRecords=new Map(),localDragDepth=0;
var localList=document.getElementById('local-geojson-list');
var localStatus=document.getElementById('local-geojson-status');
var localInput=document.getElementById('local-geojson-input');
var dropOverlay=document.getElementById('geojson-drop-overlay');

function openLocalDb(){
  if(localDbPromise)return localDbPromise;
  localDbPromise=new Promise(function(resolve,reject){
    if(!window.indexedDB){reject(new Error('IndexedDB unavailable'));return;}
    var request=indexedDB.open(LOCAL_DB_NAME,1);
    request.onupgradeneeded=function(){
      var db=request.result,store=db.createObjectStore(LOCAL_STORE,{keyPath:'id'});
      store.createIndex('createdAt','createdAt',{unique:false});
    };
    request.onsuccess=function(){var db=request.result;db.onversionchange=function(){db.close();localDbPromise=null;};resolve(db);};
    request.onerror=function(){reject(request.error||new Error('IndexedDB unavailable'));};
    request.onblocked=function(){reject(new Error('IndexedDB upgrade blocked'));};
  });
  return localDbPromise;
}
function localRequest(mode,operation){
  return openLocalDb().then(function(db){return new Promise(function(resolve,reject){
    var transaction=db.transaction(LOCAL_STORE,mode),request=operation(transaction.objectStore(LOCAL_STORE)),result;
    request.onsuccess=function(){result=request.result;};
    transaction.oncomplete=function(){resolve(result);};
    transaction.onerror=transaction.onabort=function(){reject(transaction.error||request.error||new Error('Local GeoJSON storage failed'));};
  });});
}
function getLocalFiles(){return localRequest('readonly',function(store){return store.getAll();});}
function getLocalFile(id){return localRequest('readonly',function(store){return store.get(id);});}
function putLocalFile(record){return localRequest('readwrite',function(store){return store.put(record);});}
function updateLocalVisibility(id,visible){
  return openLocalDb().then(function(db){return new Promise(function(resolve,reject){
    var tx=db.transaction(LOCAL_STORE,'readwrite'),store=tx.objectStore(LOCAL_STORE),req=store.get(id);
    req.onsuccess=function(){var rec=req.result;if(rec){rec.visible=visible;store.put(rec);}};
    tx.oncomplete=function(){resolve();};
    tx.onerror=tx.onabort=function(){reject(tx.error||req.error||new Error('Local GeoJSON storage failed'));};
  });});
}
function deleteLocalFile(id){return localRequest('readwrite',function(store){return store.delete(id);});}
function makeLocalId(){return window.crypto&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
function localColor(value){
  var hash=2166136261;
  for(var i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}
  var hue=(hash>>>0)%360;
  return {stroke:'hsl('+hue+', 72%, 36%)',fill:'hsla('+hue+', 72%, 42%, 0.24)'};
}
function geoJsonStyle(color){
  return new ol.style.Style({
    image:new ol.style.Circle({radius:7,fill:new ol.style.Fill({color:color.stroke}),stroke:new ol.style.Stroke({color:'#ffffff',width:2})}),
    stroke:new ol.style.Stroke({color:color.stroke,width:3}),
    fill:new ol.style.Fill({color:color.fill})
  });
}
function normalizeGeoJson(data){
  if(!data||typeof data!=='object')throw new Error('invalid');
  if(data.type==='FeatureCollection'||data.type==='Feature')return data;
  if(data.type==='GeometryCollection'||/^(?:Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon)$/.test(data.type||'')){
    return {type:'Feature',properties:{},geometry:data};
  }
  throw new Error('invalid');
}
function readLocalFeatures(data){
  var normalized=normalizeGeoJson(data),features=new ol.format.GeoJSON().readFeatures(normalized,{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
  if(!features.length||features.every(function(feature){return !feature.getGeometry();}))throw new Error('empty');
  return features;
}
function fitLocalRecord(record){
  var extent=record.source.getExtent();
  if(!extent||ol.extent.isEmpty(extent)||!extent.every(function(value){return Number.isFinite(value);}))return;
  map.getView().fit(extent,{padding:[32,32,32,32],duration:300,maxZoom:18});
}
var localStatusState={key:'local-ready',vars:null};
function setLocalStatus(key,vars){localStatusState={key:key,vars:vars||null};localStatus.textContent=t(key,vars);}
function saveRecordData(record,data){
  return {id:record.id,name:record.name,createdAt:record.createdAt,size:record.size,data:data,visible:record.visible};
}
async function downloadLocalRecord(record){
  var data=null;
  try{var saved=await getLocalFile(record.id);if(saved&&saved.data)data=saved.data;}catch(err){}
  if(!data){
    data=new ol.format.GeoJSON().writeFeaturesObject(record.source.getFeatures(),{featureProjection:'EPSG:3857',dataProjection:'EPSG:4326'});
  }
  var blob=new Blob([JSON.stringify(data)],{type:'application/geo+json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=/\.(?:geojson|json)$/i.test(record.name)?record.name:record.name+'.geojson';document.body.append(link);link.click();link.remove();
  setTimeout(function(){URL.revokeObjectURL(url);},60000);
}
function removeLocalRecord(record){
  map.removeLayer(record.layer);localRecords.delete(record.id);renderLocalRecords();
  deleteLocalFile(record.id).then(function(){setLocalStatus('local-removed',{name:record.name});}).catch(function(err){
    console.warn('Could not delete local GeoJSON:',err);setLocalStatus('local-delete-storage-failed',{name:record.name});
  });
}
function renderLocalRecords(){
  localList.textContent='';
  var records=Array.from(localRecords.values()).sort(function(a,b){return b.createdAt-a.createdAt;});
  if(!records.length){var empty=document.createElement('p');empty.className='csdi-note';empty.textContent=t('local-empty');localList.append(empty);return;}
  records.forEach(function(record){
    var row=document.createElement('div');row.className='local-geojson-row';
    var top=document.createElement('label');top.className='row';
    var box=document.createElement('input');box.type='checkbox';box.checked=record.visible;box.setAttribute('aria-label',t('local-toggle',{name:record.name}));
    box.addEventListener('change',function(){
      record.visible=box.checked;record.layer.setVisible(record.visible);
      updateLocalVisibility(record.id,record.visible).catch(function(err){console.warn('Could not update local GeoJSON:',err);setLocalStatus('local-storage-failed');});
    });
    var name=document.createElement('span');name.textContent=record.name;top.append(box,name);
    var meta=document.createElement('div');meta.className='local-geojson-meta';meta.textContent=t('local-file-meta',{n:record.featureCount,size:Math.max(1,Math.round(record.size/1024)).toLocaleString()});
    var actions=document.createElement('div');actions.className='local-geojson-actions';
    var zoom=document.createElement('button');zoom.type='button';zoom.className='csdi-btn';zoom.textContent=t('zoom-to-layer');zoom.addEventListener('click',function(){fitLocalRecord(record);});
    var download=document.createElement('button');download.type='button';download.className='csdi-btn';download.textContent=t('download');download.addEventListener('click',function(){downloadLocalRecord(record);});
    var remove=document.createElement('button');remove.type='button';remove.className='csdi-btn local-remove';remove.textContent=t('delete');remove.setAttribute('aria-label',t('local-delete',{name:record.name}));remove.addEventListener('click',function(){removeLocalRecord(record);});
    actions.append(zoom,download,remove);row.append(top,meta,actions);localList.append(row);
  });
}
function addLocalRecord(saved,fit){
  var color=localColor(saved.name),features=readLocalFeatures(saved.data),source=new ol.source.Vector({features:features});
  var layer=new ol.layer.Vector({source:source,style:geoJsonStyle(color),visible:saved.visible!==false,zIndex:1200+localRecords.size});
  layer.set('csdiWfsLabel',saved.name);map.addLayer(layer);
  var record={id:saved.id,name:saved.name,createdAt:saved.createdAt,size:saved.size,visible:saved.visible!==false,featureCount:features.length,source:source,layer:layer};
  localRecords.set(record.id,record);if(fit)fitLocalRecord(record);return record;
}
async function importLocalFile(file,fit){
  if(file.size>MAX_FILE_SIZE)throw new Error('size');
  var text=await file.text(),data=JSON.parse(text),normalized=normalizeGeoJson(data);
  var record={id:makeLocalId(),name:file.name||'local.geojson',createdAt:Date.now(),size:file.size,data:normalized,visible:true};
  var saved=addLocalRecord(record,fit);
  try{await putLocalFile(saveRecordData(saved,normalized));setLocalStatus('local-imported',{name:saved.name,n:saved.featureCount});}
  catch(err){console.warn('Could not save local GeoJSON:',err);setLocalStatus('local-storage-failed');}
  renderLocalRecords();
}
async function importFiles(fileList){
  var files=Array.from(fileList||[]).filter(function(file){return /\.(?:geojson|json)$/i.test(file.name)||file.type==='application/geo+json'||file.type==='application/json';});
  if(!files.length){setLocalStatus('local-no-files');return;}
  for(var i=0;i<files.length;i++){
    try{await importLocalFile(files[i],files.length===1);}
    catch(err){console.warn('Could not import local GeoJSON:',err);setLocalStatus(err.message==='size'?'local-too-large':'local-invalid',{name:files[i].name});}
  }
  localInput.value='';
}
function showDropOverlay(){dropOverlay.hidden=false;}
function hideDropOverlay(){dropOverlay.hidden=true;localDragDepth=0;}
function hasFiles(event){return event.dataTransfer&&Array.from(event.dataTransfer.types||[]).indexOf('Files')>=0;}
window.addEventListener('dragenter',function(event){if(!hasFiles(event))return;event.preventDefault();localDragDepth++;showDropOverlay();});
window.addEventListener('dragover',function(event){if(!hasFiles(event))return;event.preventDefault();event.dataTransfer.dropEffect='copy';});
window.addEventListener('dragleave',function(event){if(!hasFiles(event))return;localDragDepth--;if(localDragDepth<=0)hideDropOverlay();});
window.addEventListener('drop',function(event){if(!hasFiles(event))return;event.preventDefault();hideDropOverlay();importFiles(event.dataTransfer.files);});
document.getElementById('local-geojson-map-load').addEventListener('click',function(){localInput.click();});
localInput.addEventListener('change',function(){importFiles(localInput.files);});

async function restoreLocalFiles(){
  try{
    var saved=await getLocalFiles();
    saved.sort(function(a,b){return a.createdAt-b.createdAt;}).forEach(function(record){try{addLocalRecord(record,false);}catch(err){console.warn('Could not restore local GeoJSON:',record.name,err);}});
    renderLocalRecords();
    if(localRecords.size)setLocalStatus('local-restored',{n:localRecords.size});
  }catch(err){console.warn('Local GeoJSON storage unavailable:',err);setLocalStatus('local-storage-failed');renderLocalRecords();}
}
onLanguageChange(function(){renderLocalRecords();localStatus.textContent=t(localStatusState.key,localStatusState.vars);});
restoreLocalFiles();

function localGeojsonForExport(){
  return Array.from(localRecords.values()).map(function(record){
    return saveRecordData(record,new ol.format.GeoJSON().writeFeaturesObject(record.source.getFeatures(),{featureProjection:'EPSG:3857',dataProjection:'EPSG:4326'}));
  });
}
export { localGeojsonForExport };
