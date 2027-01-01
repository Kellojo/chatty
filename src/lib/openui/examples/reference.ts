/**
 * How this app's OpenUI library compares with the reference React library it
 * was rebuilt from (`@openuidev/intelligent-ui-library`: 52 components, 59
 * functions), for the Interactive UI gallery. `reference.spec.ts` checks every
 * Built or Adapted name exists in `openuiLibrary`.
 */

/** Built: as in the reference. Adapted: built with a difference. Ours: no reference counterpart. */
export type ReferenceStatus = 'built' | 'adapted' | 'ours';

export interface ReferenceEntry {
	name: string;
	/** The reference library's group. */
	group: string;
	status: ReferenceStatus;
	note?: string;
}

const PALETTE_NOTE = 'Colours: the app palette plus CSS colours (no purple/pink/chart palette)';

const built = (group: string, names: string[]): ReferenceEntry[] =>
	names.map((name) => ({ name, group, status: 'built' }));

const adapted = (group: string, name: string, note: string): ReferenceEntry => ({
	name,
	group,
	status: 'adapted',
	note
});

/** Every reference component, in the reference's groups. */
export const REFERENCE_COMPONENTS: ReferenceEntry[] = [
	...built('Layout', ['Col', 'Row']),
	adapted('Layout', 'Box', PALETTE_NOTE),
	...built('Layout', ['Grid', 'Card', 'Carousel', 'Popover', 'Divider', 'Spacer']),
	...built('Text', ['Title', 'Text', 'Caption', 'Label', 'Badge', 'Link', 'List', 'ListItem']),
	...built('Text', ['Markdown', 'Quote', 'Code', 'Math']),
	...built('Inputs', ['Button', 'IconButton']),
	adapted('Inputs', 'Pressable', 'No free-form padding, background or radius'),
	...built('Inputs', ['Input', 'TextArea', 'Select', 'SegmentedControl', 'Slider', 'Checkbox']),
	...built('Inputs', ['RadioGroup']),
	adapted('Inputs', 'DatePicker', 'A native date field'),
	...built('Inputs', ['Timer']),
	adapted('Inputs', 'Form', 'Values are passed via the action; no field validation rules'),
	adapted('Media & data', 'Image', 'Remote images load only after a click'),
	adapted('Media & data', 'Icon', `A curated set of 68 lucide icons. ${PALETTE_NOTE}`),
	...built('Media & data', ['Table', 'Chart']),
	adapted(
		'Media & data',
		'YouTube',
		'Click-to-load via youtube-nocookie; the app’s CSP blocks the embed for now (needs frame-src), so only “Open on YouTube” works'
	),
	...built('Play', ['Flashcard', 'Celebration']),
	...built('Drawing', ['Svg', 'G', 'Circle', 'Ellipse', 'Rect', 'Line', 'Path', 'Polyline']),
	...built('Drawing', ['Polygon', 'SvgText']),
	adapted('Drawing', 'HtmlView', 'Static HTML and CSS only: no scripts or network, sandboxed')
];

/** Components with no reference counterpart. */
export const OURS_ONLY_COMPONENTS: ReferenceEntry[] = [
	{ name: 'Stat', group: 'Text', status: 'ours', note: 'A key figure with an optional delta' },
	{
		name: 'Checklist',
		group: 'Text',
		status: 'ours',
		note: 'Items to tick off that keep their own ticks, so no $variable per item'
	},
	...[
		'Weather',
		'Map',
		'Events',
		'Email',
		'Flights',
		'Todos',
		'Clock',
		'Calc',
		'Memory',
		'Agent',
		'Chats',
		'Links',
		'Mealplan',
		'File'
	].map((name): ReferenceEntry => ({
		name,
		group: 'Widgets',
		status: 'ours',
		note: 'One of the app’s rich cards'
	}))
];

/** Reference functions built with a difference; every other one matches. */
export const REFERENCE_FUNCTION_NOTES: Record<string, string> = {
	Format: 'Arguments are (value, decimals?, kind?, currency?): the order differs from the reference'
};

/** How many functions the reference library has; all are built here. */
export const REFERENCE_FUNCTION_COUNT = 59;

/** Functions with no reference counterpart. */
export const OURS_ONLY_FUNCTIONS: ReferenceEntry[] = [
	{
		name: 'Tool',
		group: 'Functions',
		status: 'ours',
		note: 'Reads a tool’s result from the same reply'
	}
];
