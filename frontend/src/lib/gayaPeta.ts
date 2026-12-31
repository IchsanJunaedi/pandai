import type { StyleSpecification } from 'maplibre-gl'

const HURUF = ['Noto Sans Regular']

/** Peta gelap hangat yang senada dengan hero. Data dari OpenStreetMap lewat OpenFreeMap. */
export const GAYA_PETA: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { peta: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'dasar', type: 'background', paint: { 'background-color': '#211b18' } },
    {
      id: 'hijau',
      type: 'fill',
      source: 'peta',
      'source-layer': 'landcover',
      paint: { 'fill-color': '#292520', 'fill-opacity': 0.8 },
    },
    {
      id: 'air',
      type: 'fill',
      source: 'peta',
      'source-layer': 'water',
      paint: { 'fill-color': '#12171a' },
    },
    {
      id: 'sungai',
      type: 'line',
      source: 'peta',
      'source-layer': 'waterway',
      paint: {
        'line-color': '#141a1d',
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 0.6, 16, 14],
      },
    },
    {
      id: 'jalan-kecil',
      type: 'line',
      source: 'peta',
      'source-layer': 'transportation',
      minzoom: 11.5,
      filter: ['match', ['get', 'class'], ['minor', 'service', 'track', 'path'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#43372f',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.4, 14, 1.4, 17, 8],
      },
    },
    {
      id: 'jalan',
      type: 'line',
      source: 'peta',
      'source-layer': 'transportation',
      filter: ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#6b5344',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 9, 0.5, 14, 3, 17, 14],
      },
    },
    {
      id: 'jalan-besar',
      type: 'line',
      source: 'peta',
      'source-layer': 'transportation',
      filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#c4694d',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 0.8, 14, 4.5, 17, 18],
      },
    },
    {
      id: 'bangunan',
      type: 'fill-extrusion',
      source: 'peta',
      'source-layer': 'building',
      minzoom: 13,
      paint: {
        'fill-extrusion-color': '#4a3c33',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 4],
        'fill-extrusion-opacity': 0.9,
      },
    },
    {
      id: 'nama-jalan',
      type: 'symbol',
      source: 'peta',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'name'],
        'text-font': HURUF,
        'text-size': 12,
      },
      paint: { 'text-color': '#cbb7a7', 'text-halo-color': '#211b18', 'text-halo-width': 1.4 },
    },
    {
      id: 'nama-tempat',
      type: 'symbol',
      source: 'peta',
      'source-layer': 'place',
      filter: ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb'], true, false],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': HURUF,
        'text-size': ['match', ['get', 'class'], 'city', 17, 'town', 15, 13],
        'text-padding': 12,
      },
      paint: { 'text-color': '#e9dbce', 'text-halo-color': '#211b18', 'text-halo-width': 1.6 },
    },
  ],
}
