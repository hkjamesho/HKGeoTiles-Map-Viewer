import { t, onLanguageChange } from './i18n.js';

var catalogueSummary={key:'checking-layers'};

// Map placement must use WGS84 from HKCoords, never HK1980 geographic degrees.
function hk80ToMap(point){return ol.proj.fromLonLat(HKCoords.hk80ToWgs84(point));}
function mapToHk80(coordinate){return HKCoords.wgs84ToHk80(ol.proj.toLonLat(coordinate));}

var HK_CENTER = ol.proj.fromLonLat([114.1694, 22.3193]);

// ---------- Base maps ----------
// LandsD's /WGS84/ XYZ endpoints serve Web Mercator (EPSG:3857) slippy tiles,
// matching HKGeoTiles WMTS (GoogleMapsCompatible) and Esri XYZ.
var MAP_CRS = 'EPSG:3857';
var basemaps = [
  { id:'landsd', name:'LandsD Basemap', src:function(){ return new ol.source.XYZ({
      projection:MAP_CRS,
      url:'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png',
      maxZoom:20, attributions:'\u00A9 Lands Department, HKSAR Government' });} },
  { id:'landsd-img', name:'LandsD Imagery', src:function(){ return new ol.source.XYZ({
      projection:MAP_CRS,
      url:'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/imagery/WGS84/{z}/{x}/{y}.png',
      maxZoom:20, attributions:'\u00A9 Lands Department, HKSAR Government' });} },
  { id:'esri-topo', name:'Esri World Topo', src:function(){ return new ol.source.XYZ({
      projection:MAP_CRS,
      url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      maxZoom:19, attributions:'Tiles \u00A9 Esri \u2014 Source: Esri, USGS, NOAA' });} },
  { id:'esri', name:'Esri World Imagery', src:function(){ return new ol.source.XYZ({
      projection:MAP_CRS,
      url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maxZoom:19, attributions:'Tiles \u00A9 Esri \u2014 Source: Esri, Maxar, Earthstar Geographics' });} },
  { id:'none', name:'None (overlays only)', src:null }
];

// ---------- hkgeotiles WMTS overlay catalogue ----------
var WMTS_URL = 'https://hkgeotiles.app/geoserver/gwc/service/wmts';
function makeWmtsGrid(maxZ){
  return new ol.tilegrid.WMTS({
    origin: [-20037508.342789244, 20037508.342789244],
    resolutions: Array.from({length:maxZ+1}, function(_,z){ return 156543.03392804097 / Math.pow(2,z); }),
    matrixIds:   Array.from({length:maxZ+1}, function(_,z){ return String(z); })
  });
}

