import { describe, expect, it } from 'vitest';
import {
	alertSignal,
	MAX_ALERT_MESSAGE,
	NOTHING_NEW_SIGNAL,
	parseRunAlert,
	withoutAlertSignal
} from './agent-alerts.js';

describe('parseRunAlert', () => {
	it('reads the two signals, and their absence', () => {
		expect(parseRunAlert(`Report\n${alertSignal('New low', '€1,780 | 2 adults')}`)).toEqual({
			kind: 'alert',
			text: { title: 'New low', message: '€1,780 | 2 adults' }
		});
		expect(parseRunAlert(`Report\n${NOTHING_NEW_SIGNAL}`)).toEqual({ kind: 'nothing-new' });
		expect(parseRunAlert('Report')).toEqual({ kind: 'unreported' });
	});

	it('lets the last signal count', () => {
		const reply = `${NOTHING_NEW_SIGNAL}\nWait, one more.\n${alertSignal('Review', 'new')}`;
		expect(parseRunAlert(reply).kind).toBe('alert');
	});

	it('accepts sloppy spacing and a missing title, and ignores an empty alert', () => {
		expect(parseRunAlert('<!--chatty-alert:\n Just\nthis -->')).toEqual({
			kind: 'alert',
			text: { title: 'Just this', message: '' }
		});
		expect(parseRunAlert('<!-- chatty-alert: | -->')).toEqual({ kind: 'unreported' });
	});

	it('keeps an arrow in the text, and what follows the signal', () => {
		const signal = alertSignal('Price', '€2000 --> €1780');
		expect(parseRunAlert(signal)).toMatchObject({ text: { message: '€2000 --> €1780' } });
		expect(withoutAlertSignal(`Report\n${signal}`)).toBe('Report');
		expect(withoutAlertSignal(`${NOTHING_NEW_SIGNAL} Bye`)).toBe(' Bye');
	});

	it('cuts long text', () => {
		const alert = parseRunAlert(alertSignal('t', 'x'.repeat(1000)));
		expect(alert.kind === 'alert' && alert.text?.message.length).toBe(MAX_ALERT_MESSAGE);
	});
});

describe('withoutAlertSignal', () => {
	it('removes the signal only', () => {
		expect(withoutAlertSignal(`Report <!-- note -->\n\n${NOTHING_NEW_SIGNAL}`)).toBe(
			'Report <!-- note -->'
		);
	});

	it('hides a signal that is still streaming in', () => {
		const signal = alertSignal('New low', '€1,780');
		for (let n = 2; n <= signal.length; n++) {
			expect(withoutAlertSignal(`Report\n\n${signal.slice(0, n)}`)).toBe('Report');
		}
		expect(withoutAlertSignal('a <!-- other')).toBe('a <!-- other');
		expect(withoutAlertSignal('`<!-- chatty-alert` starts it\nMore')).toContain('More');
	});
});
