import { t, uiLang, onLanguageChange } from './i18n.js';
import { map, hk80ToMap, mapToHk80 } from './map.js';

// ---------- Selectable coordinate grids ----------
var gridMode='off',gridDetail='auto',GRID_KEY='hkgeotiles-grid',GRID_DETAIL_KEY='hkgeotiles-grid-detail';
try{gridMode=localStorage.getItem(GRID_KEY)||'off';gridDetail=localStorage.getItem(GRID_DETAIL_KEY)||'auto';}catch(err){}
if(!['off','wgs84','hk1980','mgrs','hkgcode'].includes(gridMode))gridMode='off';
if(gridDetail==='100'){
  gridDetail='1000';
  try{localStorage.setItem(GRID_DETAIL_KEY,gridDetail);}catch(err){}
}
if(!['auto','10000','1000','site'].includes(gridDetail))gridDetail='auto';
var gridStyleCache=new Map(),utmZones={};
var gridSource=new ol.source.Vector(),gridLayer=new ol.layer.Vector({
  source:gridSource,zIndex:2900,declutter:true,visible:gridMode!=='off',style:function(feature){
    var dark=document.documentElement.dataset.theme==='dark',mode=feature.get('gridMode')||gridMode;
    var styles={
      wgs84:{color:'#ff6060',text:dark?'#FFE0E0':'#891515'},
      hk1980:{color:'#3fee97',text:dark?'#CFFFF0':'#075D38'},
      mgrs:{color:'#5daeff',text:dark?'#DCEAFF':'#124E91'},
      hkgcode:{color:'#16e0f3',text:'#16e0f3'}
    },style=styles[mode]||styles.wgs84;
    var kind=feature.get('kind');
    if(kind!=='label'){
      var cacheKey=(dark?'1':'0')+'|'+mode+'|'+(kind==='guide'?'g':'l');
      var cached=gridStyleCache.get(cacheKey);
      if(cached)return cached;
      var guide=kind==='guide',dash=guide?[6,4]:undefined;
      cached=[
        new ol.style.Style({stroke:new ol.style.Stroke({color:'rgba(0,0,0,.55)',width:guide?2.2:3,lineDash:dash})}),
        new ol.style.Style({stroke:new ol.style.Stroke({color:style.color,width:guide?1:1.5,lineDash:dash})})
      ];
      gridStyleCache.set(cacheKey,cached);return cached;
    }
    return new ol.style.Style({text:new ol.style.Text({
      text:feature.get('label')||'',font:'700 11px system-ui,sans-serif',
      textAlign:'center',textBaseline:'middle',
      fill:new ol.style.Fill({color:style.text}),stroke:new ol.style.Stroke({color:dark||mode==='hkgcode'?'rgba(23,24,22,.96)':'rgba(255,255,255,.96)',width:4})
    })});
  }
});
gridLayer.set('toolLayer',true);map.addLayer(gridLayer);