// [wmts layer id, label, minZ, maxZ, defaultOn?]
var groups = [
  { name:'Historic Survey Maps', open:true, layers:[
    ['ffbdcef695b26703','HG11 (1892)',1,20],
    ['a4adad38458aff63','HD12A (1904)',0,20],
    ['65d8bb53b3b6e473','HG05A (1918)',2,20],
    ['290d78a0929aeb56','HG36 (1938)',1,20],
    ['6f84ebb0783e5cf4','HD30 (1947)',0,20],
    ['642c8ccfd182a9ce','HD28 (1947)',0,20],
    ['b3ea98cc8b90497a','HG13 (1954)',0,20],
    ['037ca05f6a9f87b7','HG41 (1958)',1,20],
    ['3f51707fd26bb7a3','HD25 (1963)',1,20],
    ['2817662c503bd457','HE08 (1970)',0,20]
  ]},
  { name:'Victoria & Early City Plans', layers:[
    ['59b81de772b9b145','City of Victoria Hong Kong (1889)',1,20],
    ['7736e94939242aad','HM Victoria (1889)',1,20],
    ['41be0dee7a2d1bf0','HH45 1897 Hong Kong Map',10,20]
  ]},
  { name:'Aerial Photos (DOP1000)', layers:[
    ['3aee2d450cac12d9','DOP1000 (1963P)',0,20],
    ['4d3e08d545fcad06','DOP1000 (1976P)',0,20],
    ['77431ee682d0bb4d','DOP1000 (1982P)',10,20]
  ]},
  { name:'Urban Town Plans', layers:[
    ['182a37c51e3119a9','Hong Kong Island (2001)',10,18],
    ['43896dccb12e469f','Tuen Mun and Yuen Long (1999)',10,18],
    ['494cdbab074c6e13','Tuen Mun and Yuen Long (2002)',10,18],
    ['e75c7f75fb8834ff','Tuen Mun and Yuen Long (2004)',10,18],
    ['cfc72fe760e3bb01','Tuen Mun and Yuen Long (2011)',10,18],
    ['da4b3c6e428961f1','NT North and Tai Po (2002)',10,18],
    ['7fb9ad477bf1845d','NT North and Tai Po (2007)',10,18],
    ['a589b979066b18c2','NT North and Tai Po (2012)',10,18],
    ['f3e60a5e10b45c22','Sha Tin and Ma On Shan (2001)',10,18],
    ['fb94f4e2c8951cb7','Sha Tin and Ma On Shan (2007)',10,18],
    ['f43c05ef27c10d32','Sha Tin and Ma On Shan (2013)',10,18],
    ['49d7a4eec40cc6bc','Sai Kung and Tseung Kwan O (2003)',10,18],
    ['5dc2ab8a79ae9080','Sai Kung and Tseung Kwan O (2008)',10,18],
    ['5d0a118277f7a1eb','Tsuen Wan Kwai Tsing and Lantau Island (2002)',10,18],
    ['a7bf23285897aab2','Tsuen Wan Kwai Tsing and Lantau Island (2008)',10,18]
  ]},
  { name:'iB Series', layers:[
    ['0482c573de5819f3','iB1000',10,20],
    ['1f3f2afaf335cccb','iB5000',10,18],
    ['3fcd5faea44ed75a','iB10000',10,18],
    ['81569b9630b3436e','iB20000',10,18]
  ]},
  { name:'Aerial Photos (DOP5000)', layers:[
    ['d8e7ac3d6a7a3fd8','DOP5000 (1982)',10,18],
    ['5aad7c9f661680ab','DOP5000 (2023)',10,19],
    ['691c26035b720992','TDOP (2025)',10,18]
  ]},
  { name:'Topographic Series (HP1C)', layers:[
    ['ca6d715059f04a93','HP1C (1961–1969)',10,20],
    ['42af14a2c3097c76','HP1C (1970–1980)',10,20]
  ]},
  { name:'Cadastral Plans (OLD600 / T600 / T1200)', layers:[
    ['c8b896d71a7bf759','OLD600 (1922)',0,20],
    ['d081e553c4657c13','OLD600 (1922) (PNG)',0,20],
    ['ac030a2f3ef54d53','T600 / T1200 (1935–1959)',10,20],
    ['fbe1095bb1bf8a51','T600 / T1200 (1960–1965)',10,20]
  ]}
];

var baseLayers = basemaps.map(function(b, i){
  return new ol.layer.Tile({
    source: b.src ? b.src() : null,
    visible: i === 0,
    zIndex: 0,
    properties: { baseId: b.id }
  });
});

var landsdLabelMode = 'off';
var landsdLabelButtons = Array.from(document.querySelectorAll('[data-landsd-label-mode]'));
var landsdLabelLayers = ['en','tc'].map(function(language){
  return new ol.layer.Tile({
    source: new ol.source.XYZ({
      projection: MAP_CRS,
      url: 'https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/label/hk/'+language+'/WGS84/{z}/{x}/{y}.png',
      maxZoom: 20,
      attributions: '\u00A9 Lands Department, HKSAR Government'
    }),
    visible: false,
    zIndex: 1,
    properties: { landsdLabelMode: language }
  });
});
function syncLandsdLabels(){
  var base = baseLayers.find(function(layer){return layer.getVisible();});
  var landsdActive = base && (base.get('baseId') === 'landsd' || base.get('baseId') === 'landsd-img');
  landsdLabelLayers.forEach(function(layer){
    layer.setVisible(!!landsdActive && layer.get('landsdLabelMode') === landsdLabelMode);
  });
}
function setLandsdLabelMode(mode){
  landsdLabelMode = mode === 'en' || mode === 'tc' ? mode : 'off';
  landsdLabelButtons.forEach(function(button){
    button.setAttribute('aria-pressed', String(button.dataset.landsdLabelMode === landsdLabelMode));
  });
  syncLandsdLabels();
  return landsdLabelMode;
}
function activeLandsdLabelMode(){return landsdLabelMode;}
landsdLabelButtons.forEach(function(button){
  button.addEventListener('click', function(){ setLandsdLabelMode(button.dataset.landsdLabelMode); });
});

