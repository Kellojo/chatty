/**
 * Shared metrics for the OpenUI form controls, so a program mixing them reads
 * as one form: the app's button height (36px, 40px on touch), pill-shaped
 * one-line fields with a visible border on a white fill (the page's warm grey,
 * or a soft fill alone, looks disabled), the value in the text colour (only a
 * placeholder is muted), and one selected style for every kind of choice (a
 * SegmentedControl keeps the lighter raised thumb of a segmented track).
 * Applied in the OpenUI wrappers only: the app's own `ui` kit stays as it is.
 */

/**
 * A one-line field (Input, Select, DatePicker): bordered, full width up to a sensible cap, and
 * the full width inside a Card (as a TextArea next to it). `openui-field` lets a Form lift the
 * cap anywhere, so its fields share one column.
 */
export const FIELD =
	'openui-field h-9 w-full sm:max-w-xs sm:in-data-openui-card:max-w-none border-input bg-card text-foreground placeholder:text-muted-foreground/70 dark:bg-input/30 pointer-coarse:h-10';

/**
 * A multi-line field (TextArea): the same border, fill and text colour. Grows with its text, and
 * shows the resize grip so a reader can make it taller by hand too.
 */
export const FIELD_AREA =
	'field-sizing-content resize-y border-input bg-card text-foreground placeholder:text-muted-foreground/70 dark:bg-input/30';

/**
 * A Button with a label of any length: wraps rather than overflowing, at least the field height.
 * Its fill runs under the (transparent) border, so its edge lines up with a field's above it.
 */
export const BUTTON =
	'bg-clip-border h-auto min-h-9 w-fit max-w-full py-1.5 text-center wrap-break-word whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-10';

/**
 * A ghost Button or IconButton: a faint resting fill and the label in the text colour at a firmer
 * weight, so it reads as a control, not prose; the full muted fill on hover.
 */
export const GHOST =
	'bg-muted/50 font-semibold text-foreground hover:bg-muted dark:bg-foreground/6 dark:hover:bg-foreground/12';

/** An outline Button or IconButton: a firmer border than the kit's, so it doesn't pass for a secondary one. */
export const OUTLINE = 'border-foreground/25';

/**
 * The checked choice of a RadioGroup (pills, cards): a 2px primary
 * border (border + inset ring, so no layout shift and the focus ring still shows) on a
 * faint tint. The primary is near-black in light mode, so a tint alone would read as
 * plain grey; the border carries the state.
 */
export const CHOICE_CHECKED =
	'aria-checked:border-primary aria-checked:inset-ring-1 aria-checked:inset-ring-primary aria-checked:bg-primary/5 aria-checked:text-foreground dark:aria-checked:bg-primary/10';

/**
 * The checked segment of a SegmentedControl: a raised thumb on the track, with a 1px border (a
 * lighter fill and firmer border in dark mode, where a shadow doesn't show).
 */
export const SEGMENT_CHECKED =
	'aria-checked:border-foreground/15 aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-sm dark:aria-checked:border-foreground/20 dark:aria-checked:bg-foreground/15';

/**
 * The selected Pressable tile, keyed on `data-selected`: the same 2px primary border, on the
 * card fill (no tint, which would swallow a tinted Stat inside).
 */
export const CHOICE_SELECTED =
	'data-selected:border-primary data-selected:inset-ring-1 data-selected:inset-ring-primary';
