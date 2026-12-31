/** Shared sizing helpers for the guest-portal home 2×2 destination tiles. */

export const GUEST_HOME_TILE_GAP_PX = 12;
export const GUEST_HOME_TILE_MIN_HEIGHT_PX = 140;
export const GUEST_HOME_TILE_TARGET_HEIGHT_PX = 146;

export type TileBox = {
  width: number;
  height: number;
};

/** True when every visible tile matches within `tolerance` CSS pixels. */
export function guestHomeTilesAreEqual(boxes: TileBox[], tolerance = 1): boolean {
  if (boxes.length === 0) return true;
  const width = boxes[0]!.width;
  const height = boxes[0]!.height;
  return boxes.every(
    (box) => Math.abs(box.width - width) <= tolerance && Math.abs(box.height - height) <= tolerance
  );
}

/** Shared height for every visible home tile: the tallest measured card. */
export function sharedGuestHomeTileHeight(heights: number[]): number {
  const max = heights.reduce((current, value) => Math.max(current, value), 0);
  return Math.max(GUEST_HOME_TILE_MIN_HEIGHT_PX, Math.ceil(max));
}
