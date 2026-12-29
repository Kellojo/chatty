/**
 * Widths (px) the image routes scale down to with `?w=`. The canvas uses them on phones and
 * tablets, where a zoomed-out board of full-size photos needs more memory than iOS gives a tab.
 */
export const IMAGE_WIDTHS = { overview: 240, far: 480, mid: 800, near: 1280 } as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[keyof typeof IMAGE_WIDTHS];
