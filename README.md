# HK GeoTiles Map Viewer

Explore Hong Kong on a map that combines historic survey maps, town plans, and aerial photographs from [HK GeoTiles](https://hkgeotiles.app) with Lands Department and Esri basemaps. Search or browse the [CSDI catalogue](https://portal.csdi.gov.hk/) to add government WFS datasets as interactive map layers.

**[Open the live demo](https://hkgeotiles-map.app)**

![HK GeoTiles Map Viewer showing live map tiles and controls](docs/viewer-overview.png)

*Current desktop view; map tiles and data are loaded live by the viewer.*

## How to use the viewer

1. Open the [live demo](https://hkgeotiles-map.app). Drag to pan and scroll to zoom. Select a grid in the coordinate panel, or select the active grid or **Off** to hide it. Auto adjusts spacing for readability. HK1980 and MGRS use 10 km or 1 km cells. MGRS also switches to 100 m cells around zoom 17, or earlier with **100 m (KKXXXYYY)**. Labels such as `KK083709` show the square, easting and northing. Include the zone when searching (e.g. `50QKK083709`). WGS84 uses 0.1° or 0.01° (about 1 km at the finest setting). [HKGCode](https://www.landsd.gov.hk/en/survey-mapping/hkgcode.html) shows two-character 2 km regions and switches to four-character 100 m sites (e.g. `K8FA`) around zoom 17. Select **100 m (XXXX)** for earlier detail. The 1 km guides are not a separate code level. The crosshair retains the full 5 m code.
   - The `Z` readout between `+` and `−` shows the current zoom level.
2. Search for a Hong Kong place or enter WGS84, MGRS, HK1980, or HKGCode coordinates in the map search box. Use **My location** to mark a permitted device location without searching or moving the map. A live marker and accuracy show whether the device is on screen; **Show** pans to it only when you ask.
3. Under **Base map**, choose a background: LandsD Basemap, LandsD Imagery, Esri World Topo, Esri World Imagery, or None (overlays only).
4. Under **Overlays · hkgeotiles.app (WMTS)**, expand a group and check one or more historic maps or aerial photographs. Use global opacity, per-layer controls, ordering, and **All layers off**. Select **Refresh** to sync the available WMTS layers.
5. Open **Export** to choose a basemap and overlay layers, then select **Export HTML** to download a standalone map file. It embeds selected HKGeoTiles WFS layers and local GeoJSON layers; CSDI WFS layers are excluded. Each embedded layer is separately visible in the exported layer controls, and GeoJSON or WFS features show their attributes in click popups matching the main map viewer. Its floating controls let viewers switch basemaps, toggle layers, and import more GeoJSON with drag/drop or **Choose GeoJSON files**. It preserves the current center and zoom, displays the current zoom level, and supports overzooming to level 23; internet access is needed to load map tiles and OpenLayers.
6. Use **Measure** for geodesic distance or area, **Bookmarks** for saved views, and **Share** to copy a URL containing the current extent, basemap, and overlays. Use **Fullscreen** in the title bar to zoom the viewer to the full screen; select it again, or press Escape, to leave.
7. Use the **WFS** tab to browse the live HKGeoTiles WFS catalog. Select **Refresh** to update the catalog, then check a layer to load its features. Selected WFS layers show loading controls and use distinct colors and symbols.
   - Under **Local GeoJSON**, drop `.geojson` or `.json` files on the map, or use **Choose GeoJSON files** on mobile, tablet, or desktop. Saved files can be shown, hidden, zoomed to, downloaded, or deleted from the list.
8. Use the separate **CSDI** tab to browse government WFS data:
   - **Search** ranks datasets by English or Chinese title, department, and keyword. Use the department filter to narrow the results, or choose **Departments** to browse by data provider.
   - Select **Show layers** on a dataset, then check the WFS layer you want to display. Use the result-page controls to browse more search results.
   - In **Selected WFS layers**, pause or resume loading, remove a layer, or select **Refresh data** to fetch it again.
9. Click a WFS feature on the map to inspect its attributes. The WFS layer legend explains the colors and symbols used for selected layers.

Use **English / 中文** in the title bar to switch the interface language. The choice is saved on this device.

On mobile and tablet, zoom `+` / `−` controls stay at the top-right. Location, measurement, bookmarks, and sharing are arranged in a touch-sized tool rail below them. Use the **Base maps**, **WMTS**, **WFS**, **CSDI**, and **Export** bottom tabs to switch between layer controls.

## Release notes

### v1.7.3

- Group DTM, DSM, VOM, and INT WMTS layers in the DTM catalog.

### v1.7.2

- Export all selected HKGeoTiles WFS layers as separate embedded vector layers; CSDI WFS remains excluded from standalone exports.
- Preserve the main viewer popup behavior for exported HKGeoTiles WFS and GeoJSON features, including points, lines, polygons, multi-geometries, and geometry collections.
- Add separate controls and toggle support for exported WFS layers, alongside embedded and imported GeoJSON layers.
- Request public WFS and CSDI data directly with CORS; remove the viewer's WFS/CSDI proxy routes while keeping admin routes excluded from public CORS.

## How it works

**HK border** toggles the supplied HKSAR boundary and 31 numbered reference points. Select a point for its description and WGS84 coordinates. The same closed line clips HK1980 and HKGCode grids even when hidden. The dataset combines an updated northern district outline with marine segments based on [State Council Order No. 221](https://www.basiclaw.gov.hk/filemanager/content/tc/files/basiclawtext/basiclawtext_doc9.pdf). It is a research display, not a certified survey. Points do not necessarily correspond to physical markers.

This is a client-side web map: OpenLayers renders the map, and the browser requests map tiles and catalogue data directly from the configured services. Historic-map overlays use HK GeoTiles GeoServer WMTS; CSDI datasets are discovered through the CSDI catalogue. Public services provide CORS, including WFS requests and preflight responses, so no viewer proxy is required. There is no application account required. HKGCode search uses the Lands Department nested-grid centre. HK1980 grid coordinates are not WGS84: the viewer applies the Lands Department datum transformation for map placement and shows WGS84, MGRS, HK1980 grid easting/northing, and HKGCode values in the coordinate panel. The reusable conversion is in [js/hkcoords.js](js/hkcoords.js) (`HKCoords` in the browser, or `require('./js/hkcoords.js')` in Node with `proj4` installed).

The OpenLayers map view, LandsD `/WGS84/` XYZ basemap and label tiles, HKGeoTiles WMTS (`GoogleMapsCompatible`), Esri basemaps, and all CSDI/WFS bounding-box queries share **`EPSG:3857`** (Web Mercator). The viewer checks the Hong Kong feature count first (`inSR=3857` on CSDI ArcGIS REST or `srsName=EPSG:3857` with explicit `urn:ogc:def:crs:EPSG::3857` BBOX on WFS 2.0). When a service reports more than 20,000 features, it loads only the 5.6 km `EPSG:3857` tiles intersecting the current map view across Hong Kong, starting near the centre. Progress counts visible tiles. Panning or zooming loads new areas, and revisiting a tile resumes from its last saved page. Smaller layers and services without a reported count use full-area paging.

IndexedDB stores batches and their spatial indexes for up to seven days. Large layers use a canvas overview when zoomed out and display indexed features in the current view when zoomed in. If storage fails, loading pauses until you retry or continue without saving. **Download** still exports the whole layer, using a completed full-layer cache or requesting the data from the service. A partial map view is never used as a complete download.

Local GeoJSON files are parsed in the browser as EPSG:4326 and displayed as interactive vector layers. Their raw GeoJSON, file name, size, and visibility state are stored in a separate IndexedDB database on the current device and restored when the viewer opens. No local file is uploaded. Files over 50 MB are rejected to avoid exhausting mobile browser storage.

Exported HTML embeds selected HKGeoTiles WFS snapshots and uses its own IndexedDB database for GeoJSON imports and visibility, restoring saved files on reload. Its controls support zooming to, downloading, and deleting GeoJSON layers; deleted embedded layers stay removed on reload. Exported pages on the same browser origin share this storage. Persistence depends on browser permissions, particularly for HTML opened directly from disk or in private browsing; if storage is unavailable, imports remain visible for the current session with a warning. Files added after export are saved in that browser, not written back into the HTML file. The same 50 MB import limit applies.

## Run locally

Serve the project directory with any static web server. For example:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Serve the viewer over HTTP or HTTPS so the browser can load its native ES modules and GeoJSON. No build step is required.

## Project structure

- `index.html` — viewer markup, styles, theme bootstrap and library loading
- `js/main.js` — module entry point and initialization order
- `js/i18n.js` — translations, language preferences and refresh callbacks
- `js/map.js` — OpenLayers map, basemaps, historic WMTS catalogue and layer controls
- `js/grids.js` — coordinate grids, Hong Kong boundary, markers and clipping
- `js/csdi.js` — CSDI search, WFS loading, caching, clustering and legend
- `js/local-geojson.js` — drag/drop and file-picker imports, map layers and IndexedDB file management
- `js/popup.js` — feature and boundary marker details
- `js/coordinates.js` — map-centre readouts and collapsible coordinate panel
- `js/tools.js` — location, search, measurement, bookmarks and sharing
- `js/controls.js` — theme, sidebar, mobile navigation and fullscreen
- `js/hkcoords.js` — shared HK1980, WGS84 and HKGCode conversions
- `assets/` — original branding and other static assets
- `docs/viewer-overview.png` — current desktop screenshot of the viewer
- `Caddyfile` — production static server and browser security headers
- `Dockerfile` — Railway-compatible container configuration

## Data sources

- [HK GeoTiles](https://hkgeotiles.app) — historic-map and aerial-photo WMTS tiles
- [CSDI Portal](https://portal.csdi.gov.hk/) — catalogue and WFS datasets
- [Lands Department, HKSAR Government](https://www.landsd.gov.hk/) and [Esri](https://www.esri.com/) — basemap tiles

OpenLayers, Proj4, and MGRS are loaded from [jsDelivr](https://www.jsdelivr.com/) at exact versions with Subresource Integrity verification.
