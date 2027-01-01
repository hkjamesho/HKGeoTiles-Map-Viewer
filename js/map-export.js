import { t, onLanguageChange } from './i18n.js';
import { map, baseLayers, groups, activeLandsdLabelMode, syncLandsdLabels, renderGroups } from './map.js';
import { createStandaloneMapHtml } from './map-export-document.js?v=1.7.2';
import { selectedHkGeoTilesWfsForExport } from './csdi.js?v=1.7.2';
import { localGeojsonForExport } from './local-geojson.js?v=1.6.7';

var baseHost=document.getElementById('map-export-basemaps');
var overlayHost=document.getElementById('map-export-overlays');
var exportStatus=document.getElementById('map-export-status');
var overlayChoices=new Map(),watchedOverlays=new WeakSet(),watchedBases=new WeakSet();

function baseName(id){return t({'landsd':'LandsD Basemap','landsd-img':'LandsD Imagery','esri-topo':'Esri World Topo','esri':'Esri World Imagery','none':'None (overlays only)'}[id]||id);}
function selectedBaseId(){var selected=baseLayers.find(function(layer){return layer.getVisible();});return selected?selected.get('baseId'):'none';}
function renderBaseChoices(){
  var selected=selectedBaseId();baseHost.textContent='';
  baseLayers.forEach(function(layer){
    var id=layer.get('baseId'),label=document.createElement('label');label.className='row';
    if(!watchedBases.has(layer)){watchedBases.add(layer);layer.on('change:visible',function(){if(layer.getVisible())renderBaseChoices();});}
    var input=document.createElement('input');input.type='radio';input.name='map-export-base';input.value=id;input.checked=id===selected;input.setAttribute('aria-label',baseName(id));
    var text=document.createElement('span');text.textContent=baseName(id);label.append(input,text);baseHost.append(label);
    input.addEventListener('change',function(){
      if(!input.checked)return;
      baseLayers.forEach(function(candidate){candidate.setVisible(candidate.get('baseId')===id);});
      var sidebarChoice=Array.from(document.querySelectorAll('#basemaps input[data-base-id]')).find(function(candidate){return candidate.dataset.baseId===id;});
      if(sidebarChoice)sidebarChoice.checked=true;
      syncLandsdLabels();map.render();
    });
  });
}
function renderOverlayChoices(){
  var openGroups=new Set(Array.from(overlayHost.querySelectorAll('details[open]')).map(function(details){return details.dataset.group;}));
  overlayHost.textContent='';overlayChoices.clear();
  groups.forEach(function(group){
    var details=document.createElement('details');details.dataset.group=group.name;details.open=openGroups.has(group.name);
    var summary=document.createElement('summary');summary.textContent=t(group.name);details.append(summary);
    var list=document.createElement('div');list.className='export-overlay-list';
    group.layers.forEach(function(row){
      var layer=row[5];if(!layer)return;
      if(!watchedOverlays.has(layer)){watchedOverlays.add(layer);layer.on('change:visible',function(){var choice=overlayChoices.get(row[0]);if(choice)choice.input.checked=layer.getVisible();});}
      var label=document.createElement('label');label.className='row';
      var input=document.createElement('input');input.type='checkbox';input.checked=layer.getVisible();input.dataset.overlayId=row[0];
      var text=document.createElement('span');text.textContent=t(row[1]);label.append(input,text);list.append(label);
      overlayChoices.set(row[0],{input:input,layer:layer});
      input.addEventListener('change',function(){layer.setVisible(input.checked);renderGroups();map.render();});
    });
    details.append(list);overlayHost.append(details);
  });
}
function setAllOverlays(visible){overlayChoices.forEach(function(choice){choice.input.checked=visible;choice.layer.setVisible(visible);});renderGroups();map.render();}
document.getElementById('map-export-all').addEventListener('click',function(){setAllOverlays(true);});
document.getElementById('map-export-none').addEventListener('click',function(){setAllOverlays(false);});
function exportConfig(){
  var center=ol.proj.toLonLat(map.getView().getCenter());
  return {
    title:'HK GeoTiles Map Export',center:center,zoom:map.getView().getZoom(),
    selectedBase:selectedBaseId(),labels:activeLandsdLabelMode(),
    bases:baseLayers.map(function(layer){
      var source=layer.getSource(),url=source?(source.getUrls&&source.getUrls()?source.getUrls()[0]:source.getUrl()):null,id=layer.get('baseId');
      return {id:id,name:baseName(id),url:url,maxZoom:id.indexOf('esri')===0?19:20};
    }),
    groups:groups.map(function(group){return {name:group.name,layers:group.layers.filter(function(row){return !!row[5]&&row[5].getVisible();}).map(function(row){return {id:row[0],title:row[1],minZoom:row[2],maxZoom:row[3],opacity:row[5].getOpacity(),visible:true};})};}).filter(function(group){return group.layers.length;})
  };
}
async function downloadExport(){
  var button=document.getElementById('map-export-download');button.disabled=true;
  try{
    var config=exportConfig();
    if(!config){exportStatus.textContent=t('export-no-base');return;}
    config.wfs=await selectedHkGeoTilesWfsForExport();config.localGeojson=localGeojsonForExport();
    var blob=new Blob([createStandaloneMapHtml(config)],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='hkgeotiles-map.html';document.body.append(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);
    exportStatus.textContent=t('export-done');
  }catch(error){exportStatus.textContent='Export failed: '+error.message;}
  finally{button.disabled=false;}
}
document.getElementById('map-export-download').addEventListener('click',downloadExport);
renderBaseChoices();renderOverlayChoices();
document.querySelectorAll('[data-panel="export"]').forEach(function(button){button.addEventListener('click',function(){renderBaseChoices();renderOverlayChoices();});});
onLanguageChange(function(){renderBaseChoices();renderOverlayChoices();});
map.on('moveend',function(){exportStatus.textContent='';});