var overlayLayers = [];
var overlayCatalogueListeners=new Set();
function onOverlayCatalogueChange(listener){overlayCatalogueListeners.add(listener);return function(){overlayCatalogueListeners.delete(listener);};}
function notifyOverlayCatalogueChange(){overlayCatalogueListeners.forEach(function(listener){listener();});}
function ownOpacityOf(layer){var v=Number(layer.get('ownOpacity'));return Number.isFinite(v)?v:1;}
function overlayOpacity(layer){return Number(document.getElementById('opacity').value)/100*ownOpacityOf(layer);}
function applyOverlayOpacity(layer){layer.setOpacity(overlayOpacity(layer));}
function syncOverlayZIndexes(){overlayLayers.forEach(function(item,position){item.setZIndex(10+position);});}
function moveOverlay(layer,direction){
  var index=overlayLayers.indexOf(layer),target=index+direction;
  if(index<0||target<0||target>=overlayLayers.length)return;
  // Jump past the nearest visible sibling in the requested direction so ↑/↓ has immediate visual effect.
  for(var probe=target;probe>=0&&probe<overlayLayers.length;probe+=direction){
    if(overlayLayers[probe].getVisible()){target=probe;break;}
  }
  overlayLayers.splice(index,1);overlayLayers.splice(target,0,layer);
  syncOverlayZIndexes();map.render();
}
function createOverlay(l){
  var id = l[0], title = l[1], minZ = l[2], maxZ = l[3], on = !!l[4];
  var layer = new ol.layer.Tile({
    source: new ol.source.WMTS({
      url: WMTS_URL, layer: id, matrixSet: 'GoogleMapsCompatible',
      format: 'image/png', style: 'default', version: '1.0.0',
      tileGrid: makeWmtsGrid(maxZ), crossOrigin: 'anonymous',
      attributions: 'hkgeotiles.app'
    }),
    visible: on, opacity: Number(document.getElementById('opacity').value) / 100,
    minZoom: minZ, maxZoom: 22.999, zIndex: 10 + overlayLayers.length,
    properties: { overlayId: id, title: title, ownOpacity: 1 }
  });
  overlayLayers.push(layer);
  l[5] = layer;
  return layer;
}
groups.forEach(function(g){ g.layers.forEach(createOverlay); });

var map = new ol.Map({
  target: 'map',
  layers: baseLayers.concat(landsdLabelLayers, overlayLayers),
  view: new ol.View({
    projection: MAP_CRS,
    center: HK_CENTER,
    zoom: 11,
    minZoom: 8,
    maxZoom: 22,
    extent: ol.proj.transformExtent([111.5, 20.9, 116.8, 23.9], 'EPSG:4326', MAP_CRS)
  }),
  controls: ol.control.defaults.defaults().extend([
    new ol.control.ScaleLine({units:'metric'})
  ])
});
// ---------- Base map radio UI ----------
var bmBox = document.getElementById('basemaps');
function renderBasemaps(){
  var selected=bmBox.querySelector('input:checked'),selectedId=selected?selected.dataset.baseId:basemaps[0].id;
  bmBox.textContent='';
  basemaps.forEach(function(b){
    var lab = document.createElement('label');
    lab.className = 'row';
    var inp = document.createElement('input');
    inp.type = 'radio'; inp.name = 'basemap'; inp.checked = b.id===selectedId;inp.dataset.baseId=b.id;
    inp.addEventListener('change', function(){
      baseLayers.forEach(function(bl){ bl.setVisible(bl.get('baseId') === b.id); });
      syncLandsdLabels();
      map.render();
    });
    var sp = document.createElement('span'); sp.textContent = t(b.name);
    lab.append(inp, sp);
    bmBox.append(lab);
  });
}
renderBasemaps();

