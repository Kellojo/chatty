/**
 * Travel widgets, drawn by the app's own cards (`components/ai/markdown/`).
 * Taught by the extras skill: trips come up too rarely to pay for a flight's
 * many fields in every system prompt.
 */
import type { DefinedComponent } from '@openuidev/lang-core';
import { z } from 'zod';
import { def } from '../schema.js';

// Plain records with the shape in the description: a stricter schema would have the OpenUI
// parser drop a leg it can't read, leaving half a round trip at the full price. The widget's
// own parser (`flights-payload.ts`) rejects that option instead, and reads near misses.
const Flights = def(
	'Flights',
	'one, or options to compare: {legs: [{from, to, depart?, arrive?, airline?, flight?, duration?, stops?: 0 (direct)|[{airport, layover?}]}], price?, cabin?, bags?, url?, notes?}; legs: outbound, return; airports "Berlin (BER)"; times local "2026-12-18T06:55"; unknown: omit, never guess',
	z.object({ flights: z.array(z.record(z.string(), z.unknown())), title: z.string().optional() })
);

export const travelComponents: DefinedComponent[] = [Flights];

export const travelGroups: { name: string; components: string[] }[] = [
	{ name: 'Widgets', components: ['Flights'] }
];
