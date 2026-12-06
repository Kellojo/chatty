import { ICON_NAMES, type IconName } from '$lib/openui/defs/layout-text.js';

const KNOWN = new Set<string>(ICON_NAMES);

/** Other names models reach for, and lucide's older names, for icons in the set. */
const ALIASES: Record<string, IconName> = {
	home: 'house',
	alert: 'triangle-alert',
	warning: 'triangle-alert',
	'alert-triangle': 'triangle-alert',
	'alert-circle': 'circle-alert',
	error: 'circle-x',
	'x-circle': 'circle-x',
	success: 'circle-check',
	'check-circle': 'circle-check',
	'circle-check-big': 'circle-check',
	close: 'x',
	location: 'map-pin',
	pin: 'map-pin',
	edit: 'pencil',
	delete: 'trash',
	'trash-2': 'trash',
	'bar-chart': 'chart-column',
	'chart-bar': 'chart-column',
	idea: 'lightbulb',
	email: 'mail',
	message: 'message-circle',
	chat: 'message-circle',
	gear: 'settings',
	cart: 'shopping-cart',
	book: 'book-open',
	work: 'briefcase',
	fire: 'flame',
	water: 'droplet',
	time: 'clock',
	date: 'calendar',
	train: 'train-front',
	food: 'utensils',
	restaurant: 'utensils',
	temperature: 'thermometer',
	rain: 'cloud-rain',
	weather: 'cloud',
	sparkle: 'sparkles',
	person: 'user',
	gym: 'dumbbell',
	workout: 'dumbbell',
	photo: 'image'
};

/**
 * The set's icon for a model-written name, or null. "MapPin", "map_pin",
 * "map pin" and "MapPinIcon" all mean "map-pin".
 */
export function iconName(value: unknown): IconName | null {
	if (typeof value !== 'string') return null;
	const name = value
		.trim()
		.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
		.toLowerCase()
		.replace(/[\s_]+/g, '-')
		.replace(/-?icon$/, '');
	if (KNOWN.has(name)) return name as IconName;
	return ALIASES[name] ?? null;
}