// ---------- Overlay checkbox UI ----------
var groupBox = document.getElementById('overlay-groups');
function renderGroups(){
  var openNames = new Set(Array.from(groupBox.querySelectorAll('details[open]')).map(function(d){return d.dataset.group;}));
  var firstRender = !groupBox.children.length;
  groupBox.textContent = '';
  groups.forEach(function(g){
  var det = document.createElement('details');
  det.className = 'group'; det.dataset.group = g.name;
  if ((firstRender && g.open) || openNames.has(g.name)) det.open = true;
  var sum = document.createElement('summary');
  var sumText = document.createElement('span');
  sumText.textContent = t(g.name);
  var count = document.createElement('span');
  count.className = 'badge';
  sum.append(sumText, count);
  det.append(sum);
  var items = document.createElement('div');
  items.className = 'items';
  g.layers.forEach(function(l){
    var title = l[1], minZ = l[2], maxZ = l[3], layer = l[5], on = layer.getVisible();
    var wrapper=document.createElement('div');wrapper.className='overlay-layer';wrapper.dataset.overlayId=l[0];
    var lab = document.createElement('label');
    lab.className = 'row';
    var inp = document.createElement('input');
    inp.type = 'checkbox'; inp.checked = on;
    inp.addEventListener('change', function(){layer.setVisible(inp.checked);syncCompareChoices();updateCount();});
    var sp = document.createElement('span'); sp.textContent = title;
    var zr = document.createElement('span'); zr.className = 'badge';zr.textContent = 'z' + minZ + '\u2013' + maxZ;
    var layerSelect=document.createElement('button');layerSelect.type='button';layerSelect.className='layer-select';layerSelect.textContent='⋮';layerSelect.title=t('layer-controls');layerSelect.setAttribute('aria-label',t('controls-for',{title:title}));layerSelect.addEventListener('click',function(e){e.preventDefault();wrapper.classList.toggle('active');});
    lab.append(inp,sp,zr,layerSelect);
    var actions=document.createElement('div');actions.className='layer-actions';
    var own=document.createElement('input');own.type='range';own.min='0';own.max='100';own.value=String(Math.round(ownOpacityOf(layer)*100));own.setAttribute('aria-label',t('layer-opacity',{title:title}));own.title=t('opacity-title');own.addEventListener('input',function(){layer.set('ownOpacity',Number(own.value)/100);applyOverlayOpacity(layer);});
    var order=document.createElement('span');order.className='layer-order';
    var down=document.createElement('button');down.type='button';down.className='tool-chip';down.textContent='↓';down.title=t('move-down');down.setAttribute('aria-label',t('move-down-named',{title:title}));down.addEventListener('click',function(){moveOverlay(layer,-1);});
    var up=document.createElement('button');up.type='button';up.className='tool-chip';up.textContent='↑';up.title=t('move-up');up.setAttribute('aria-label',t('move-up-named',{title:title}));up.addEventListener('click',function(){moveOverlay(layer,1);});
    order.append(down,up);actions.append(own,order);wrapper.append(lab,actions);items.append(wrapper);
  });
  det.append(items);
  groupBox.append(det);
  function updateCount(){
    var n = g.layers.filter(function(l){ return l[5].getVisible(); }).length;
    count.textContent = n ? t('n-on',{n:n}) : '';
  }
  updateCount();
  });
}
renderGroups();

