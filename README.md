# HK GeoTiles Map Viewer

A browser-based Hong Kong map viewer combining:

- Historic survey maps, town plans, and aerial photographs from `hkgeotiles.app` via WMTS
- Lands Department and Esri base maps
- Searchable and browsable Hong Kong CSDI WFS datasets

## Run locally

Serve the project directory with any static web server. For example:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

An HTTP server is recommended instead of opening the HTML file directly because the viewer requests remote WMTS, CSDI catalogue, and WFS resources in the browser.

## Project structure

- `index.html` — complete viewer markup, styles, and application logic

## Data services

The viewer loads OpenLayers and Proj4 from jsDelivr. Map data and catalogue requests use the configured HK GeoTiles, Lands Department, Esri, and CSDI services, so internet access and availability of those upstream services are required.
