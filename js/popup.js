import { t, onLanguageChange } from './i18n.js';
import { map } from './map.js';
import { borderLayer } from './grids.js';

// ---------- Feature-information popup ----------
var popup=document.getElementById('feature-popup'),popupContent=document.getElementById('feature-popup-content');
var popupOverlay=new ol.Overlay({element:popup,positioning:'bottom-center',offset:[0,-8],stopEvent:true,autoPan:{animation:{duration:200}}});map.addOverlay(popupOverlay);
function closePopup(){popup.hidden=true;popupOverlay.setPosition(undefined);}
document.getElementById('feature-popup-close').addEventListener('click',closePopup);
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!popup.hidden)closePopup();});
var URL_PATTERN=/https:\/\/[^\s<>"']+/g;
var INTERNAL_POPUP_KEYS=new Set(['geometry','csdiPageStart','csdiFeatureIndex','csdiDensity','csdiWfsLabel','csdiResolveFeature','csdiOverviewQuery']);
// Linkify URLs in attribute text without using innerHTML, keeping values safe.
function appendPopupValue(value,text){
  URL_PATTERN.lastIndex=0;var match,last=0,linked=false;
  while((match=URL_PATTERN.exec(text))){
    var raw=match[0].replace(/[.,;:!?)\]]+$/,''),trail=match[0].slice(raw.length),href=null;
    try{var parsed=new URL(raw);if(parsed.protocol==='https:')href=parsed.toString();}catch(e){}
    if(!href)continue;
    if(match.index>last)value.append(document.createTextNode(text.slice(last,match.index)));
    var a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=raw;
    value.append(a);if(trail)value.append(document.createTextNode(trail));
    last=match.index+match[0].length;linked=true;
  }
  if(!linked){value.textContent=text;return;}
  if(last<text.length)value.append(document.createTextNode(text.slice(last)));
}
function addPopupAttributes(title,properties){
  var section=document.createElement('section'),head=document.createElement('h4');head.textContent=title;section.append(head);
  var dl=document.createElement('dl');var n=0;
  Object.keys(properties||{}).forEach(function(k){var v=properties[k];if(INTERNAL_POPUP_KEYS.has(k)||v===null||v===undefined||typeof v==='function')return;
    var key=document.createElement('dt'),value=document.createElement('dd');key.textContent=k;
    var text;try{text=typeof v==='object'?JSON.stringify(v):String(v);}catch(e){text='[unavailable]';}
    if(text.length>2000)text=text.slice(0,2000)+'…';
    appendPopupValue(value,text);dl.append(key,value);n++;});
  if(n)section.append(dl);else{var p=document.createElement('p');p.textContent=t('no-attributes');section.append(p);}popupContent.append(section);
}
function addPopupClusterNote(title,count){
  var section=document.createElement('section'),head=document.createElement('h4');head.textContent=title;section.append(head);
  var p=document.createElement('p');p.textContent=t('cluster-note',{count:count.toLocaleString()});section.append(p);popupContent.append(section);
}
map.on('singleclick',function(evt){
  if(map.get('measuring'))return;
  popupContent.textContent='';var hits=0,hitLimit=false;
  map.forEachFeatureAtPixel(evt.pixel,function(feature,layer){
    if(layer===borderLayer){
      if(feature.get('feature_type')!=='marker')return;
      var section=document.createElement('section'),heading=document.createElement('h4');
      heading.textContent=t('boundary-point',{n:feature.get('point_no')});section.append(heading);
      var description=feature.get('description');
      var details=[feature.get('latitude_dms')+' · '+feature.get('longitude_dms')+' (WGS84)',t('boundary-note')];
      if(description&&!/^北緯[\d.°′″]+、東經[\d.°′″]+$/.test(description))details.unshift(description);
      details.forEach(function(value){
        var paragraph=document.createElement('p');paragraph.textContent=value;section.append(paragraph);
      });
      popupContent.append(section);hits++;return;
    }
    if(!layer||!layer.get('csdiWfsLabel'))return;
    if(hits>=10){hitLimit=true;return true;}
    var members=feature.get('features');
    if(members&&members.length>1)addPopupClusterNote(layer.get('csdiWfsLabel'),members.length);
    else {
      var target=members?members[0]:feature,density=target.get('csdiDensity'),resolver=layer.get('csdiResolveFeature');
      if(density)addPopupClusterNote(layer.get('csdiWfsLabel'),density);
      else if(resolver&&target.get('csdiPageStart')!=null){
        var placeholder=document.createElement('section'),head=document.createElement('h4'),note=document.createElement('p');
        head.textContent=layer.get('csdiWfsLabel');note.textContent=t('loading-feature');placeholder.append(head,note);popupContent.append(placeholder);
        resolver(target).then(function(props){if(!placeholder.isConnected)return;placeholder.remove();addPopupAttributes(layer.get('csdiWfsLabel'),props);}).catch(function(){if(placeholder.isConnected)note.textContent=t('unavailable');});
      }else addPopupAttributes(layer.get('csdiWfsLabel'),target.getProperties());
    }
    hits++;
  },{hitTolerance:6,layerFilter:function(layer){return layer===borderLayer||!!layer.get('csdiWfsLabel');}});
  var resolution=map.getView().getResolution();
  map.getLayers().forEach(function(layer){
    if(hits>=10||!layer.getVisible())return;
    var query=layer.get('csdiOverviewQuery');if(!query)return;
    var found=query(evt.coordinate,resolution);if(!found)return;
    var label=layer.get('csdiWfsLabel');
    if(!found.load){addPopupClusterNote(label,found.count);hits++;return;}
    var placeholder=document.createElement('section'),head=document.createElement('h4'),note=document.createElement('p');
    head.textContent=label;note.textContent=t('loading-feature');placeholder.append(head,note);popupContent.append(placeholder);hits++;
    found.load().then(function(list){
      if(!placeholder.isConnected)return;
      placeholder.remove();
      list.forEach(function(props){addPopupAttributes(label,props);});
    }).catch(function(){if(placeholder.isConnected)note.textContent=t('unavailable');});
  });
  if(hitLimit){var more=document.createElement('p');more.textContent=t('more-features');popupContent.append(more);}
  if(!hits){closePopup();return;}
  popup.hidden=false;popupOverlay.setPosition(evt.coordinate);
  popupOverlay.panIntoView();
});

onLanguageChange(function(){
  closePopup();
});
