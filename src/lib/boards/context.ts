// What the canvas sends with a chat turn: the selection and the visible area (PLAN.md §6.2).
import { z } from 'zod';
import { itemIdSchema } from './ops.js';

export const boardContextSchema = z.object({
	selected: z.array(itemIdSchema).max(50).default([]),
	viewport: z
		.object({
			x: z.number().finite(),
			y: z.number().finite(),
			w: z.number().finite().positive(),
			h: z.number().finite().positive()
		})
		.optional()
});
export type BoardContext = z.infer<typeof boardContextSchema>;
