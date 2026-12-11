/**
 * cog-tiler-wasm - reusable client-side COG tiling for MapLibre/Leaflet.
 * High-level wrapper over the wasm `CogTiler` + whitebox-wasm `CogStream`.
 */

export interface RenderOptions {
  /** Low end of the rescale range. Default 0 (-128 for int8 data). */
  min?: number;
  /** High end of the rescale range. Default 255 for uint8, 127 for int8, else 1. */
  max?: number;
  /** Per-band rescale `[[min,max], ...]`, or a single `[min,max]`. Overrides min/max. */
  rescale?: [number, number][] | [number, number];
  /** Colormap name (single-band). See {@link colormaps}. Default "viridis". */
  colormap?: string;
  /** 1-based band indices. One band -> palette/colormap; three -> RGB composite.
   *  Default: all-bands RGB if the source has >= 3 bands, else band 1. */
  bidx?: number[];
  /** Override the source nodata value for transparency. */
  nodata?: number;
  /** Transfer curve applied to the rescaled value before the colormap.
   *  Default "linear". */
  stretch?: "linear" | "sqrt" | "log";
  /** Power-law gamma (1 = off). Applied after the stretch. */
  gamma?: number;
  /** Sample the colormap back-to-front (single-band). */
  reversed?: boolean;
  /** Output alpha multiplier in [0,1]. Default 1. */
  opacity?: number;
  /** Optional AbortSignal to cancel in-flight tile fetches and renders. */
  signal?: AbortSignal;
}

/** A rendered image: row-major RGBA, `width * height * 4` bytes. */
export interface RenderedImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** A level descriptor from `CogStream.levels_json()`. */
export interface LevelInfo {
  level: number;
  width: number;
  height: number;
  tile_width: number;
  tile_height: number;
  tiles_x: number;
  tiles_y: number;
  bands: number;
  bits_per_sample: number;
  sample_format: string;
  compression: string;
}

/** An opened COG; renders XYZ tiles in either the 3857 or warp path. */
export declare class CogSource {
  /** "3857" (fast affine path) or "warp" (reprojected on the fly). */
  readonly mode: "3857" | "warp";
  /** Human-readable CRS label, e.g. "EPSG:3857" or "warped from +proj=aea". */
  readonly crsLabel: string;
  /** Overview levels, finest first. */
  readonly levels: LevelInfo[];
  /** WGS84 bounds [minLon, minLat, maxLon, maxLat] for fitBounds. */
  readonly boundsLonLat: number[];
  /** True when the band is paletted (categorical) and rendered via its table. */
  readonly hasPalette: boolean;
  /** True when the file is stored bottom-up (positive Y pixel size: row 0 is
   * the southern edge). Reads mirror the row window and flip it back, so the
   * source renders north-up like any other. */
  readonly flipY: boolean;
  /** True when some level's pixels are read through geotiff.js rather than
   * the wasm streaming decoder: planar layouts, big-endian samples, bottom-up
   * files, and codecs the wasm decoder lacks (LERC, ZSTD). */
  readonly readsViaGeoTiff: boolean;
  /** Whether `level` is read through geotiff.js. Overviews may be compressed
   * differently from the base image (GDAL's OVERVIEW_COMPRESS). */
  levelReadsViaGeoTiff(level: number): boolean;
  /** Render an XYZ tile to a 256x256 RGBA buffer, or null if empty. (Paletted
   * tiles are a `Uint8ClampedArray`; continuous tiles are the wasm `render()`
   * `Uint8Array`.)
   *
   * Also null when the tile would need more source pixels than one read allows,
   * which happens on a large raster with no overviews: full resolution is the
   * only thing there is to read, so a zoomed-out tile would pull in the whole
   * image. Zooming in shrinks the window until it fits. */
  renderTileRGBA(
    z: number,
    x: number,
    y: number,
    opts?: RenderOptions,
  ): Promise<Uint8Array | Uint8ClampedArray | null>;
  /** Render an XYZ tile to PNG bytes (empty Uint8Array for a blank tile). */
  renderTilePNG(z: number, x: number, y: number, opts?: RenderOptions): Promise<Uint8Array>;

  // TiTiler-style read API.

  /** Dataset info (bounds, bands, dtype, nodata, overviews, min/maxzoom, ...). */
  info(): Record<string, unknown>;
  /** Dataset info as a GeoJSON Feature (bbox polygon + info properties). */
  infoGeoJSON(): Record<string, unknown>;
  /** Mapbox TileJSON document. */
  tilejson(opts?: {
    tilesUrl?: string;
    minzoom?: number;
    maxzoom?: number;
    scheme?: string;
  }): Record<string, unknown>;
  /** Band value(s) at a WGS84 lon/lat. `bidx` is 1-based; default all bands. */
  point(
    lon: number,
    lat: number,
    opts?: { bidx?: number[] },
  ): Promise<{ coordinates: [number, number]; values: number[]; band_names: string[]; outside?: boolean }>;
  /** Per-band statistics from a decimated overview (≤ `maxSize` px wide). A
   *  raster without a small enough level (no overviews) is sampled from an even
   *  spread of windows totalling about `maxSize`² pixels instead. Pass 1-based
   *  `bidx` to compute statistics only for selected bands. */
  statistics(opts?: { maxSize?: number; bidx?: number[] }): Promise<Record<string, Record<string, unknown>>>;

