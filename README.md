# HK GeoTiles Map Viewer

Explore Hong Kong on a map that combines historic survey maps, town plans, and aerial photographs from [HK GeoTiles](https://hkgeotiles.app) with Lands Department and Esri basemaps. Search or browse the [CSDI catalogue](https://portal.csdi.gov.hk/) to add government WFS datasets as interactive map layers.

**[Open the live demo](https://hkgeotiles-map.app)**

![Illustration of the viewer layout, layer controls, and map](docs/viewer-overview.svg)

*Interface illustration; map tiles and data are loaded live by the viewer.*

## How to use the viewer

1. Open the [live demo](https://hkgeotiles-map.app). The map opens with the LandsD Basemap. Drag the map to pan and use the scroll wheel or map controls to zoom. The crosshair marks the map centre, and the coordinate panel shows WGS84, 1 m MGRS, HK1980, and official 5 m HKGCode values.
2. Search for a Hong Kong place or enter WGS84, MGRS, HK1980, or HKGCode coordinates in the map search box. Use **My location** to mark a permitted device location without searching or moving the map. A live marker and accuracy show whether the device is on screen; **Show** pans to it only when you ask.
3. Under **Base map**, choose a background: LandsD Basemap, LandsD Imagery, Esri World Topo, Esri World Imagery, or None (overlays only).
4. Under **Overlays · hkgeotiles.app (WMTS)**, expand a group and check one or more historic maps or aerial photographs. Use global opacity, per-layer controls, ordering, and **All layers off**. Select **Refresh** to sync the available WMTS layers.
5. Use **Measure** for geodesic distance or area, **Bookmarks** for saved views, and **Share** to copy a URL containing the current extent, basemap, and overlays.
6. To add CSDI data, use **CSDI WFS**:
   - **Search** ranks WFS datasets by English or Chinese title, department, and keyword. Use the department filter to narrow the results, or choose **Departments** to browse by data provider.
   - Select **Show layers** on a dataset, then check the WFS layer you want to display. Use the result-page controls to browse more search results.
   - In **Selected CSDI layers**, pause or resume loading, remove a layer, or select **Refresh data** to fetch it again.
7. Click a CSDI feature on the map to inspect its attributes. The department legend explains the colors and symbols used for selected WFS layers.

Use **English / 中文** in the title bar to switch the interface language. The choice is saved on this device.

On mobile, use the **Base maps**, **WMTS**, and **CSDI WFS** tabs to switch between layer controls.

## How it works

This is a client-side web map: OpenLayers renders the map, and the browser requests map tiles and catalogue/WFS data directly from the configured services. Historic-map overlays use HK GeoTiles GeoServer WMTS; CSDI datasets are discovered through the CSDI catalogue and loaded from their WFS endpoints. There is no application server or account required. HKGCode search uses the Lands Department nested-grid centre. HK1980 latitude and longitude are not WGS84: the viewer converts the HK1980 grid to ITRF96/WGS84 with the Lands Department datum transformation before placing it on the map, and shows the two geographic positions separately. The reusable conversion is in [hkcoords.js](hkcoords.js) (`HKCoords` in the browser, or `require('./hkcoords.js')` in Node with `proj4` installed).

CSDI WFS data may load in batches. When browser storage is available, downloaded batches are cached on that device for up to seven days, so the viewer can restore them on a later visit. The cache is local to the browser; it is not shared between devices. Internet access and availability of the upstream map and data services are required.

## Run locally

Serve the project directory with any static web server. For example:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. An HTTP server is recommended instead of opening `index.html` directly because the viewer requests remote WMTS, CSDI catalogue, and WFS resources in the browser.

## Project structure

- `index.html` — complete viewer markup, styles, and application logic
- `assets/` — original branding and other static assets
- `docs/viewer-overview.svg` — illustrative diagram of the viewer interface

## Data sources

- [HK GeoTiles](https://hkgeotiles.app) — historic-map and aerial-photo WMTS tiles
- [CSDI Portal](https://portal.csdi.gov.hk/) — catalogue and WFS datasets
- [Lands Department, HKSAR Government](https://www.landsd.gov.hk/) and [Esri](https://www.esri.com/) — basemap tiles

OpenLayers and Proj4 are loaded from [jsDelivr](https://www.jsdelivr.com/).
