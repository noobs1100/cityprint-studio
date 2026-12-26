# Cityprint

Turn a city into a map poster in the browser. Choose a style, adjust the map and labels, then download a PNG or SVG.

**Live site:** https://cityprint-studio.pages.dev

![Cityprint: two Vadodara street maps in terracotta and midnight blue](cityprint-social.jpg)

## Features

- 78 themes in a searchable gallery, filtered by collection or by light and dark
- Map heights up to 70 km with every street kept at every zoom, with nine aspect ratios plus print and screen sizes
- Landmark pins, circle and city-limit frames, building footprints, hillshade and overlay cities
- PNG and SVG downloads, batch ZIP export, share links and a design library saved in your browser
- Dark mode, high-contrast support and phone layouts

## Run it locally

There is no build step. Serve the folder with any static file server:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Data and services

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, served by OpenFreeMap
- Place search by Photon and Open-Meteo, city boundaries by Nominatim
- Relief from Terrain Tiles on AWS

Vadodara is bundled, so the default poster needs no map service.

## Credits and license

Cityprint builds on [maptoposter](https://github.com/originalankur/maptoposter) by Ankur Gupta, and is released under the [MIT License](LICENSE.txt). Notices for bundled code and theme sources are in [licenses.txt](licenses.txt). The City Maps and PrettyMaps styles are Cityprint adaptations.
