/*
 * WGS84 ↔ HK1980 Grid (EPSG:2326) ↔ Lands Department HKGCode.
 *
 * HK1980 latitude/longitude is not WGS84. Convert the grid through the Lands
 * Department EPSG:1825 datum shift before placing a point on a WGS84 map.
 * Proj4js applies +towgs84 rotations in the position-vector convention, so the
 * EPSG coordinate-frame rotation signs are reversed.
 *
 * Browser: <script src="js/hkcoords.js"></script> after proj4, then use HKCoords.
 * Node:    const HKCoords = require('./js/hkcoords.js'); require('proj4') must be installed.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HKCoords = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var HK80_GRID = '+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +units=m +no_defs';
  var HK80_TO_WGS84 = HK80_GRID + ' +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243648,-1.158828,-1.094246';
  var HK80_GEOGRAPHIC = '+proj=longlat +ellps=intl +no_defs';
  var HKG_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var HKG_ORIGIN = 800000;
  var HKG_LEVELS = { 2: 2000, 4: 100, 6: 5 };

  function projection() {
    var lib = typeof proj4 === 'function' ? proj4 : require('proj4');
    if (!lib.defs('EPSG:2326')) lib.defs('EPSG:2326', HK80_TO_WGS84);
    return lib;
  }

  function pair(first, second, name) {
    var point = Array.isArray(first) ? first : [first, second];
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) throw new Error('Invalid ' + name);
    return point;
  }

  function hk80ToWgs84(easting, northing) {
    var point = pair(easting, northing, 'HK1980 grid');
    return projection()('EPSG:2326', 'WGS84', point);
  }

  function wgs84ToHk80(longitude, latitude) {
    var point = pair(longitude, latitude, 'WGS84 coordinate');
    return projection()('WGS84', 'EPSG:2326', point);
  }

  function hk80ToGeographic(easting, northing) {
    var point = pair(easting, northing, 'HK1980 grid');
    return projection()(HK80_GRID, HK80_GEOGRAPHIC, point);
  }

  function normalizeHkgCode(code) {
    return String(code == null ? '' : code).replace(/[\s-]/g, '').toUpperCase();
  }

  function isHkgCode(code) {
    var clean = normalizeHkgCode(code);
    return Object.prototype.hasOwnProperty.call(HKG_LEVELS, clean.length) && new RegExp('^[' + HKG_ALPHABET + ']+$').test(clean);
  }

  function encodeHkgCode(easting, northing) {
    var point = pair(easting, northing, 'HK1980 grid');
    if (point[0] < 800000 || point[1] < 800000 || point[0] >= 864000 || point[1] >= 848000) return 'Outside HK coverage';
    var east = point[0] - HKG_ORIGIN, north = point[1] - HKG_ORIGIN, code = '';
    [2000, 100, 5].forEach(function (size) {
      var eastIndex = Math.floor(east / size), northIndex = Math.floor(north / size);
      code += HKG_ALPHABET[eastIndex] + HKG_ALPHABET[northIndex];
      east -= eastIndex * size;
      north -= northIndex * size;
    });
    return code;
  }

  function decodeHkgCode(code) {
    var clean = normalizeHkgCode(code);
    if (!isHkgCode(clean)) throw new Error('Invalid HKGCode');
    var size = HKG_LEVELS[clean.length];
    var east = HKG_ORIGIN, north = HKG_ORIGIN;
    for (var index = 0; index < clean.length; index += 2) {
      var level = index === 0 ? 2000 : index === 2 ? 100 : 5;
      east += HKG_ALPHABET.indexOf(clean[index]) * level;
      north += HKG_ALPHABET.indexOf(clean[index + 1]) * level;
    }
    return [east + size / 2, north + size / 2];
  }

  function hkgCodeToWgs84(code) {
    return hk80ToWgs84(decodeHkgCode(code));
  }

  function formatSignedDegrees(value, positive, negative) {
    return Math.abs(Number(value)).toFixed(5) + '°' + (value >= 0 ? positive : negative);
  }

  return {
    HK80_GRID: HK80_GRID,
    HK80_TO_WGS84: HK80_TO_WGS84,
    hk80ToWgs84: hk80ToWgs84,
    wgs84ToHk80: wgs84ToHk80,
    hk80ToGeographic: hk80ToGeographic,
    normalizeHkgCode: normalizeHkgCode,
    isHkgCode: isHkgCode,
    encodeHkgCode: encodeHkgCode,
    decodeHkgCode: decodeHkgCode,
    hkgCodeToWgs84: hkgCodeToWgs84,
    formatSignedDegrees: formatSignedDegrees
  };
});
