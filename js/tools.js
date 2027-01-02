import { t, onLanguageChange } from './i18n.js';
import { map, hk80ToMap, fetchWithTimeout, baseLayers, overlayLayers, renderGroups,
  setLandsdLabelMode, activeLandsdLabelMode, syncLandsdLabels, onOverlayCatalogueChange } from './map.js';
import { coordinateDirection } from './coordinates.js';

var measureState={key:'measure-prompt'},mapStatusState=null,locateFailed=false,placeSearchSeq=0;

// ---------- Search, measure, locate, bookmarks and share ----------
var mapViewport=map.getViewport();
['map-search','location-status','map-tools','measure-panel','bookmark-panel','search-results'].forEach(function(id){mapViewport.append(document.getElementById(id));});
var toolSearch=document.getElementById('map-search'),searchInput=document.getElementById('map-search-input'),searchResults=document.getElementById('search-results'),searchMessage=document.getElementById('search-message'),searchResultList=document.getElementById('search-result-list');
function closeOtherPanels(exceptId){
  if(exceptId!=='measure-panel'){document.getElementById('measure-panel').hidden=true;stopMeasure();}
  if(exceptId!=='bookmark-panel'){document.getElementById('bookmark-panel').hidden=true;document.getElementById('tool-bookmarks').setAttribute('aria-pressed','false');}
  if(exceptId!=='search-results')searchResults.hidden=true;
}
function setMapStatus(message,key,vars){closeOtherPanels('search-results');searchResults.hidden=false;searchResultList.textContent='';mapStatusState=key?{key:key,vars:vars||null}:null;searchMessage.textContent=message;}
function flyTo(coordinate,zoom,label){
  map.getView().animate({center:coordinate,zoom:Math.max(map.getView().getMinZoom(),zoom||Math.max(map.getView().getZoom(),15)),duration:500});
  if(label)setMapStatus(label);
}
function coordinateCandidate(value){
  var input=value.trim().toUpperCase().replace(/[;,]+/g,' '),compact=input.replace(/[\s-]/g,'');
  if(HKCoords.isHkgCode(compact))return hk80ToMap(HKCoords.decodeHkgCode(compact));
  try{var mgrsPoint=mgrs.toPoint(compact);if(Array.isArray(mgrsPoint))return ol.proj.fromLonLat(mgrsPoint);}catch(err){}
  var numbers=input.match(/[+-]?\d+(?:\.\d+)?/g);
  if(numbers&&numbers.length>=2){
    var first=Number(numbers[0]),second=Number(numbers[1]);
    var isHk=first>=700000&&second>=700000;
    var latlon=(!isHk&&Math.abs(first)<=90&&Math.abs(second)<=180)?[second,first]:(!isHk&&Math.abs(first)<=180&&Math.abs(second)<=90)?[first,second]:null;
    if(isHk){var northFirst=/\bN\s*[+-]?\d+(?:\.\d+)?.*\bE\s*[+-]?\d+(?:\.\d+)?/i.test(input);return hk80ToMap(northFirst?[second,first]:[first,second]);}
    if(latlon)return ol.proj.fromLonLat(latlon);
  }
  return null;
}
function addSearchResult(label,coordinate,detail){
  var row=document.createElement('div');row.className='bookmark-row';
  var button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',function(){flyTo(coordinate,16,label);searchResults.hidden=true;});
  row.append(button);if(detail){var hint=document.createElement('span');hint.className='badge';hint.textContent=detail;row.append(hint);}searchResultList.append(row);
}
toolSearch.addEventListener('submit',async function(event){
  event.preventDefault();var query=searchInput.value.trim();if(!query)return;
  var seq=++placeSearchSeq;
  if(HKCoords.isHkgCode(query)){
    var hk80=HKCoords.decodeHkgCode(query),code=HKCoords.normalizeHkgCode(query),wgs=HKCoords.hk80ToWgs84(hk80),hkll=HKCoords.hk80ToGeographic(hk80);
    var hk80Text='E '+Number(hk80[0].toFixed(1))+' · N '+Number(hk80[1].toFixed(1));
    searchInput.value=hk80Text;
    flyTo(hk80ToMap(hk80),16,t('hkg-located',{code:code,hk80:hk80Text,wgs:coordinateDirection(wgs[1],'N','S')+', '+coordinateDirection(wgs[0],'E','W'),hkll:coordinateDirection(hkll[1],'N','S')+', '+coordinateDirection(hkll[0],'E','W')}));
    return;
  }
  var coordinate=coordinateCandidate(query);
  if(coordinate){flyTo(coordinate,16,t('coordinate-located',{query:query}));return;}
  closeOtherPanels('search-results');
  searchResults.hidden=false;searchMessage.textContent=t('searching-osm');searchResultList.textContent='';mapStatusState={key:'searching-osm'};
  try{
    var url=new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format','jsonv2');url.searchParams.set('q',query);url.searchParams.set('viewbox','113.75,22.6,114.55,22.1');url.searchParams.set('bounded','1');url.searchParams.set('limit','5');url.searchParams.set('addressdetails','1');
    var response=await fetchWithTimeout(url.toString(),{headers:{Accept:'application/json'}},20000);if(!response.ok)throw new Error('HTTP '+response.status);
    var places=await response.json();if(seq!==placeSearchSeq)return;
    mapStatusState={key:places.length?'osm-results':'no-place'};searchMessage.textContent=t(mapStatusState.key);
    places.forEach(function(place){addSearchResult(place.display_name,ol.proj.fromLonLat([Number(place.lon),Number(place.lat)]),place.type);});
  }catch(err){if(seq!==placeSearchSeq)return;mapStatusState={key:'search-unavailable'};searchMessage.textContent=t('search-unavailable');console.warn('Place search:',err);}
});