var hkMask,hkRings=[],maskLoading=false;
var borderToggle=document.getElementById('hk-border');
try{borderToggle.checked=localStorage.getItem('hkgeotiles-border')!=='off';}catch(err){}
var borderLayer=new ol.layer.Vector({
  source:new ol.source.Vector(),zIndex:2901,visible:borderToggle.checked,
  properties:{toolLayer:true},declutter:'border',style:null
});
map.addLayer(borderLayer);
borderToggle.addEventListener('change',function(){
  borderLayer.setVisible(borderToggle.checked);
  try{localStorage.setItem('hkgeotiles-border',borderToggle.checked?'on':'off');}catch(err){}
  if(borderToggle.checked&&!hkMask)loadGridMask();
});
if(borderToggle.checked)loadGridMask();
async function loadGridMask(){
  if(maskLoading)return;
  maskLoading=true;
  try{
    var response=await fetch('assets/hksar-boundary-1997.geojson');
    if(!response.ok)throw new Error('Hong Kong boundary unavailable');
    var features=new ol.format.GeoJSON().readFeatures(await response.json());
    var boundary=features.find(function(feature){return feature.get('feature_type')==='boundary';});
    var ring=boundary.getGeometry().getCoordinates();
    if(!ol.coordinate.equals(ring[0],ring[ring.length-1]))throw new Error('Open boundary line');
    hkRings=[ring.map(function(point){return HKCoords.wgs84ToHk80(point);})];
    hkMask=new ol.geom.Polygon(hkRings);
    boundary.setStyle(new ol.style.Style({stroke:new ol.style.Stroke({color:boundary.get('stroke'),width:boundary.get('stroke-width')})}));
    features.forEach(function(feature){
      if(feature.get('feature_type')!=='marker')return;
      var blue=new ol.style.Fill({color:feature.get('marker-color')});
      var white=new ol.style.Stroke({color:'#fff',width:1.5});
      feature.setStyle([
        new ol.style.Style({zIndex:1,image:new ol.style.Circle({radius:4,fill:blue,stroke:white,declutterMode:'none'})}),
        new ol.style.Style({zIndex:2,text:new ol.style.Text({text:String(feature.get('point_no')),font:'bold 11px sans-serif',
          offsetY:-15,fill:new ol.style.Fill({color:'#fff'}),backgroundFill:blue,backgroundStroke:white,padding:[2,4,2,4]})})
      ]);
    });
    features.forEach(function(feature){feature.getGeometry().transform('EPSG:4326',map.getView().getProjection());});
    borderLayer.getSource().addFeatures(features);
    if(gridMode==='hk1980'||gridMode==='hkgcode')redrawGrid();
  }catch(error){
    console.warn(error);
    borderToggle.checked=false; borderLayer.setVisible(false);
    if(gridMode==='hk1980'||gridMode==='hkgcode')document.getElementById('grid-spacing').textContent=t('unavailable');
  }
  finally{maskLoading=false;}
}
function drawHkLine(axis,fixed,low,high){
  var cuts=[],other=1-axis;
  hkRings.forEach(function(ring){
    for(var index=1;index<ring.length;index++){
      var start=ring[index-1],end=ring[index];
      if((start[axis]>fixed)===(end[axis]>fixed))continue;
      var fraction=(fixed-start[axis])/(end[axis]-start[axis]);
      cuts.push(start[other]+fraction*(end[other]-start[other]));
    }
  });
  cuts.sort(function(first,second){return first-second;});
  function project(value){return hk80ToMap(axis===0?[fixed,value]:[value,fixed]);}
  for(var pair=0;pair+1<cuts.length;pair+=2){
    var from=Math.max(low,cuts[pair]),to=Math.min(high,cuts[pair+1]);
    if(from>=to)continue;
    var line=[];
    for(var value=from;value<to;value+=500)line.push(project(value));
    line.push(project(to));
    addLine(line,gridMode==='hkgcode'?fixed%2000!==0&&fixed%1000===0:fixed%10000!==0);
  }
}