// ---------- Overlay compare ----------
var compareState={active:false,left:null,right:null,position:50,previous:[],leftKeys:null,rightKeys:null};
var compareRoot=document.getElementById('map-compare'),compareDivider=compareRoot&&compareRoot.querySelector('.compare-divider'),compareHandle=compareRoot&&compareRoot.querySelector('.compare-handle'),compareLeftLabel=compareRoot&&compareRoot.querySelector('[data-compare-label="left"]'),compareRightLabel=compareRoot&&compareRoot.querySelector('[data-compare-label="right"]');
var compareLeft=document.getElementById('compare-left'),compareRight=document.getElementById('compare-right'),compareStart=document.getElementById('compare-start'),compareSwap=document.getElementById('compare-swap'),compareStatus=document.getElementById('compare-status');
function compareLayerTitle(layer){return layer?layer.get('title')||layer.get('overlayId'):'';}
function syncCompareChoices(){
  if(!compareLeft||!compareRight)return;
  var leftValue=compareLeft.value,rightValue=compareRight.value,visible=overlayLayers.filter(function(layer){return layer.getVisible();});
  [compareLeft,compareRight].forEach(function(select){var value=select===compareLeft?leftValue:rightValue;select.textContent='';overlayLayers.forEach(function(layer){var option=document.createElement('option');option.value=layer.get('overlayId');option.textContent=compareLayerTitle(layer);select.append(option);});if(Array.from(select.options).some(function(option){return option.value===value;}))select.value=value;});
  if(!compareLeft.value&&overlayLayers.length)compareLeft.value=overlayLayers[0].get('overlayId');
  if(!compareRight.value&&overlayLayers.length)compareRight.value=overlayLayers.length>1?overlayLayers[1].get('overlayId'):overlayLayers[0].get('overlayId');
  if(visible.length>=2&&!leftValue)compareLeft.value=visible[0].get('overlayId');
  if(visible.length>=2&&!rightValue)compareRight.value=visible[1].get('overlayId');
  if(compareLeft.value===compareRight.value){var alternate=overlayLayers.find(function(layer){return layer.get('overlayId')!==compareLeft.value;});if(alternate)compareRight.value=alternate.get('overlayId');}
}
function setComparePosition(percent){
  if(!Number.isFinite(percent))return;compareState.position=Math.max(8,Math.min(92,percent));
  if(compareDivider)compareDivider.style.left=compareState.position+'%';
  if(compareHandle)compareHandle.setAttribute('aria-valuenow',String(Math.round(compareState.position)));map.render();
}
function clearCompareClips(){
  if(compareState.leftKeys){compareState.leftKeys.forEach(function(key){ol.Observable.unByKey(key);});}
  if(compareState.rightKeys){compareState.rightKeys.forEach(function(key){ol.Observable.unByKey(key);});}
  compareState.leftKeys=null;compareState.rightKeys=null;
}
function applyCompareClip(layer,side){
  var keys=[];
  keys.push(layer.on('prerender',function(event){var context=event.context;context.save();context.beginPath();if(side==='left')context.rect(0,0,context.canvas.width*(compareState.position/100),context.canvas.height);else context.rect(context.canvas.width*(compareState.position/100),0,context.canvas.width*(1-compareState.position/100),context.canvas.height);context.clip();}));
  keys.push(layer.on('postrender',function(event){event.context.restore();}));
  return keys;
}
function stopCompare(){
  if(!compareState.active)return;clearCompareClips();compareState.active=false;
  overlayLayers.forEach(function(layer,index){layer.setVisible(compareState.previous[index]||false);});
  if(compareRoot)compareRoot.hidden=true;if(compareStart){compareStart.setAttribute('aria-pressed','false');compareStart.textContent=t('compare-start');}
  renderGroups();syncCompareChoices();map.render();
}
function startCompare(){
  syncCompareChoices();var leftId=compareLeft&&compareLeft.value,rightId=compareRight&&compareRight.value;
  if(!leftId||!rightId||leftId===rightId){if(compareStatus)compareStatus.textContent=t('compare-require-two');return;}
  var left=overlayLayers.find(function(layer){return layer.get('overlayId')===leftId;}),right=overlayLayers.find(function(layer){return layer.get('overlayId')===rightId;});
  if(!left||!right)return;if(compareState.active)stopCompare();
  compareState.previous=overlayLayers.map(function(layer){return layer.getVisible();});compareState.left=left;compareState.right=right;compareState.active=true;
  overlayLayers.forEach(function(layer){layer.setVisible(layer===left||layer===right);});
  clearCompareClips();compareState.leftKeys=applyCompareClip(left,'left');compareState.rightKeys=applyCompareClip(right,'right');
  if(compareRoot)compareRoot.hidden=false;if(compareStart){compareStart.setAttribute('aria-pressed','true');compareStart.textContent=t('compare-exit');}
  if(compareLeftLabel)compareLeftLabel.textContent=compareLayerTitle(left);if(compareRightLabel)compareRightLabel.textContent=compareLayerTitle(right);if(compareStatus)compareStatus.textContent='';renderGroups();setComparePosition(compareState.position);map.render();
}
if(compareLeft&&compareRight&&compareStart&&compareSwap){
  syncCompareChoices();compareStart.addEventListener('click',function(){if(compareState.active)stopCompare();else startCompare();});
  compareSwap.addEventListener('click',function(){var left=compareLeft.value;compareLeft.value=compareRight.value;compareRight.value=left;if(compareState.active)startCompare();});
  compareLeft.addEventListener('change',syncCompareChoices);compareRight.addEventListener('change',syncCompareChoices);
  var compareToggle=document.getElementById('compare-toggle');if(compareToggle)compareToggle.addEventListener('click',function(){var panel=document.getElementById('compare-panel');if(!panel)return;panel.hidden=!panel.hidden;compareToggle.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)syncCompareChoices();});
}
if(compareHandle){
  compareHandle.addEventListener('keydown',function(event){if(event.key==='ArrowLeft'){event.preventDefault();setComparePosition(compareState.position-2);}else if(event.key==='ArrowRight'){event.preventDefault();setComparePosition(compareState.position+2);}});
  compareHandle.addEventListener('pointerdown',function(event){event.preventDefault();compareHandle.setPointerCapture(event.pointerId);});
  compareHandle.addEventListener('pointermove',function(event){if(!compareHandle.hasPointerCapture(event.pointerId)||!compareRoot)return;var rect=compareRoot.getBoundingClientRect();setComparePosition(((event.clientX-rect.left)/rect.width)*100);});
  compareHandle.addEventListener('pointerup',function(event){if(compareHandle.hasPointerCapture(event.pointerId))compareHandle.releasePointerCapture(event.pointerId);});
}

