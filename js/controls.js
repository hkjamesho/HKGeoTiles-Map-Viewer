import { t, onLanguageChange } from './i18n.js';
import { map } from './map.js';
import { gridLayer } from './grids.js';
import { updateCentreCoordinates } from './coordinates.js';

// ---------- Interface theme ----------
var themeButtons=Array.from(document.querySelectorAll('[data-theme-choice]')),THEME_KEY='hkgeotiles-theme';
function setTheme(theme,persist){
  theme=theme==='dark'?'dark':'light';document.documentElement.dataset.theme=theme;
  gridLayer.changed();
  themeButtons.forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.themeChoice===theme));});
  if(persist){try{localStorage.setItem(THEME_KEY,theme);}catch(err){}}
}
themeButtons.forEach(function(button){button.addEventListener('click',function(){setTheme(button.dataset.themeChoice,true);});});
var savedTheme=null;try{savedTheme=localStorage.getItem(THEME_KEY);}catch(err){}
setTheme(savedTheme||(window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),false);

function listenMedia(query,handler){
  if(query.addEventListener)query.addEventListener('change',handler);
  else if(query.addListener)query.addListener(handler);
}
function closeHelpDialog(){
  if(helpDialog.close)helpDialog.close();
  else helpDialog.removeAttribute('open');
  helpButton.setAttribute('aria-expanded','false');
}
var helpButton=document.getElementById('tool-map-help'),helpDialog=document.getElementById('map-help-dialog'),helpCloseButton=helpDialog.querySelector('.map-help-close');
helpButton.addEventListener('click',function(){
  closeMobilePanel();
  if(helpDialog.showModal)helpDialog.showModal();else helpDialog.setAttribute('open','');
  helpButton.setAttribute('aria-expanded','true');
});
helpCloseButton.addEventListener('click',closeHelpDialog);
helpDialog.addEventListener('click',function(e){if(e.target===helpDialog)closeHelpDialog();});
helpDialog.addEventListener('close',function(){helpButton.setAttribute('aria-expanded','false');});