function gridUnit(size){
  if(gridMode==='wgs84')return size/100000+'°';
  return t('grid-km',{n:size/1000});
}
function gridSpacing(){
  var coarse=gridMode==='hkgcode'?2000:10000;
  var choice=gridDetailSelect.value;
  var automatic=choice==='auto';
  var sites=(gridMode==='hkgcode'||gridMode==='mgrs')&&(automatic||choice==='site');
  var spacing=choice==='10000'||gridStride(1000,automatic?100:12)>1?coarse:1000;
  if(sites&&gridStride(100,automatic?80:20)===1)spacing=100;
  var active=spacing===100?'site':spacing===coarse?'10000':'1000';
  var detail=document.getElementById('grid-spacing');
  detail.textContent=choice===active?'':'→ '+gridDetailSelect.querySelector('[value="'+active+'"]').text;
  if(gridMode==='hkgcode'&&hkMask){
    var centre=mapToHk80(map.getView().getCenter());
    if(hkMask.intersectsCoordinate(centre)&&centre[0]>=800000&&centre[0]<864000&&centre[1]>=800000&&centre[1]<848000){
      var code=HKCoords.encodeHkgCode(centre).slice(0,spacing===100?4:2);
      var scale=spacing===100?t('grid-m',{n:100}):gridUnit(spacing);
      detail.textContent=(choice===active?'':scale+' · ')+code;
    }
  }
  return spacing;
}
function refreshGridOptions(){
  gridDetailSelect.parentElement.hidden=gridMode==='off';
  gridDetailSelect.options.length=1;
  gridDetailSelect.add(new Option(gridUnit(gridMode==='hkgcode'?2000:10000),'10000'));
  gridDetailSelect.add(new Option(gridUnit(1000)+(gridMode==='hkgcode'?(uiLang==='zh'?' 輔助線':' guides'):''),'1000'));
  if(gridMode==='hkgcode')gridDetailSelect.add(new Option(t('grid-m',{n:100})+' (XXXX)','site'));
  if(gridMode==='mgrs')gridDetailSelect.add(new Option(t('grid-m',{n:100})+' (KKXXXYYY)','site'));
  gridDetailSelect.value=gridDetail==='site'&&gridMode!=='hkgcode'&&gridMode!=='mgrs'?'auto':gridDetail;
}
function floorGrid(value,size){return Math.floor(value/size)*size;}
function ceilGrid(value,size){return Math.ceil(value/size)*size;}
function gridStride(spacing,pixels){
  var view=map.getView();
  var metres=ol.proj.getPointResolution(view.getProjection(),view.getResolution(),view.getCenter());
  return Math.max(1,Math.ceil(pixels*metres/spacing));
}
function drawUtmZone(zone,west,south,east,north,spacing){
  if(west>=east)return;
  var digits=spacing===10000?1:spacing===1000?2:3;
  var utm=utmZones[zone]||(utmZones[zone]=proj4('WGS84','+proj=utm +zone='+zone+' +datum=WGS84 +units=m +no_defs'));
  var bounds=ol.extent.boundingExtent([[west,south],[west,north],[east,south],[east,north]].map(function(point){return utm.forward(point);}));
  var boundary=ol.proj.fromLonLat([114,0])[0];
  var lineStep=spacing;
  var labelStep=spacing*gridStride(spacing,spacing===100?80:96);
  var majorStep=spacing===100?1000:10000;
  function drawLine(start,end,guide){
    var segments=Math.ceil(Math.max(end[0]-start[0],end[1]-start[1])/5000);
    var line=[],previous,wasInside;
    for(var index=0;index<=segments;index++){
      var fraction=index/segments;
      var point=ol.proj.fromLonLat(utm.inverse([start[0]+fraction*(end[0]-start[0]),start[1]+fraction*(end[1]-start[1])]));
      var inside=zone===49?point[0]<=boundary:point[0]>=boundary;
      if(previous&&inside!==wasInside){
        var ratio=(boundary-previous[0])/(point[0]-previous[0]);
        line.push([boundary,previous[1]+ratio*(point[1]-previous[1])]);
        if(!inside){addLine(line,guide);line=[];}
      }
      if(inside)line.push(point);
      previous=point;wasInside=inside;
    }
    addLine(line,guide);
  }
  for(var eastLine=ceilGrid(bounds[0],lineStep);eastLine<=bounds[2];eastLine+=lineStep){
    drawLine([eastLine,bounds[1]],[eastLine,bounds[3]],eastLine%majorStep!==0);
  }
  for(var northLine=ceilGrid(bounds[1],lineStep);northLine<=bounds[3];northLine+=lineStep){
    drawLine([bounds[0],northLine],[bounds[2],northLine],northLine%majorStep!==0);
  }
  for(var easting=floorGrid(bounds[0],labelStep)+spacing/2;easting<bounds[2];easting+=labelStep){
    for(var northing=floorGrid(bounds[1],labelStep)+spacing/2;northing<bounds[3];northing+=labelStep){
      var centre=utm.inverse([easting,northing]);
      if(centre[0]<west||centre[0]>=east||centre[1]<south||centre[1]>north)continue;
      var reference=mgrs.forward(centre,digits);
      addGridLabel(ol.proj.fromLonLat(centre),spacing===100?reference.slice(3):reference.slice(0,3)+' '+reference.slice(3));
    }
  }
}
function addLine(coordinates,guide){if(coordinates.length>=2)gridSource.addFeature(new ol.Feature({kind:guide?'guide':'line',gridMode:gridMode,geometry:new ol.geom.LineString(coordinates)}));}
function addGridLabel(coordinate,label){if(label)gridSource.addFeature(new ol.Feature({kind:'label',gridMode:gridMode,label:label,geometry:new ol.geom.Point(coordinate)}));}

