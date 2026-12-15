export interface Box {
  top: number;
  bottom: number;
  height: number;
}

/** The always-visible header ends above the disc. */
export function headerClearsDisc(header: Box, disc: Box): boolean {
  return header.height > 0 && disc.top >= header.bottom - 0.5;
}

/** The compact label sits under its disc. A hidden label (no box) is clear too. */
export function labelClearsDisc(disc: Box, label: Box): boolean {
  if (!(label.height > 0)) return true;
  return label.top >= disc.bottom - 0.5;
}

/** The number and icon stay inside the disc, with a gap so they do not touch the stroke. */
export function contentFitsDisc(disc: Box, content: Box, inset = 0): boolean {
  if (!(content.height > 0)) return false;
  return content.top >= disc.top + inset && content.bottom <= disc.bottom - inset;
}

/**
 * A card composited on a light desktop stays near-black.
 * Channels are 0–255. Grey from a washed-out transparent black fails this.
 */
export function cardStaysDark(red: number, green: number, blue: number, maxChannel = 42): boolean {
  return red <= maxChannel && green <= maxChannel && blue <= maxChannel;
}