  /** Render a preview of the whole dataset (≈ `/cog/preview`). */
  preview(
    opts?: RenderOptions & { maxSize?: number; width?: number; height?: number },
  ): Promise<RenderedImage>;
  /** Render a WGS84 bbox `[minLon, minLat, maxLon, maxLat]` region (≈ `/cog/bbox`). */
  bbox(
    bbox: [number, number, number, number],
    opts?: RenderOptions & { maxSize?: number; width?: number; height?: number },
  ): Promise<RenderedImage>;
  /** {@link preview} encoded as PNG bytes. */
  previewPNG(
    opts?: RenderOptions & { maxSize?: number; width?: number; height?: number },
  ): Promise<Uint8Array>;
  /** {@link bbox} encoded as PNG bytes. */
  bboxPNG(
    bbox: [number, number, number, number],
    opts?: RenderOptions & { maxSize?: number; width?: number; height?: number },
  ): Promise<Uint8Array>;
}

/** Names of the built-in single-band colormaps. */
export declare function colormaps(): string[];

/**
 * Set (or, with null, clear) a hook that adjusts each COG's source CRS
 * definition before it is used to warp tiles, for example to add a datum
 * shift (`+towgs84`) the EPSG tables leave out. It receives the proj4
 * definition (a `+proj=...` string or WKT) and the COG's geo keys, and returns
 * the definition to use; returning nothing keeps the original. Applies to COGs
 * opened after the call.
 */
export declare function setSourceCrsResolver(
  fn: ((def: string, geoKeys: Record<string, unknown>) => string | null | undefined) | null,
): void;

/** Initialize the wasm modules (idempotent). Resolve before `openCog`. */
export declare function init(): Promise<unknown>;

/**
 * Open a COG and return a {@link CogSource} ready to render XYZ tiles. Pass a URL
 * string (read via HTTP range), a Blob / File (read via ranged slices, so
 * multi-GB local rasters never load whole), or in-memory bytes.
 *
 * Plain (non-COG) GeoTIFFs open too: their directory sits after the pixel data
 * rather than at the front, and it is read from there. They usually carry no
 * overviews, though, so a zoomed-out view of a very large one renders blank
 * rather than reading the whole raster — see {@link CogSource.renderTileRGBA}.
 */
export declare function openCog(source: string | ArrayBuffer | Uint8Array | Blob): Promise<CogSource>;

/**
 * Widen the byte window `[start, end)` so it covers `want`, the offset a header
 * parse said it still needed, growing in whichever direction the miss lies.
 * Returns `null` when `want` already falls inside the window.
 */
export declare function widenHeaderWindow(
  start: number,
  end: number,
  want: number,
  pad?: number,
): { start: number; end: number } | null;

/**
 * Which decoder reads tiles in a given compression, as reported by
 * `LevelInfo.compression`: `"wasm"` (whitebox-wasm), `"geotiff"` (geotiff.js,
 * used for LERC and ZSTD), or `null` when neither can. `openCog` rejects with
 * {@link unsupportedCompressionMessage} for the `null` case. `directZstd`
 * (default true) says whether the installed geotiff.js registers TIFF code
 * 50000: 3.x does, 2.x does not.
 */
export declare function compressionDecoder(
  compression: string | undefined,
  options?: { directZstd?: boolean },
): "wasm" | "geotiff" | null;
/** Parse a `LevelInfo.compression` string into its TIFF code and a readable name. */
export declare function parseCompression(compression: string | undefined): { code: number | null; name: string };
/** The message `openCog` rejects with for a codec no decoder handles. */
export declare function unsupportedCompressionMessage(
  compression: string | undefined,
  options?: { directZstd?: boolean },
): string;

/**
 * Where lerc's `lerc-wasm.wasm` is served from, for the mask-aware LERC
 * decoder. lerc resolves it relative to its own module URL, which bundlers
 * that hash assets or pre-bundle dependencies do not always rewrite; pass the
 * URL your bundler resolves for the asset (Vite:
 * `import lercWasmUrl from "lerc/lerc-wasm.wasm?url"`). Call before the first
 * LERC COG opens. `null`/omitted restores lerc's own resolution.
 */
export declare function configureLercDecoder(options?: { wasmUrl?: string | URL | null }): void;

/** Encode an RGBA buffer to PNG bytes (browser; uses OffscreenCanvas).
 *  Defaults to 256x256 when `width`/`height` are omitted. */
export declare function rgbaToPng(
  rgba: Uint8Array | Uint8ClampedArray,
  width?: number,
  height?: number,
): Promise<Uint8Array>;

/** Minimal shape of the maplibre-gl module needed to register a protocol. */
export interface MapLibreLike {
  addProtocol(
    name: string,
    handler: (params: { url: string }, abortController?: AbortController) => Promise<{ data: Uint8Array }>,
  ): void;
}

/**
 * Register a MapLibre custom protocol (e.g. `cog://{z}/{x}/{y}`). `resolve()` is
 * called per tile and returns the active source + render settings.
 */
export declare function registerCogProtocol(
  maplibregl: MapLibreLike,
  name: string,
  resolve: () => { source: CogSource | null; render?: RenderOptions } | null,
): void;