function redrawGrid(){
  gridSource.clear();gridLayer.setVisible(gridMode!=='off');
  if(gridMode==='off')return;
  var size=map.getSize();if(!size||size[0]<=0||size[1]<=0)return;
  var view=map.getView(),extent=view.calculateExtent(size),lonlatExtent=ol.proj.transformExtent(extent,view.getProjection(),'EPSG:4326'),west=lonlatExtent[0],south=lonlatExtent[1],east=lonlatExtent[2],north=lonlatExtent[3],spacing=gridSpacing();

  if(gridMode==='mgrs'){
    drawUtmZone(49,west,south,Math.min(east,114),north,spacing);
    drawUtmZone(50,Math.max(west,114),south,east,north,spacing);
    if(west<114&&east>114)addLine([ol.proj.fromLonLat([114,south]),ol.proj.fromLonLat([114,north])]);
  }else if(gridMode==='wgs84'){
    var step=spacing/100000,decimals=spacing===10000?2:3;
    for(var lon=ceilGrid(west,step);lon<=east;lon+=step){
      addLine([ol.proj.fromLonLat([lon,south]),ol.proj.fromLonLat([lon,north])],Math.round(lon*100)%10!==0);
    }
    for(var lat=ceilGrid(south,step);lat<=north;lat+=step){
      addLine([ol.proj.fromLonLat([west,lat]),ol.proj.fromLonLat([east,lat])],Math.round(lat*100)%10!==0);
    }
    var labelStep=step*gridStride(spacing,98);
    for(var latitude=floorGrid(south,labelStep)+step/2;latitude<=north;latitude+=labelStep){
      for(var longitude=floorGrid(west,labelStep)+step/2;longitude<=east;longitude+=labelStep){
        if(longitude<west||latitude<south)continue;
        addGridLabel(ol.proj.fromLonLat([longitude,latitude]),latitude.toFixed(decimals)+'°N\n'+longitude.toFixed(decimals)+'°E');
      }
    }
  }else{
    if(!hkMask){loadGridMask();return;}
    var corners=[[west,south],[west,north],[east,south],[east,north]],hkMin=Infinity,hkMax=-Infinity,hkSouth=Infinity,hkNorth=-Infinity;
    corners.forEach(function(point){var hk=HKCoords.wgs84ToHk80(point[0],point[1]);hkMin=Math.min(hkMin,hk[0]);hkMax=Math.max(hkMax,hk[0]);hkSouth=Math.min(hkSouth,hk[1]);hkNorth=Math.max(hkNorth,hk[1]);});
    hkMin=floorGrid(hkMin,spacing);hkMax=ceilGrid(hkMax,spacing);hkSouth=floorGrid(hkSouth,spacing);hkNorth=ceilGrid(hkNorth,spacing);
    if(gridMode==='hkgcode'){
      hkMin=Math.max(800000,hkMin);hkMax=Math.min(864000,hkMax);
      hkSouth=Math.max(800000,hkSouth);hkNorth=Math.min(848000,hkNorth);
      if(hkMin>=hkMax||hkSouth>=hkNorth)return;
    }
    for(var easting=hkMin;easting<=hkMax;easting+=spacing){
      drawHkLine(0,easting,hkSouth,hkNorth);
    }
    for(var northing=hkSouth;northing<=hkNorth;northing+=spacing){
      drawHkLine(1,northing,hkMin,hkMax);
    }
    var cellSize=gridMode==='hkgcode'&&spacing===1000?2000:spacing;
    var gridLabelStep=cellSize*gridStride(cellSize,gridMode==='hkgcode'?56:90);
    for(var easting=floorGrid(hkMin,gridLabelStep);easting<hkMax;easting+=gridLabelStep){
      for(var northing=floorGrid(hkSouth,gridLabelStep);northing<hkNorth;northing+=gridLabelStep){
        var hkCentre=[easting+cellSize/2,northing+cellSize/2];
        if(hkCentre[0]<hkMin||hkCentre[1]<hkSouth||hkCentre[0]>hkMax||hkCentre[1]>hkNorth)continue;
        if(!hkMask.intersectsCoordinate(hkCentre))continue;
        var wgsCentre=HKCoords.hk80ToWgs84(hkCentre);
        var label='';
        if(gridMode==='hkgcode'){
          label=HKCoords.encodeHkgCode(hkCentre).slice(0,cellSize===100?4:2);
        }
        else label='E '+Math.round(hkCentre[0])+'\nN '+Math.round(hkCentre[1]);
        addGridLabel(ol.proj.fromLonLat([wgsCentre[0],wgsCentre[1]]),label);
      }
    }
  }
}

var gridDetailSelect=document.getElementById('grid-detail-select');
refreshGridOptions();onLanguageChange(refreshGridOptions);
gridDetailSelect.addEventListener('change',function(){
  gridDetail=gridDetailSelect.value;
  try{localStorage.setItem(GRID_DETAIL_KEY,gridDetail);}catch(err){}
  redrawGrid();
});

document.querySelectorAll('[data-grid]').forEach(function(button){
  button.setAttribute('aria-pressed',String(button.dataset.grid===gridMode));
  button.addEventListener('click',function(){
    var next=button.dataset.grid;
    if(gridMode===button.dataset.grid)next='off';
    gridMode=next;
    refreshGridOptions();
    document.querySelectorAll('[data-grid]').forEach(function(item){item.setAttribute('aria-pressed',String(item.dataset.grid===gridMode));});
    try{localStorage.setItem(GRID_KEY,gridMode);}catch(err){}
    redrawGrid();
  });
});
map.on('moveend',redrawGrid);onLanguageChange(redrawGrid);requestAnimationFrame(redrawGrid);

export { borderLayer, gridLayer };