// Keep the curated catalogue available offline, then append newly published
// compatible layers by their unique WMTS identifiers.
var systemLayerIds=new Set();
groups.forEach(function(group){group.layers.forEach(function(row){systemLayerIds.add(row[0]);});});
var status = document.getElementById('catalogue-status');
var refresh = document.getElementById('refresh-layers');
function renderCatalogueStatus(){
  if(!catalogueSummary)return;
  if(catalogueSummary.key==='synced-layers'){
    status.textContent=t('synced-layers',{n:catalogueSummary.n,added:catalogueSummary.added?t('sync-added',{n:catalogueSummary.added}):'',removed:catalogueSummary.removed?t('sync-removed',{n:catalogueSummary.removed}):'',updated:catalogueSummary.updated?t('sync-updated',{n:catalogueSummary.updated}):''});
    return;
  }
  status.textContent=t(catalogueSummary.key,catalogueSummary);
}
function direct(node, name){ return Array.from(node.children).filter(function(c){return c.localName === name;}); }
function text(node, name){ var n = direct(node, name)[0]; return n ? n.textContent.trim() : ''; }
var elevationGroupName='DTM / DSM / VOM / INV';
function classify(title){
  if (/(?:^|[-_])(?:DTM|DSM|VOM|INV|INT)(?=[-_\d]|$)/i.test(title)) return elevationGroupName;
  if (/^(?:WebP|PNG)-HIST-/i.test(title)) return 'Historic Survey Maps';
  if (/^(?:WebP|PNG)-UrbanTown-/i.test(title)) return 'Urban Town Plans';
  if (/^(?:WebP|PNG)-DOP1000-/i.test(title)) return 'Aerial Photos (DOP1000)';
  if (/^(?:WebP|PNG)-(?:DOP5000|TDOP)-/i.test(title)) return 'Aerial Photos (DOP5000)';
  if (/^(?:WebP|PNG)-iB(?:1000|5000|10000|20000)(?:-|$)/i.test(title)) return 'iB Series';
  if (/^(?:WebP|PNG)-HP1C-/i.test(title)) return 'Topographic Series (HP1C)';
  if (/^(?:WebP|PNG)-(?:OLD600|T600-T1200)-/i.test(title)) return 'Cadastral Plans (OLD600 / T600 / T1200)';
  if (/^(?:WebP|PNG)-(?:City.of.Victoria|HM-Victoria|HH45)/i.test(title)) return 'Victoria & Early City Plans';
  return 'Other layers';
}
function friendlyTitle(title){
  var isPng=/^PNG-/i.test(title);
  var label=title.replace(/^(?:WebP|PNG)-/i, '').replace(/-Z\d+-Z\d+$/i, '')
    .replace(/^(?:HIST|UrbanTown)-/i, '').replace(/_/g, ' ').replace(/-+/g, ' ')
    .replace(/HongKong(?=(?:18|19|20)\d{2})/, 'Hong Kong ')
    .replace(/T600 T1200/, 'T600 / T1200')
    .replace(/\s+/g, ' ').trim();
  label=label.replace(/\s((?:18|19|20)\d{2})\s((?:18|19|20)\d{2})$/, ' ($1–$2)')
    .replace(/\s((?:18|19|20)\d{2}[A-Za-z]?)$/, ' ($1)');
  if(isPng)label+=' (PNG)';
  return label || title;
}
async function fetchWithTimeout(url, options, timeoutMs){
  options=options||{};timeoutMs=timeoutMs||30000;
  var controller=new AbortController(),timedOut=false,externalSignal=options.signal;
  var abortExternal=function(){controller.abort();};
  if(externalSignal){
    if(externalSignal.aborted)controller.abort();
    else externalSignal.addEventListener('abort',abortExternal,{once:true});
  }
  var timer=setTimeout(function(){timedOut=true;controller.abort();},timeoutMs);
  try {
    var requestOptions=Object.assign({},options,{signal:controller.signal});
    return await fetch(url,requestOptions);
  } catch (err) {
    if(timedOut)throw new Error('Request timed out after '+Math.round(timeoutMs/1000)+' seconds');
    throw err;
  } finally {
    clearTimeout(timer);
    if(externalSignal)externalSignal.removeEventListener('abort',abortExternal);
  }
}
async function refreshCatalogue(){
  refresh.disabled = true;
  catalogueSummary = {key:'checking-layers'};renderCatalogueStatus();
  try {
    var response = await fetchWithTimeout(WMTS_URL + '?SERVICE=WMTS&REQUEST=GetCapabilities', {cache:'no-store'}, 60000);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    var xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Invalid capabilities');
    var contents = Array.from(xml.getElementsByTagNameNS('*','Contents'))[0];
    if (!contents) throw new Error('Missing catalogue');
    var live = new Map();
    direct(contents,'Layer').forEach(function(entry){
      var id = text(entry,'Identifier'), title = text(entry,'Title');
      if (!id || !title || live.has(id)) return;
      var link = direct(entry,'TileMatrixSetLink').find(function(n){return text(n,'TileMatrixSet') === 'GoogleMapsCompatible';});
      if (!link || !direct(entry,'Format').some(function(n){return n.textContent.trim() === 'image/png';}) ||
          !direct(entry,'Style').some(function(n){return text(n,'Identifier') === 'default';})) return;
      var limits = direct(link,'TileMatrixSetLimits')[0];
      var levels = limits ? direct(limits,'TileMatrixLimits').map(function(n){return text(n,'TileMatrix');}).filter(function(z){return /^\d+$/.test(z);}).map(Number) : [];
      if (!levels.length) {
        var matrixSet = direct(contents,'TileMatrixSet').find(function(n){ return text(n,'Identifier') === 'GoogleMapsCompatible'; });
        levels = matrixSet ? direct(matrixSet,'TileMatrix').map(function(n){return text(n,'Identifier');}).filter(function(z){return /^\d+$/.test(z);}).map(Number) : [];
      }
      // Unsupported matrix identifiers are skipped rather than guessed.
      if (!levels.length) return;
      var minZ = Math.min.apply(null,levels), maxZ = Math.max.apply(null,levels);
      if (minZ < 0 || maxZ > 30) return;
      live.set(id,{title:title,minZ:minZ,maxZ:maxZ});
    });
    if (!live.size) throw new Error('No compatible layers found');
    var known = new Set(overlayLayers.map(function(l){return l.get('overlayId');})),added = 0,removed = 0,updated = 0;
    groups.forEach(function(group){
      group.layers=group.layers.filter(function(row){
        var current=live.get(row[0]),layer=row[5];
        if(!current){
          if(!systemLayerIds.has(row[0])){
            if(layer){map.removeLayer(layer);var index=overlayLayers.indexOf(layer);if(index>=0)overlayLayers.splice(index,1);}
            known.delete(row[0]);removed++;return false;
          }
          return true;
        }
        var label=friendlyTitle(current.title),rangeChanged=row[2]!==current.minZ||row[3]!==current.maxZ;
        if(row[1]!==label||rangeChanged)updated++;
        row[1]=label;row[2]=current.minZ;row[3]=current.maxZ;
        if(layer&&rangeChanged){
          var wasVisible=layer.getVisible(),wasOpacity=ownOpacityOf(layer),oldIndex=overlayLayers.indexOf(layer);
          map.removeLayer(layer);if(oldIndex>=0)overlayLayers.splice(oldIndex,1);
          layer=createOverlay(row);layer.set('ownOpacity',wasOpacity);applyOverlayOpacity(layer);layer.setVisible(wasVisible);
          if(oldIndex>=0){overlayLayers.pop();overlayLayers.splice(oldIndex,0,layer);syncOverlayZIndexes();}
          map.addLayer(layer);
        }else if(layer)layer.set('title',label);
        return true;
      });
    });
    var dtmRows=[];
    groups.forEach(function(group){
      if(group.name===elevationGroupName)return;
      group.layers=group.layers.filter(function(row){
        var current=live.get(row[0]);
        if(!current||classify(current.title)!==elevationGroupName)return true;
        dtmRows.push(row);return false;
      });
    });
    if(dtmRows.length){
      var dtmGroup=groups.find(function(group){return group.name===elevationGroupName;});
      if(!dtmGroup){dtmGroup={name:elevationGroupName,layers:[]};groups.push(dtmGroup);}
      dtmGroup.layers.push.apply(dtmGroup.layers,dtmRows);
    }
    live.forEach(function(info,id){
      if(known.has(id))return;
      var groupName=classify(info.title),group=groups.find(function(g){return g.name===groupName;});
      if(!group){group={name:groupName,layers:[]};groups.push(group);}
      var row=[id,friendlyTitle(info.title),info.minZ,info.maxZ,false];group.layers.push(row);map.addLayer(createOverlay(row));added++;
    });
    groups=groups.filter(function(group){return group.layers.length;});
    renderGroups();
    notifyOverlayCatalogueChange();
    catalogueSummary={key:'synced-layers',n:live.size,added:added,removed:removed,updated:updated};
    renderCatalogueStatus();
  } catch (err) {
    catalogueSummary={key:'catalogue-failed'};renderCatalogueStatus();
    console.warn('WMTS catalogue refresh failed:', err);
  } finally { refresh.disabled = false; }
}
refresh.addEventListener('click', refreshCatalogue);
refreshCatalogue();

// ---------- Opacity ----------
var opSlider = document.getElementById('opacity');
var opVal = document.getElementById('opacity-val');
opSlider.addEventListener('input', function(){
  opVal.textContent = opSlider.value + '%';
  overlayLayers.forEach(applyOverlayOpacity);
});
document.getElementById('overlays-off').addEventListener('click',function(){
  groups.forEach(function(group){group.layers.forEach(function(row){row[5].setVisible(false);});});
  renderGroups();
});

onLanguageChange(function(){
  renderBasemaps();renderGroups();renderCatalogueStatus();
});

export { map, hk80ToMap, direct, fetchWithTimeout, mapToHk80, baseLayers, overlayLayers, renderGroups,
  setLandsdLabelMode, activeLandsdLabelMode, syncLandsdLabels, onOverlayCatalogueChange, groups };