var geolocation=new ol.Geolocation({projection:map.getView().getProjection(),tracking:false,trackingOptions:{enableHighAccuracy:true,maximumAge:10000,timeout:10000}}),accuracyFeature=new ol.Feature();
accuracyFeature.setStyle(new ol.style.Style({fill:new ol.style.Fill({color:'rgba(39,131,222,.12)'}),stroke:new ol.style.Stroke({color:'rgba(39,131,222,.65)',width:1.5})}));
var locationMarker=document.createElement('div');locationMarker.className='location-marker';
var locationOverlay=new ol.Overlay({element:locationMarker,positioning:'center-center',stopEvent:false});
map.addOverlay(locationOverlay);
function updateLocationStatus(){
  var status=document.getElementById('location-status'),text=document.getElementById('location-status-text'),show=document.getElementById('location-show');
  var tracking=geolocation.getTracking(),position=geolocation.getPosition(),size=map.getSize();
  status.hidden=!tracking;locationOverlay.setPosition(tracking&&position?position:undefined);
  if(!tracking){show.hidden=true;return;}
  if(!position){text.textContent=t('locate-waiting');show.hidden=true;return;}
  var pixel=map.getPixelFromCoordinate(position);
  var onMap=!!(pixel&&size&&pixel[0]>=12&&pixel[1]>=12&&pixel[0]<=size[0]-12&&pixel[1]<=size[1]-12);
  var metres=geolocation.getAccuracy(),accuracy=Number.isFinite(metres)?t('accuracy-metres',{n:Math.max(1,Math.round(metres))}):'';
  text.textContent=t(onMap?'locate-on-map':'locate-off-map',{accuracy:accuracy});show.hidden=onMap;
}
geolocation.on('change:position',updateLocationStatus);
geolocation.on('change:accuracyGeometry',function(){accuracyFeature.setGeometry(geolocation.getAccuracyGeometry()||null);updateLocationStatus();});
map.on('moveend',updateLocationStatus);
function refreshLocateTitle(){
  var button=document.getElementById('tool-locate'),tracking=geolocation.getTracking();
  button.title=locateFailed?t('locate-failed'):tracking?t('locate-showing'):t('locate-my');
  button.setAttribute('aria-label',t('locate-my'));
  updateLocationStatus();
}
geolocation.on('error',function(){
  var button=document.getElementById('tool-locate');
  locateFailed=true;button.title=t('locate-failed');button.setAttribute('aria-pressed','false');geolocation.setTracking(false);updateLocationStatus();
});
var locationLayer=new ol.layer.Vector({source:new ol.source.Vector({features:[accuracyFeature]}),zIndex:3000});
map.addLayer(locationLayer);locationLayer.set('toolLayer',true);
document.getElementById('location-show').addEventListener('click',function(){
  var position=geolocation.getPosition();if(!position)return;
  map.getView().animate({center:position,zoom:Math.max(map.getView().getZoom(),16),duration:500});
});
document.getElementById('tool-locate').addEventListener('click',function(){
  var tracking=!geolocation.getTracking();
  locateFailed=false;geolocation.setTracking(tracking);this.setAttribute('aria-pressed',String(tracking));
  this.title=tracking?t('locate-showing'):t('locate-my');
  if(!tracking)accuracyFeature.setGeometry(null);
  updateLocationStatus();
});