// ---------- Desktop/tablet sidebar collapse ----------
var panelToggle=document.getElementById('panel-toggle'),layerPanel=document.getElementById('panel'),desktopMedia=window.matchMedia('(min-width:761px)'),SIDEBAR_KEY='hkgeotiles-sidebar-collapsed';
function setSidebarCollapsed(collapsed,persist){
  if(!desktopMedia.matches)collapsed=false;
  document.body.classList.toggle('sidebar-collapsed',collapsed);
  panelToggle.textContent=collapsed?'›':'‹';panelToggle.setAttribute('aria-expanded',String(!collapsed));
  var label=collapsed?t('expand-panel'):t('collapse-panel');panelToggle.setAttribute('aria-label',label);panelToggle.title=label;
  layerPanel.inert=collapsed;layerPanel.setAttribute('aria-hidden',String(collapsed));
  requestAnimationFrame(function(){map.updateSize();updateCentreCoordinates();});
  if(persist){try{localStorage.setItem(SIDEBAR_KEY,collapsed?'1':'0');}catch(err){}}
  syncLayerPanelControls();
}
panelToggle.addEventListener('click',function(){setSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'),true);});
layerPanel.addEventListener('transitionend',function(event){if(event.propertyName==='width')map.updateSize();});
function syncSidebarForViewport(){
  var collapsed=false;try{collapsed=desktopMedia.matches&&localStorage.getItem(SIDEBAR_KEY)==='1';}catch(err){}
  setSidebarCollapsed(collapsed,false);
}
listenMedia(desktopMedia,syncSidebarForViewport);syncSidebarForViewport();

var mapLegend=document.getElementById('map-legend'),compactMapMedia=window.matchMedia('(max-width:1100px)');
function syncLegendForViewport(){mapLegend.open=!compactMapMedia.matches;}
listenMedia(compactMapMedia,syncLegendForViewport);syncLegendForViewport();

var controlsToggle=document.getElementById('tool-search-toggle');
var zoomLevelElement=document.getElementById('map-zoom-level');
function attachZoomLevel(){
  var zoomControl=document.querySelector('#map .ol-zoom'),zoomOut=zoomControl&&zoomControl.querySelector('.ol-zoom-out');
  if(zoomOut&&zoomLevelElement.parentElement!==zoomControl)zoomOut.before(zoomLevelElement);
}
function updateZoomLevel(){
  var zoom=map.getView().getZoom();if(!Number.isFinite(zoom))return;
  var level=(Math.round(zoom*10)/10).toFixed(zoom%1?1:0);
  zoomLevelElement.textContent='Z '+level;zoomLevelElement.title=t('zoom-level',{level:level});zoomLevelElement.setAttribute('aria-label',zoomLevelElement.title);
}
attachZoomLevel();requestAnimationFrame(attachZoomLevel);
map.getView().on('change:resolution',updateZoomLevel);updateZoomLevel();onLanguageChange(updateZoomLevel);
function setMapControlsVisible(visible){
  document.body.classList.toggle('map-controls-hidden',!visible);controlsToggle.setAttribute('aria-expanded',String(visible));controlsToggle.setAttribute('aria-pressed',String(visible));
  var key=visible?'hide-map-controls':'show-map-controls';controlsToggle.title=t(key);controlsToggle.setAttribute('aria-label',controlsToggle.title);controlsToggle.dataset.i18nTitle=key;controlsToggle.dataset.i18nAria=key;
  requestAnimationFrame(function(){map.updateSize();});
}
controlsToggle.addEventListener('click',function(){setMapControlsVisible(document.body.classList.contains('map-controls-hidden'));});
document.getElementById('map-search-hide').addEventListener('click',function(){setMapControlsVisible(false);controlsToggle.focus();});
onLanguageChange(function(){var key=document.body.classList.contains('map-controls-hidden')?'show-map-controls':'hide-map-controls';controlsToggle.title=t(key);controlsToggle.setAttribute('aria-label',controlsToggle.title);});

// ---------- Layer panel tabs ----------
var layerPanelButtons=Array.from(document.querySelectorAll('[data-panel]')),layerPanelNames=['base','wmts','wfs','csdi','export'],LAYER_PANEL_KEY='hkgeotiles-layer-panel';
function syncLayerPanelControls(){
  if(!layerPanelButtons)return;
  var selected=document.body.dataset.mobilePanel,desktopOpen=desktopMedia.matches&&!document.body.classList.contains('sidebar-collapsed'),mobileOpen=!desktopMedia.matches&&document.body.classList.contains('panel-open');
  layerPanelButtons.forEach(function(button){
    var active=button.dataset.panel===selected;
    button.setAttribute('aria-pressed',String(active));
    button.setAttribute('aria-expanded',String(active&&(desktopOpen||mobileOpen)));
  });
}
function selectLayerPanel(name,persist){
  if(layerPanelNames.indexOf(name)<0)name='base';
  document.body.dataset.mobilePanel=name;
  if(persist){try{localStorage.setItem(LAYER_PANEL_KEY,name);}catch(err){}}
  syncLayerPanelControls();
}
function closeMobilePanel(){document.body.classList.remove('panel-open');syncLayerPanelControls();}
layerPanelButtons.forEach(function(button){
  button.addEventListener('click',function(){
    var name=button.dataset.panel,selected=name===document.body.dataset.mobilePanel;
    selectLayerPanel(name,true);
    if(desktopMedia.matches){
      setSidebarCollapsed(selected&&!document.body.classList.contains('sidebar-collapsed'),true);
    }else{
      document.body.classList.toggle('panel-open',!(selected&&document.body.classList.contains('panel-open')));
      syncLayerPanelControls();
    }
    layerPanel.scrollTop=0;
  });
});
var savedLayerPanel='base';try{savedLayerPanel=localStorage.getItem(LAYER_PANEL_KEY)||'base';}catch(err){}
selectLayerPanel(savedLayerPanel,false);syncSidebarForViewport();
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&document.body.classList.contains('panel-open'))closeMobilePanel();});

var fullscreenButton=document.getElementById('tool-fullscreen'),fullscreenRoot=document.getElementById('app');
function currentFullscreen(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
function refreshFullscreenChip(){
  var active=currentFullscreen()===fullscreenRoot,label=document.getElementById('fullscreen-label'),icon=document.getElementById('fullscreen-icon');
  fullscreenButton.setAttribute('aria-pressed',String(active));
  label.dataset.i18n=active?'fullscreen-exit':'fullscreen';label.textContent=t(label.dataset.i18n);
  fullscreenButton.dataset.i18nTitle=active?'fullscreen-exit-title':'fullscreen-title';
  fullscreenButton.dataset.i18nAria=fullscreenButton.dataset.i18nTitle;
  fullscreenButton.title=t(fullscreenButton.dataset.i18nTitle);fullscreenButton.setAttribute('aria-label',fullscreenButton.title);
  icon.textContent=active?'↙':'⛶';
}
function toggleFullscreen(){
  var request=fullscreenRoot.requestFullscreen||fullscreenRoot.webkitRequestFullscreen;
  var exit=document.exitFullscreen||document.webkitExitFullscreen;
  if(!request)return;
  if(currentFullscreen()===fullscreenRoot){if(exit)exit.call(document);}
  else request.call(fullscreenRoot);
}
if(fullscreenRoot.requestFullscreen||fullscreenRoot.webkitRequestFullscreen){
  fullscreenButton.addEventListener('click',toggleFullscreen);
  document.addEventListener('fullscreenchange',function(){refreshFullscreenChip();setTimeout(function(){map.updateSize();},50);});
  document.addEventListener('webkitfullscreenchange',function(){refreshFullscreenChip();setTimeout(function(){map.updateSize();},50);});
  onLanguageChange(refreshFullscreenChip);
}else fullscreenButton.closest('.fullscreen-chip').hidden=true;

onLanguageChange(function(){
  setSidebarCollapsed(document.body.classList.contains('sidebar-collapsed'),false);
});
