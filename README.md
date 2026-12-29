# HK GeoTiles Map Viewer

Explore Hong Kong on a map that combines historic survey maps, town plans, and aerial photographs from [HK GeoTiles](https://hkgeotiles.app) with Lands Department and Esri basemaps. Search or browse the [CSDI catalogue](https://portal.csdi.gov.hk/) to add government WFS datasets as interactive map layers.

**[Open the live demo](https://hkgeotiles-map.app)**

![HK GeoTiles Map Viewer showing live map tiles and controls](docs/viewer-overview.png)

*Current desktop view; map tiles and data are loaded live by the viewer.*

## How to use the viewer

1. Open the [live demo](https://hkgeotiles-map.app). Drag to pan and scroll to zoom. Select a grid in the coordinate panel, or select the active grid or **Off** to hide it. Auto adjusts spacing for readability. HK1980 and MGRS use 10 km or 1 km cells. MGRS also switches to 100 m cells around zoom 17, or earlier with **100 m (KKXXXYYY)**. Labels such as `KK083709` show the square, easting and northing. Include the zone when searching (e.g. `50QKK083709`). WGS84 uses 0.1° or 0.01° (about 1 km at the finest setting). [HKGCode](https://www.landsd.gov.hk/en/survey-mapping/hkgcode.html) shows two-character 2 km regions and switches to four-character 100 m sites (e.g. `K8FA`) around zoom 17. Select **100 m (XXXX)** for earlier detail. The 1 km guides are not a separate code level. The crosshair retains the full 5 m code.
2. Search for a Hong Kong place or enter WGS84, MGRS, HK1980, or HKGCode coordinates in the map search box. Use **My location** to mark a permitted device location without searching or moving the map. A live marker and accuracy show whether the device is on screen; **Show** pans to it only when you ask.
3. Under **Base map**, choose a background: LandsD Basemap, LandsD Imagery, Esri World Topo, Esri World Imagery, or None (overlays only).
4. Under **Overlays · hkgeotiles.app (WMTS)**, expand a group and check one or more historic maps or aerial photographs. Use global opacity, per-layer controls, ordering, and **All layers off**. Select **Refresh** to sync the available WMTS layers.
5. Use **Measure** for geodesic distance or area, **Bookmarks** for saved views, and **Share** to copy a URL containing the current extent, basemap, and overlays. Use **Fullscreen** in the title bar to zoom the viewer to the full screen; select it again, or press Escape, to leave.
6. Use the **WFS** tab to browse the live HKGeoTiles WFS catalog. Select **Refresh** to update the catalog, then check a layer to load its features. Selected WFS layers show loading controls and use distinct colors and symbols.
   - Under **Local GeoJSON**, drop `.geojson` or `.json` files on the map, or use **Choose GeoJSON files** on mobile, tablet, or desktop. Saved files can be shown, hidden, zoomed to, downloaded, or deleted from the list.
7. Use the separate **CSDI** tab to browse government WFS data:
   - **Search** ranks datasets by English or Chinese title, department, and keyword. Use the department filter to narrow the results, or choose **Departments** to browse by data provider.
   - Select **Show layers** on a dataset, then check the WFS layer you want to display. Use the result-page controls to browse more search results.
   - In **Selected WFS layers**, pause or resume loading, remove a layer, or select **Refresh data** to fetch it again.
8. Click a WFS feature on the map to inspect its attributes. The WFS layer legend explains the colors and symbols used for selected layers.

Use **English / 中文** in the title bar to switch the interface language. The choice is saved on this device.

On mobile and tablet, zoom `+` / `−` controls stay at the top-right. Location, measurement, bookmarks, and sharing are arranged in a touch-sized tool rail below them. Use the **Base maps**, **WMTS**, **WFS**, and **CSDI** bottom tabs to switch between layer controls.

## How it works

**HK border** toggles the supplied HKSAR boundary and 31 numbered reference points. Select a point for its description and WGS84 coordinates. The same closed line clips HK1980 and HKGCode grids even when hidden. The dataset combines an updated northern district outline with marine segments based on [State Council Order No. 221](https://www.basiclaw.gov.hk/filemanager/content/tc/files/basiclawtext/basiclawtext_doc9.pdf). It is a research display, not a certified survey. Points do not necessarily correspond to physical markers.

This is a client-side web map: OpenLayers renders the map, and the browser requests map tiles and catalogue data from the configured services. Historic-map overlays use HK GeoTiles GeoServer WMTS; CSDI datasets are discovered through the CSDI catalogue. In production, WFS pages from HKGeoTiles and CSDI are proxied through the viewer's Caddy origin to avoid intermittent upstream CORS failures during long loads; local development may request supported WFS endpoints directly. There is no application account required. HKGCode search uses the Lands Department nested-grid centre. HK1980 grid coordinates are not WGS84: the viewer applies the Lands Department datum transformation for map placement and shows WGS84, MGRS, HK1980 grid easting/northing, and HKGCode values in the coordinate panel. The reusable conversion is in [js/hkcoords.js](js/hkcoords.js) (`HKCoords` in the browser, or `require('./js/hkcoords.js')` in Node with `proj4` installed).

CSDI data uses the same broad loading pattern as HKGeoTiles.com for large services: resolve the matching ArcGIS REST layer, request GeoJSON with `resultOffset` in 1,000-feature pages ordered by that layer's object-id field, and proxy requests through the app origin. WFS/GML is used only if ArcGIS cannot provide the first page. After paging starts, a transport failure stops the load instead of mixing a different result set. CSDI layers still download the full dataset; the selected row shows loaded and total counts. Layers above 20,000 features store gzip-compressed GeoJSON pages and a compact EPSG:3857 bounding-box index in IndexedDB so large point, line, and polygon layers (100k–300k features) restore in milliseconds. Zoomed-out views render a fast canvas overview of all indexed features; zooming in loads the real vector geometries for the current view on demand. GeoJSON downloads stream directly from the completed IndexedDB cache (or from the service if not yet cached) and fail if the saved count does not match the service total. If browser storage cannot save a page, loading pauses until you continue without saving or retry. Saved batches remain on that device for up to seven days. Internet access and upstream service availability are required.

Local GeoJSON files are parsed in the browser as EPSG:4326 and displayed as interactive vector layers. Their raw GeoJSON, file name, size, and visibility state are stored in a separate IndexedDB database on the current device and restored when the viewer opens. No local file is uploaded. Files over 50 MB are rejected to avoid exhausting mobile browser storage.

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