var measureSource=new ol.source.Vector(),measureLayer=new ol.layer.Vector({source:measureSource,style:new ol.style.Style({stroke:new ol.style.Stroke({color:'#BD171C',width:3}),fill:new ol.style.Fill({color:'rgba(189,23,28,.14)'}),image:new ol.style.Circle({radius:5,fill:new ol.style.Fill({color:'#fff'}),stroke:new ol.style.Stroke({color:'#BD171C',width:2})})}),zIndex:3001});
map.addLayer(measureLayer);measureLayer.set('toolLayer',true);var measureInteraction=null,measurePanel=document.getElementById('measure-panel'),measureChangeKey=null;
function formatDistance(metres){return metres>=1000?(metres/1000).toFixed(2)+' km':Math.round(metres)+' m';}
function updateMeasureReadout(type,geometry){
  var projection=map.getView().getProjection();
  var raw=type==='LineString'?ol.sphere.getLength(geometry,{projection:projection}):ol.sphere.getArea(geometry,{projection:projection});
  var value=type==='LineString'?formatDistance(raw):(raw>=1000000?(raw/1000000).toFixed(3)+' km²':Math.round(raw).toLocaleString()+' m²');
  measureState={key:type==='LineString'?'distance-result':'area-result',vars:{value:value}};
  document.getElementById('measure-result').textContent=t(measureState.key,measureState.vars);
}
function stopMeasure(){
  if(measureChangeKey){ol.Observable.unByKey(measureChangeKey);measureChangeKey=null;}
  if(measureInteraction){map.removeInteraction(measureInteraction);measureInteraction=null;}
  map.set('measuring',false);
  document.getElementById('tool-measure').setAttribute('aria-pressed','false');
}
function startMeasure(type){
  stopMeasure();measureSource.clear();measureInteraction=new ol.interaction.Draw({source:measureSource,type:type,style:measureLayer.getStyle()});map.addInteraction(measureInteraction);
  map.set('measuring',true);document.getElementById('tool-measure').setAttribute('aria-pressed','true');
  measureInteraction.on('drawstart',function(event){
    var geometry=event.feature.getGeometry();
    measureChangeKey=geometry.on('change',function(){updateMeasureReadout(type,geometry);});
  });
  measureInteraction.on('drawend',function(event){
    updateMeasureReadout(type,event.feature.getGeometry());stopMeasure();
  });
}
document.getElementById('tool-measure').addEventListener('click',function(){
  var opening=measurePanel.hidden;
  if(opening)closeOtherPanels('measure-panel');
  measurePanel.hidden=!opening;
  if(!opening)stopMeasure();
});
document.querySelectorAll('[data-measure]').forEach(function(button){button.addEventListener('click',function(){startMeasure(button.dataset.measure);measureState={key:'measure-draw'};document.getElementById('measure-result').textContent=t('measure-draw');});});
document.getElementById('measure-clear').addEventListener('click',function(){measureSource.clear();stopMeasure();measureState={key:'measure-prompt'};document.getElementById('measure-result').textContent=t('measure-prompt');});

function activeBaseId(){var layer=baseLayers.find(function(item){return item.getVisible();});return layer?layer.get('baseId'):'none';}
function mapState(){
  var centre=ol.proj.toLonLat(map.getView().getCenter());
  return {center:[centre[0],centre[1]],zoom:map.getView().getZoom(),base:activeBaseId(),labels:activeLandsdLabelMode(),overlays:overlayLayers.filter(function(layer){return layer.getVisible();}).map(function(layer){return layer.get('overlayId');})};
}
function applyMapState(state){
  if(!state||!Array.isArray(state.center)||!state.center.every(Number.isFinite))return;
  var baseId=state.base||'landsd';baseLayers.forEach(function(layer){layer.setVisible(layer.get('baseId')===baseId);});
  document.querySelectorAll('#basemaps input[data-base-id]').forEach(function(input){input.checked=input.dataset.baseId===baseId;});
  setLandsdLabelMode(state.labels);syncLandsdLabels();
  overlayLayers.forEach(function(layer){layer.setVisible(Array.isArray(state.overlays)&&state.overlays.includes(layer.get('overlayId')));});
  map.getView().setCenter(ol.proj.fromLonLat(state.center));if(Number.isFinite(state.zoom))map.getView().setZoom(state.zoom);
  renderGroups();
}
function stateUrl(){
  var state=mapState(),url=new URL(location.href);url.hash='';url.searchParams.set('c',state.center.map(function(value){return value.toFixed(6);}).join(','));url.searchParams.set('z',state.zoom.toFixed(2));url.searchParams.set('b',state.base);url.searchParams.set('ml',state.labels);url.searchParams.set('l',state.overlays.join('.'));url.searchParams.delete('cmp');return url;
}
async function copyShareLink(){
  var url=stateUrl().toString();try{await navigator.clipboard.writeText(url);setMapStatus(t('share-copied'),'share-copied');}catch(err){searchInput.value=url;searchInput.select();setMapStatus(t('share-manual'),'share-manual');}
}
document.getElementById('tool-share').addEventListener('click',copyShareLink);
function restoreUrlState(){
  var params=new URL(location.href).searchParams,centre=(params.get('c')||'').split(',').map(Number);
  if(centre.length===2&&centre.every(Number.isFinite)){
    var state={center:centre,zoom:Number(params.get('z')),base:params.get('b'),labels:params.get('ml'),overlays:(params.get('l')||'').split('.').filter(Boolean)};
    applyMapState(state);
    var pendingOverlays=new Set(state.overlays.filter(function(id){return !overlayLayers.some(function(layer){return layer.get('overlayId')===id;});}));
    if(pendingOverlays.size){
      var unsubscribe=onOverlayCatalogueChange(function(){
        overlayLayers.forEach(function(layer){if(pendingOverlays.delete(layer.get('overlayId')))layer.setVisible(true);});
        renderGroups();
        if(!pendingOverlays.size)unsubscribe();
      });
    }
  }
}
restoreUrlState();

