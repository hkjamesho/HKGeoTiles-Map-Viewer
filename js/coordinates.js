import { t, onLanguageChange } from './i18n.js';
import { map, mapToHk80 } from './map.js';

// ---------- Map-centre coordinates (WGS84, MGRS, HK1980, HKGCode) ----------
var coords=document.getElementById('coords'),crosshair=document.getElementById('map-crosshair');
var coordsToggle=document.getElementById('coords-toggle');
try{coords.classList.toggle('collapsed',localStorage.getItem('hkgeotiles-coords')==='hidden');}catch(err){}
function refreshCoordsToggle(){
  var collapsed=coords.classList.contains('collapsed');
  coordsToggle.setAttribute('aria-expanded',String(!collapsed));
  coordsToggle.title=t(collapsed?'show-coords':'hide-coords');
  coordsToggle.setAttribute('aria-label',coordsToggle.title);
}
coordsToggle.addEventListener('click',function(){
  var collapsed=coords.classList.toggle('collapsed');
  refreshCoordsToggle();
  try{localStorage.setItem('hkgeotiles-coords',collapsed?'hidden':'visible');}catch(err){}
});
refreshCoordsToggle();onLanguageChange(refreshCoordsToggle);
map.getViewport().append(crosshair,coords);
function coordinateDirection(value,positive,negative){return HKCoords.formatSignedDegrees(value,positive,negative);}
function updateCentreCoordinates(){
  var centre=map.getView().getCenter();if(!centre)return;
  var lonlat=ol.proj.toLonLat(centre),hk=mapToHk80(centre),hkll=HKCoords.hk80ToGeographic(hk);
  document.getElementById('coord-wgs84').textContent=coordinateDirection(lonlat[1],'N','S')+', '+coordinateDirection(lonlat[0],'E','W');
  document.getElementById('coord-hk1980-ll').textContent=coordinateDirection(hkll[1],'N','S')+', '+coordinateDirection(hkll[0],'E','W');
  try{document.getElementById('coord-mgrs').textContent=mgrs.forward(lonlat,5);}
  catch(err){document.getElementById('coord-mgrs').textContent=t('unavailable');}
  document.getElementById('coord-hk1980').textContent='E '+Math.round(hk[0])+' · N '+Math.round(hk[1]);
  document.getElementById('coord-hkgcode').textContent=HKCoords.encodeHkgCode(hk);
}
map.on('moveend',updateCentreCoordinates);
requestAnimationFrame(updateCentreCoordinates);

onLanguageChange(function(){
  updateCentreCoordinates();
});

export { coordinateDirection, updateCentreCoordinates };
