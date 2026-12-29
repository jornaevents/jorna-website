// A listing's pin on a small map, for the admin review (backend DECISIONS
// #77). OpenStreetMap tiles as plain images: the site's CSP allows any https
// image but no frames, so an embedded map can't be used. Three by three tiles
// around the pin, cropped to the box, with the pin drawn on top.

const TILE = 256;
const ZOOM = 12;

function tileXY(lat: number, lng: number) {
  const n = 2 ** ZOOM;
  const x = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function PinMap({
  latitude,
  longitude,
  width = 320,
  height = 200,
}: {
  latitude: number | null;
  longitude: number | null;
  width?: number;
  height?: number;
}) {
  if (latitude == null || longitude == null) {
    return (
      <div
        style={{ width, height }}
        className="grid place-items-center rounded-xl border border-dashed border-card-edge bg-panel text-sm text-ink-faint"
      >
        No pin yet
      </div>
    );
  }
  const { x, y } = tileXY(latitude, longitude);
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  // Where the pin falls inside the 3×3 block, then shift the block so the pin is centered.
  const px = (x - tx + 1) * TILE;
  const py = (y - ty + 1) * TILE;
  const left = width / 2 - px;
  const top = height / 2 - py;
  const tiles = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      tiles.push(
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${dx},${dy}`}
          src={`https://tile.openstreetmap.org/${ZOOM}/${tx + dx}/${ty + dy}.png`}
          alt=""
          width={TILE}
          height={TILE}
          style={{ position: "absolute", left: left + (dx + 1) * TILE, top: top + (dy + 1) * TILE }}
        />,
      );
    }
  }
  return (
    <div className="grid gap-1">
      <div style={{ width, height }} className="relative overflow-hidden rounded-xl border border-card-edge bg-panel">
        {tiles}
        <span
          aria-hidden="true"
          style={{ left: width / 2 - 8, top: height / 2 - 8 }}
          className="absolute size-4 rounded-full border-2 border-white bg-maroon shadow"
        />
      </div>
      <p className="text-xs text-ink-faint">
        {latitude.toFixed(4)}, {longitude.toFixed(4)} ·{" "}
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=15/${latitude}/${longitude}`}
        >
          Open map
        </a>{" "}
        · © OpenStreetMap
      </p>
    </div>
  );
}
