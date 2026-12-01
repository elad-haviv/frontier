/**
 * Regions, on the surface: pick an area of the map, say how big and how fine, and open it as a
 * region (a finer map that stays true to the surface), or open one that is already made. The
 * regions of the world show on the surface map as dashed outlines.
 */
import { Crosshair } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useDialogs } from "../../../components/Dialogs.tsx";
import type { Vec3 } from "../../../wizard/index.ts";
import {
  DETAILS,
  REGION_SIZES,
  type AreaSummary,
  type RegionInput,
  areaText,
} from "../../../wizard/region/index.ts";
import type { TravelPlace } from "../../../wizard/travel/index.ts";
import { Seg } from "../Seg.tsx";
import { showMap } from "../story/pickUi.ts";
import { type RegionUi, setRegionUi } from "./store.ts";

export function RegionsPanel({
  regions,
  places,
  ui,
  ready,
  area,
  onOpen,
  onCreate,
  onRemove,
}: {
  regions: readonly RegionInput[];
  /** What the area picked holds (land, towns, roads, states), or null before it is known. */
  area?: AreaSummary | null;
  places: readonly TravelPlace[];
  ui: RegionUi;
  ready: boolean;
  onOpen: (id: string) => void;
  /** Makes the region from the draft and opens it. */
  onCreate: (centre: Vec3, widthKm: number, n: number) => void;
  onRemove: (id: string) => void;
}) {
  const dialogs = useDialogs();
  const d = ui.draft;
  const size = d ? REGION_SIZES.find((s) => s.id === d.size)! : null;
  const detail = d ? DETAILS.find((s) => s.id === d.detail)! : null;
  return (
    <section className="ww-controls rg-panel" aria-labelledby="rg-h">
      <h2 id="rg-h" tabIndex={-1}>
        Regions
      </h2>
      <p className="ww-hint">
        A region is a finer map of an area of the surface, the size of a kingdom or a province,
        where most stories happen. It keeps the surface&rsquo;s coast, heights, climate, rivers,
        borders, roads and places, and adds detail, villages, small roads, fields and forts.
      </p>
      {!ready && (
        <p className="ww-stale-note">
          Build the world first: heights, climate, water and biomes are needed.
        </p>
      )}
      <div className="rg-pick">
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={ui.picking}
          disabled={!ready}
          data-pickbtn="region"
          onClick={() => {
            setRegionUi({ picking: !ui.picking });
            if (!ui.picking) showMap();
          }}
        >
          <Icon icon={Crosshair} size="sm" />{" "}
          {ui.picking ? "Click the map…" : "Pick an area on the map"}
        </button>
        <label className="rg-centre">
          <span>or centre it on</span>
          <select
            value=""
            disabled={!ready || places.length === 0}
            onChange={(e) => {
              const p = places.find((x) => x.id === e.target.value);
              if (p)
                setRegionUi({
                  picking: false,
                  draft: {
                    centre: p.position,
                    size: d?.size ?? "kingdom",
                    detail: d?.detail ?? "normal",
                  },
                });
            }}
          >
            <option value="">a place…</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {ui.picking && (
        <p className="ww-hint">
          Click or tap the middle of the area on the map. Escape or Cancel on the map stops.
        </p>
      )}
      {d && size && detail && (
        <div className="rg-draft" role="group" aria-label="The area picked">
          <h3>The area picked</h3>
          <Seg
            label="Size"
            className="ww-seg st-seg"
            items={REGION_SIZES.map((s) => ({
              id: s.id,
              text: s.title,
              on: d.size === s.id,
              title: s.about,
              onClick: () => setRegionUi({ draft: { ...d, size: s.id } }),
            }))}
          />
          <p className="ww-hint">{size.about}</p>
          <Seg
            label="Detail"
            className="ww-seg st-seg"
            items={DETAILS.map((s) => ({
              id: s.id,
              text: s.title,
              on: d.detail === s.id,
              onClick: () => setRegionUi({ draft: { ...d, detail: s.id } }),
            }))}
          />
          <p className="ww-hint">
            {detail.n} by {detail.n} cells of about {Math.round((size.km / detail.n) * 10) / 10} km.
            Finer takes a little longer to make.
          </p>
          {area && (
            <p className="rg-area" data-testid="region-area">
              {areaText(area)}
            </p>
          )}
          {area && area.land < 0.3 && (
            <p className="ww-stale-note" data-testid="region-sea-warning">
              Mostly sea: move it onto the coast?
            </p>
          )}
          <p className="ww-hint rg-inherit">
            Coast, heights, climate, rivers, borders, towns and main roads come from the world map
            and follow it when it changes. Villages, small roads, fields and forts are made here.
            Your edits in the region are kept.
          </p>
          <div className="rg-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                onCreate(d.centre, size.km, detail.n);
                setRegionUi({ draft: null, picking: false });
              }}
            >
              Open as a region
            </button>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => setRegionUi({ draft: null, picking: false })}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {regions.length === 0 ? (
        !d && <p className="ww-hint rg-empty">No regions yet. Pick an area to open the first.</p>
      ) : (
        <ul className="rg-list" aria-label="Regions of this world">
          {regions.map((r) => (
            <li key={r.id}>
              <div>
                <b>{r.name}</b>
                <span>
                  {" "}
                  {r.widthKm.toLocaleString("en")} km across, {r.n <= 96 ? "normal" : "fine"} detail
                  ({Math.round((r.widthKm / r.n) * 10) / 10} km)
                </span>
              </div>
              <button type="button" className="ww-ghost" onClick={() => onOpen(r.id)}>
                Open
              </button>
              <button
                type="button"
                className="ww-ghost"
                aria-label={`Remove ${r.name}`}
                onClick={async () => {
                  const ok = await dialogs.confirm({
                    title: `Remove ${r.name}?`,
                    body: "The region's own work (villages you moved, places you added or locked, its story statements) goes with it. You can undo this.",
                    action: "Remove",
                    danger: true,
                  });
                  if (ok) onRemove(r.id);
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="ww-hint st-later">
        <b>Coming later:</b> a map of a fort, monastery or ruin (a settlement opens as a site now),
        the timeline in a region, and sending a region&rsquo;s changes up to the surface as
        proposals.
      </p>
    </section>
  );
}
