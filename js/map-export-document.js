function safeJson(value){
  return JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
function standaloneVectors(viewer,config,overlayById){
  var panel=document.getElementById('layers'),format=new ol.format.GeoJSON(),records=new Map(),vectorLayers=[],dbPromise=null,dragDepth=0;
  function vectorStyle(style){
    var options={radius:7,fill:new ol.style.Fill({color:style.color}),stroke:new ol.style.Stroke({color:'#fff',width:2})},shape=style.shape||0;
    if(shape){options.points=shape===1?3:shape===4||shape===5?5:4;if(shape===3)options.angle=Math.PI/4;if(shape===5)options.radius2=3.2;}
    return new ol.style.Style({image:shape?new ol.style.RegularShape(options):new ol.style.Circle(options),stroke:new ol.style.Stroke({color:style.color,width:2.6,lineDash:style.lineDash||[]}),fill:new ol.style.Fill({color:style.fill})});
  }
  function makeVector(data,style,visible,title){
    var features=format.readFeatures(data,{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'}),layer=new ol.layer.Vector({source:new ol.source.Vector({features:features}),style:vectorStyle(style),visible:visible!==false,zIndex:1000+records.size});
    var label=title||'GeoJSON';layer.set('csdiWfsLabel',label);layer.set('exportVectorTitle',label);vectorLayers.push(layer);viewer.addLayer(layer);viewer.render();return layer;
  }
  function addPopupValue(value,text){
    var pattern=/https:\/\/[^\s<>"']+/g,match,last=0;
    while((match=pattern.exec(text))){
      var raw=match[0].replace(/[.,;:!?)\]]+$/,''),trail=match[0].slice(raw.length),href=null;
      try{var parsed=new URL(raw);if(parsed.protocol==='https:')href=parsed.toString();}catch(error){}
      if(!href)continue;
      value.append(document.createTextNode(text.slice(last,match.index)));
      var link=document.createElement('a');link.href=href;link.target='_blank';link.rel='noopener noreferrer';link.textContent=raw;value.append(link);
      if(trail)value.append(document.createTextNode(trail));last=match.index+match[0].length;
    }
    if(!last)value.textContent=text;else if(last<text.length)value.append(document.createTextNode(text.slice(last)));
  }
  function popupText(title,properties){
    var section=document.createElement('section'),heading=document.createElement('h4'),content=document.createElement('dl'),count=0;
    heading.textContent=title;section.append(heading);
    Object.keys(properties||{}).forEach(function(key){
      if(key==='geometry'||properties[key]===null||properties[key]===undefined)return;
      var term=document.createElement('dt'),value=document.createElement('dd'),text;
      term.textContent=key;
      try{text=typeof properties[key]==='object'?JSON.stringify(properties[key]):String(properties[key]);}catch(error){text='[unavailable]';}
      if(text.length>2000)text=text.slice(0,2000)+'…';addPopupValue(value,text);content.append(term,value);count++;
    });
    if(count)section.append(content);else{var empty=document.createElement('p');empty.textContent='No attributes';section.append(empty);}return section;
  }
  var popupElement=document.createElement('div');popupElement.id='feature-popup';popupElement.className='feature-popup';popupElement.setAttribute('role','dialog');popupElement.setAttribute('aria-label','Map feature information');popupElement.hidden=true;document.getElementById('map').append(popupElement);
  var popupOverlay=new ol.Overlay({element:popupElement,positioning:'bottom-center',offset:[0,-8],stopEvent:true,autoPan:{animation:{duration:150}}});viewer.addOverlay(popupOverlay);
  function closePopup(){popupElement.hidden=true;popupOverlay.setPosition(undefined);}
  viewer.on('singleclick',function(event){
    var hit=null;
    viewer.forEachFeatureAtPixel(event.pixel,function(feature,layer){if(!hit){hit={feature:feature,layer:layer};return true;}}, {hitTolerance:12,layerFilter:function(layer){return layer.getVisible()&&!!layer.get('csdiWfsLabel');}});
    if(!hit){
      var coordinate=event.coordinate,resolution=viewer.getView().getResolution(),tolerance=(resolution||1)*12,bestDistance=Infinity;
      vectorLayers.forEach(function(layer){
        if(!layer.getVisible())return;
        var source=layer.getSource(),feature=source.getClosestFeatureToCoordinate?source.getClosestFeatureToCoordinate(coordinate):null;
        if(!feature||!feature.getGeometry())return;
        var closest=feature.getGeometry().getClosestPoint(coordinate),distance=Math.hypot(closest[0]-coordinate[0],closest[1]-coordinate[1]);
        if(distance<=tolerance&&distance<bestDistance){bestDistance=distance;hit={feature:feature,layer:layer};}
      });
    }
    if(!hit){closePopup();return;}
    popupElement.textContent='';var heading=document.createElement('h3'),close=document.createElement('button');
    heading.textContent='Feature information';close.type='button';close.className='feature-popup-close';close.textContent='×';close.setAttribute('aria-label','Close feature information');close.addEventListener('click',closePopup);
    popupElement.append(close,heading,popupText(hit.layer.get('csdiWfsLabel')||hit.layer.get('exportVectorTitle'),hit.feature.getProperties()));popupElement.hidden=false;popupOverlay.setPosition(event.coordinate);popupOverlay.panIntoView();
  });
  viewer.on('pointerdrag',closePopup);document.addEventListener('keydown',function(event){if(event.key==='Escape')closePopup();});
  function toggleRow(host,title,layer,onChange){
    var label=document.createElement('label');label.className='row';var box=document.createElement('input');box.type='checkbox';box.checked=layer.getVisible();var text=document.createElement('span');text.textContent=title;label.append(box,text);host.append(label);
    box.addEventListener('change',function(){layer.setVisible(box.checked);if(onChange)onChange(box.checked);});return box;
  }
  var wfsLayers=config.wfs||[],wfsHeading=document.createElement('h2'),wfsList=document.createElement('div');
  if(wfsLayers.length){
    wfsHeading.textContent='WFS';panel.append(wfsHeading);wfsList.id='export-wfs';panel.append(wfsList);
    wfsLayers.forEach(function(item){
      var layer=makeVector(item.data,item.style,item.visible,item.title);overlayById.set('wfs:'+item.id,layer);
      toggleRow(wfsList,item.title+' ('+item.loaded+(item.complete?'':' / partial')+')',layer);
    });
  }
  var localHeading=document.createElement('h2');localHeading.textContent='GeoJSON';panel.append(localHeading);
  var picker=document.createElement('input');picker.type='file';picker.accept='.geojson,.json,application/geo+json,application/json';picker.multiple=true;picker.hidden=true;panel.append(picker);
  var choose=document.createElement('button');choose.type='button';choose.textContent='Choose GeoJSON files';var actions=document.createElement('div');actions.className='actions';actions.append(choose);panel.append(actions);choose.addEventListener('click',function(){picker.click();});
  var status=document.createElement('p');status.className='network-note';status.setAttribute('role','status');panel.append(status);
  var list=document.createElement('div');panel.append(list);
  var drop=document.createElement('div');drop.hidden=true;drop.textContent='GeoJSON';drop.style.cssText='position:fixed;inset:12px;z-index:20;pointer-events:none;border:3px dashed #bd171c;background:#ffffffbb;align-content:center;text-align:center;font-size:24px';document.body.append(drop);
  function database(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      if(!window.indexedDB){reject(new Error('IndexedDB unavailable'));return;}
      var request=indexedDB.open('hkgeotiles-export-geojson-v1',1);
      request.onupgradeneeded=function(){request.result.createObjectStore('files',{keyPath:'id'});};
      request.onsuccess=function(){var db=request.result;db.onversionchange=function(){db.close();dbPromise=null;};resolve(db);};request.onerror=function(){reject(request.error);};request.onblocked=function(){reject(new Error('Storage blocked'));};
    }).catch(function(error){dbPromise=null;throw error;});return dbPromise;
  }
  async function storage(mode,operation){
    var db=await database();return new Promise(function(resolve,reject){var tx=db.transaction('files',mode),request=operation(tx.objectStore('files')),result;request.onsuccess=function(){result=request.result;};tx.oncomplete=function(){resolve(result);};tx.onerror=tx.onabort=function(){reject(tx.error||request.error||new Error('Storage failed'));};});
  }
  function persist(record){return storage('readwrite',function(store){return store.put(record);});}
  function storageError(){status.textContent='Storage unavailable. Changes are only kept until this page closes.';}
  function localStyle(name){var hash=2166136261;for(var index=0;index<name.length;index++){hash^=name.charCodeAt(index);hash=Math.imul(hash,16777619);}var hue=(hash>>>0)%360;return {color:'hsl('+hue+',72%,36%)',fill:'hsla('+hue+',72%,42%,0.24)'};}
  function addRecord(record,fit){
    if(records.has(record.id))return;
    var features=format.readFeatures(record.data,{dataProjection:'EPSG:4326',featureProjection:'EPSG:3857'});
    if(!features.length||features.every(function(feature){return !feature.getGeometry();}))throw new Error('No geometries');
    var layer=makeVector(record.data,localStyle(record.name),record.visible,record.name);records.set(record.id,{record:record,layer:layer});
    var row=document.createElement('div');list.append(row);toggleRow(row,record.name,layer,function(visible){record.visible=visible;persist(record).catch(storageError);});
    var buttons=document.createElement('div');buttons.className='actions';row.append(buttons);
    function button(text,title,handler){var control=document.createElement('button');control.type='button';control.textContent=text;control.title=title;control.setAttribute('aria-label',title+' '+record.name);control.addEventListener('click',handler);buttons.append(control);}
    function zoom(){var extent=layer.getSource().getExtent();if(!ol.extent.isEmpty(extent)&&extent.every(Number.isFinite))viewer.getView().fit(extent,{padding:[40,40,40,40],maxZoom:18});}
    button('Zoom','Zoom to layer',zoom);
    button('Download','Download GeoJSON',function(){var url=URL.createObjectURL(new Blob([JSON.stringify(record.data)],{type:'application/geo+json'})),link=document.createElement('a');link.href=url;link.download=record.name;link.click();setTimeout(function(){URL.revokeObjectURL(url);},60000);});
    button('Delete','Delete GeoJSON',async function(){try{await persist({id:record.id,deleted:true});viewer.removeLayer(layer);records.delete(record.id);row.remove();status.textContent='Deleted '+record.name;}catch(error){storageError();}});
    if(fit)zoom();
  }
  async function importFiles(files){
    await ready;
    for(var file of Array.from(files||[])){
      try{
        if(!/\.(geojson|json)$/i.test(file.name)&&file.type!=='application/geo+json'&&file.type!=='application/json')throw new Error('Not a GeoJSON file');
        if(file.size>50*1024*1024)throw new Error('File exceeds 50 MB');
        var data=JSON.parse(await file.text());
        if(data&&(/^(Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)$/.test(data.type)))data={type:'Feature',properties:{},geometry:data};
        if(!data||!['Feature','FeatureCollection'].includes(data.type))throw new Error('Invalid GeoJSON');
        var record={id:window.crypto&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),name:file.name,createdAt:Date.now(),size:file.size,data:data,visible:true};
        addRecord(record,files.length===1);try{await persist(record);status.textContent='Saved '+record.name;}catch(error){storageError();}
      }catch(error){status.textContent=file.name+': '+error.message;}
    }
    picker.value='';
  }
  var ready=(async function(){
    var saved=[];try{saved=await storage('readonly',function(store){return store.getAll();});}catch(error){storageError();}
    var savedIds=new Set(saved.map(function(record){return record.id;}));
    saved.forEach(function(record){if(record.deleted)return;try{addRecord(record,false);}catch(error){status.textContent='Could not restore '+record.name;}});
    for(var record of config.localGeojson||[]){if(savedIds.has(record.id))continue;try{addRecord(record,false);await persist(record);}catch(error){storageError();}}
  })();
  picker.addEventListener('change',function(){importFiles(picker.files);});
  function hasFiles(event){return event.dataTransfer&&Array.from(event.dataTransfer.types||[]).includes('Files');}
  window.addEventListener('dragenter',function(event){if(!hasFiles(event))return;event.preventDefault();dragDepth++;drop.hidden=false;});
  window.addEventListener('dragover',function(event){if(!hasFiles(event))return;event.preventDefault();event.dataTransfer.dropEffect='copy';});
  window.addEventListener('dragleave',function(event){if(!hasFiles(event))return;if(--dragDepth<=0){dragDepth=0;drop.hidden=true;}});
  window.addEventListener('drop',function(event){if(!hasFiles(event))return;event.preventDefault();dragDepth=0;drop.hidden=true;importFiles(event.dataTransfer.files);});
}
function createStandaloneMapHtml(config){
  var data=safeJson(config);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${config.title}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ol@10.11.0/ol.css">
<style>
*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;font:14px system-ui,-apple-system,"Segoe UI",sans-serif;color:#252725}#app{display:flex;width:100%;height:100%;overflow:hidden;background:#fff}#layers{position:relative;z-index:2;width:290px;flex:0 0 290px;overflow:auto;padding:14px;background:#fafaf8;border-right:1px solid #ddd}#layers h1{font-size:17px;margin:0 0 4px}#layers .note{font-size:12px;line-height:1.45;color:#6d706b;margin:0 0 12px}#layers h2{font-size:12px;text-transform:uppercase;color:#6d706b;margin:16px 0 6px}#basemaps,#overlays{display:grid;gap:4px}.group{margin:5px 0;border:1px solid #dedfdb;border-radius:6px;background:white}.group summary{padding:7px 9px;font-weight:600;font-size:12px;cursor:pointer}.layer-list{display:grid;gap:2px;max-height:190px;overflow:auto;padding:0 9px 8px}.row{display:flex;align-items:center;gap:8px;min-width:0;padding:4px 0;font-size:12px;line-height:1.35;cursor:pointer}.row input{flex:0 0 auto;margin:0;accent-color:#bd171c}.row span{min-width:0;overflow-wrap:anywhere}.actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}.actions button,.panel-toggle{min-height:34px;border:1px solid #d7d9d5;border-radius:5px;background:#fff;color:#333;font:600 12px system-ui,sans-serif;cursor:pointer}.actions button:hover,.panel-toggle:hover{border-color:#bd171c;color:#9f151a}.network-note{margin-top:12px;padding-top:9px;border-top:1px solid #ddd;font-size:11px;line-height:1.45;color:#6d706b}#map-wrap{position:relative;flex:1;min-width:0}#map{width:100%;height:100%;background:#eee}.panel-toggle{position:absolute;z-index:5;top:10px;left:10px;width:38px;min-height:38px;font-size:17px;box-shadow:0 1px 5px #0002}.map-title{position:absolute;z-index:4;top:10px;left:50%;transform:translateX(-50%);max-width:calc(100% - 70px);padding:8px 12px;background:#ffffffed;border:1px solid #ddd;border-radius:5px;white-space:nowrap;font-size:13px;font-weight:650}.ol-attribution{max-width:80vw}body.panel-closed #layers{display:none}body.panel-closed .panel-toggle{left:10px}@media(max-width:700px){#layers{position:absolute;inset:0 auto 0 0;width:min(290px,calc(100% - 52px));box-shadow:4px 0 18px #0002;transform:translateX(-105%);transition:transform .18s}body.panel-open #layers{transform:none}body.panel-closed #layers{display:block;transform:translateX(-105%)}.map-title{top:58px;font-size:12px}.panel-toggle{top:10px}}
</style><style>
#app{display:block;position:relative}#map-wrap{position:absolute;inset:0;width:100%;height:100%}#map{position:absolute;inset:0;width:100%;height:100%}
#layers{position:absolute;z-index:5;top:10px;right:10px;left:auto;width:min(300px,calc(100% - 20px));max-height:calc(100% - 20px);overflow:auto;flex:none;padding:13px;background:rgba(255,255,255,.96);border:1px solid #d7d9d5;border-radius:7px;box-shadow:0 3px 14px #0002;backdrop-filter:blur(5px)}
#overlays:empty:after{content:"未選擇疊加圖層 / No overlays selected";display:block;padding:6px 0;font-size:12px;color:#6d706b}
.panel-toggle{z-index:6;right:320px;left:auto}body.panel-closed #layers{display:none}body.panel-closed .panel-toggle{right:10px;left:auto}
.zoom-level{position:static;display:grid;place-items:center;width:40px;min-width:40px;height:26px;margin:2px auto;padding:0 2px;border:1px solid #d7d9d5;border-radius:4px;background:#fff;box-shadow:0 1px 3px #0002;color:#252725;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;text-align:center;font-variant-numeric:tabular-nums;pointer-events:none}
.feature-popup{position:absolute;bottom:12px;left:-160px;width:320px;max-width:calc(100vw - 32px);max-height:min(45vh,360px);overflow:auto;background:#fffffff2;border:1px solid #cfd1cd;border-radius:8px;padding:12px;box-shadow:0 4px 16px #0003;color:#252725;font-size:13px;z-index:60}.feature-popup-close{float:right;border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;padding:0 4px;color:#6d706b}.feature-popup h3{font-size:14px;margin:0 24px 8px 0;overflow-wrap:anywhere}.feature-popup h4{font-size:13px;margin:12px 0 5px;overflow-wrap:anywhere}.feature-popup dl{display:grid;grid-template-columns:minmax(70px,40%) 1fr;gap:4px 8px;margin:0}.feature-popup dt{color:#6d706b;overflow-wrap:anywhere}.feature-popup dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.feature-popup p{margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere}.feature-popup a{color:#9f151a}
@media(max-width:700px){.map-title{top:10px;font-size:12px}#layers{top:58px;right:10px;left:auto;width:min(290px,calc(100vw - 60px));max-height:calc(100% - 68px);display:block;transform:none}body.panel-closed #layers{display:none;transform:none}body.panel-open #layers{transform:none}.panel-toggle{top:10px;right:10px;left:auto}body.panel-closed .panel-toggle{right:10px;left:auto}}
</style><script src="https://cdn.jsdelivr.net/npm/ol@10.11.0/dist/ol.js"></script></head>
<body><div id="app"><aside id="layers"><h1>地圖圖層 / Map Layers</h1><p class="note">調整底圖及疊加圖層 / Choose a base map and overlays</p><h2>底圖 / Base Map</h2><div id="basemaps"></div><h2>疊加圖層 / Overlays</h2><div class="actions"><button id="all" type="button">全部 / All</button><button id="none" type="button">無 / None</button></div><div id="overlays"></div><p class="network-note">載入地圖圖磚需要網絡連線。<br>Map tiles require an internet connection.</p></aside><main id="map-wrap"><button id="panel-toggle" class="panel-toggle" type="button" aria-controls="layers" aria-expanded="true" aria-label="Toggle layer controls">☷</button><div class="map-title">${config.title}</div><div id="map"></div><div id="zoom-level" class="zoom-level" aria-label="Zoom level">Z ${config.zoom}</div></main></div>
<script>(function(){'use strict';var c=${data},baseById=new Map(),overlayById=new Map(),baseOptions=document.getElementById('basemaps'),overlayOptions=document.getElementById('overlays'),mapLayers=[];
function makeBase(base){var layer=new ol.layer.Tile({source:base.url?new ol.source.XYZ({url:base.url,projection:'EPSG:3857',maxZoom:base.maxZoom,attributions:base.id.indexOf('landsd')===0?'© Lands Department, HKSAR Government':base.id.indexOf('esri')===0?'Tiles © Esri':''}):null,visible:base.id===c.selectedBase,zIndex:0});baseById.set(base.id,layer);mapLayers.push(layer);return layer}
c.bases.forEach(function(base){var layer=makeBase(base),label=document.createElement('label');label.className='row';var input=document.createElement('input');input.type='radio';input.name='base';input.value=base.id;input.checked=base.id===c.selectedBase;var text=document.createElement('span');text.textContent=base.name;label.append(input,text);baseOptions.append(label);input.addEventListener('change',function(){if(!input.checked)return;baseById.forEach(function(candidate,id){candidate.setVisible(id===base.id)});if(labelLayer)labelLayer.setVisible(base.id.indexOf('landsd')===0&&c.labels!=='off')})});
var labelLayer=null;if(c.labels==='en'||c.labels==='tc'){labelLayer=new ol.layer.Tile({source:new ol.source.XYZ({url:'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/'+c.labels+'/WGS84/{z}/{x}/{y}.png',projection:'EPSG:3857',attributions:'© Lands Department, HKSAR Government'}),visible:c.selectedBase.indexOf('landsd')===0,zIndex:1});mapLayers.push(labelLayer)}
function makeOverlay(item,index){var maxZ=item.maxZoom||20,layer=new ol.layer.Tile({source:new ol.source.WMTS({url:'https://hkgeotiles.app/geoserver/gwc/service/wmts',layer:item.id,matrixSet:'GoogleMapsCompatible',format:'image/png',style:'default',version:'1.0.0',crossOrigin:'anonymous',tileGrid:new ol.tilegrid.WMTS({origin:[-20037508.342789244,20037508.342789244],resolutions:Array.from({length:maxZ+1},function(_,z){return 156543.03392804097/Math.pow(2,z)}),matrixIds:Array.from({length:maxZ+1},function(_,z){return String(z)})})}),visible:item.visible,opacity:item.opacity,zIndex:10+index,minZoom:item.minZoom,maxZoom:23});overlayById.set(item.id,layer);mapLayers.push(layer);return layer}
var overlayIndex=0;c.groups.forEach(function(group){var details=document.createElement('details');details.className='group';var summary=document.createElement('summary');summary.textContent=group.name;details.append(summary);var list=document.createElement('div');list.className='layer-list';group.layers.forEach(function(item){var layer=makeOverlay(item,overlayIndex++),label=document.createElement('label');label.className='row';var input=document.createElement('input');input.type='checkbox';input.checked=item.visible;var text=document.createElement('span');text.textContent=item.title;label.append(input,text);list.append(label);input.addEventListener('change',function(){layer.setVisible(input.checked)})});details.append(list);overlayOptions.append(details)});
var viewer=new ol.Map({target:'map',layers:mapLayers,view:new ol.View({projection:'EPSG:3857',center:ol.proj.fromLonLat(c.center),zoom:c.zoom,minZoom:8,maxZoom:23,extent:ol.proj.transformExtent([111.5,20.9,116.8,23.9],'EPSG:4326','EPSG:3857')}),controls:ol.control.defaults.defaults().extend([new ol.control.ScaleLine({units:'metric'})])});var zoomReadout=document.getElementById('zoom-level'),zoomControl=document.querySelector('#map .ol-zoom'),zoomOut=zoomControl&&zoomControl.querySelector('.ol-zoom-out');if(zoomOut)zoomOut.before(zoomReadout);function updateZoomReadout(){var zoom=viewer.getView().getZoom();if(Number.isFinite(zoom)){var level=(Math.round(zoom*10)/10).toFixed(zoom%1?1:0);zoomReadout.textContent='Z '+level;zoomReadout.title='Zoom level '+level;zoomReadout.setAttribute('aria-label',zoomReadout.title)}}viewer.getView().on('change:resolution',updateZoomReadout);updateZoomReadout();
(${standaloneVectors.toString()})(viewer,c,overlayById);
document.getElementById('all').addEventListener('click',function(){overlayById.forEach(function(layer){layer.setVisible(true)});document.querySelectorAll('#overlays input[type=checkbox],#export-wfs input[type=checkbox]').forEach(function(input){input.checked=true})});document.getElementById('none').addEventListener('click',function(){overlayById.forEach(function(layer){layer.setVisible(false)});document.querySelectorAll('#overlays input[type=checkbox],#export-wfs input[type=checkbox]').forEach(function(input){input.checked=false})});
var toggle=document.getElementById('panel-toggle');toggle.addEventListener('click',function(){var open=toggle.getAttribute('aria-expanded')==='true';toggle.setAttribute('aria-expanded',String(!open));document.body.classList.toggle('panel-closed',open);document.body.classList.toggle('panel-open',!open);requestAnimationFrame(function(){viewer.updateSize()})});if(window.matchMedia('(max-width:700px)').matches){document.body.classList.add('panel-closed');toggle.setAttribute('aria-expanded','false')}
})()</script></body></html>`;
}

export { createStandaloneMapHtml };
