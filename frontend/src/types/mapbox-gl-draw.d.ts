declare module "@mapbox/mapbox-gl-draw" {
  import type { IControl, Map } from "maplibre-gl";

  interface DrawOptions {
    displayControlsDefault?: boolean;
    controls?: {
      point?: boolean;
      line_string?: boolean;
      polygon?: boolean;
      trash?: boolean;
      combine_features?: boolean;
      uncombine_features?: boolean;
    };
    styles?: object[];
    defaultMode?: string;
    /** Pass the GL library instance when using MapLibre instead of Mapbox GL JS. */
    mapboxgl?: unknown;
  }

  interface DrawEvent {
    features: GeoJSON.Feature[];
    type: string;
  }

  class MapboxDraw implements IControl {
    constructor(options?: DrawOptions);
    onAdd(map: Map): HTMLElement;
    onRemove(map: Map): void;
    getAll(): GeoJSON.FeatureCollection;
    deleteAll(): this;
    delete(ids: string | string[]): this;
    add(geojson: GeoJSON.Feature | GeoJSON.FeatureCollection): string[];
    set(featureCollection: GeoJSON.FeatureCollection): string[];
    changeMode(mode: string, options?: object): this;
    getMode(): string;
  }

  export default MapboxDraw;
}

declare module "@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css" {
  const content: string;
  export default content;
}