var bookmarkPanel=document.getElementById('bookmark-panel'),bookmarkList=document.getElementById('bookmark-list'),bookmarkMessage=document.getElementById('bookmark-message'),BOOKMARK_KEY='hkgeotiles-bookmarks-v1';
function readBookmarks(){try{return JSON.parse(localStorage.getItem(BOOKMARK_KEY)||'[]').filter(function(item){return item&&item.state;});}catch(err){return [];}}
function writeBookmarks(items){try{localStorage.setItem(BOOKMARK_KEY,JSON.stringify(items));return true;}catch(err){bookmarkMessage.textContent=t('storage-unavailable');return false;}}
function renderBookmarks(){var bookmarks=readBookmarks();bookmarkList.textContent='';if(!bookmarks.length)bookmarkMessage.textContent=t('no-bookmarks');else bookmarkMessage.textContent='';bookmarks.forEach(function(bookmark,index){var row=document.createElement('div');row.className='bookmark-row';var load=document.createElement('button');load.type='button';load.textContent=bookmark.name;load.addEventListener('click',function(){applyMapState(bookmark.state);bookmarkPanel.hidden=true;});var remove=document.createElement('button');remove.type='button';remove.className='bookmark-delete';remove.textContent='×';remove.title=t('delete-bookmark');remove.setAttribute('aria-label',t('delete-named',{name:bookmark.name}));remove.addEventListener('click',function(){var items=readBookmarks();items.splice(index,1);if(writeBookmarks(items))renderBookmarks();});row.append(load,remove);bookmarkList.append(row);});}
document.getElementById('tool-bookmarks').addEventListener('click',function(){
  var opening=bookmarkPanel.hidden;
  if(opening)closeOtherPanels('bookmark-panel');
  bookmarkPanel.hidden=!opening;
  document.getElementById('tool-bookmarks').setAttribute('aria-pressed',String(opening));
  if(opening)renderBookmarks();
});
function saveCurrentBookmark(){var items=readBookmarks(),state=mapState(),input=document.getElementById('bookmark-name'),name=(input.value.trim()||t('map-view',{n:items.length+1})).slice(0,80);items.unshift({name:name,state:state,created:Date.now()});if(writeBookmarks(items)){input.value='';renderBookmarks();}}
document.getElementById('bookmark-save').addEventListener('click',saveCurrentBookmark);
document.getElementById('bookmark-name').addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();saveCurrentBookmark();}});
document.querySelectorAll('[data-close-panel]').forEach(function(button){button.addEventListener('click',function(){var panel=document.getElementById(button.dataset.closePanel);panel.hidden=true;if(button.dataset.closePanel==='bookmark-panel')document.getElementById('tool-bookmarks').setAttribute('aria-pressed','false');if(button.dataset.closePanel==='measure-panel')stopMeasure();});});
renderBookmarks();

onLanguageChange(function(){
  renderBookmarks();
  refreshLocateTitle();
  document.getElementById('measure-result').textContent=t(measureState.key,measureState.vars);
  if(mapStatusState)searchMessage.textContent=t(mapStatusState.key,mapStatusState.vars);
});
