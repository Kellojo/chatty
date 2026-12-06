import { describe, expect, it } from 'vitest';
import { toMapMarkers } from './map-markers.js';

describe('toMapMarkers', () => {
	it('keeps written-out markers as they are', () => {
		const markers = [{ name: 'A', lat: 1, lng: 2, rating: 4.5 }];
		expect(toMapMarkers(markers)).toEqual(markers);
	});

	it('turns search_places places into markers', () => {
		const places = [
			{ name: 'A', coordinates: [38.7, -9.1], rating: '4.6/5 (812 reviews)', phone: '+351' },
			{ name: 'B', coordinates: [38.8, -9.2], rating: '8.8/10' },
			{ name: 'C', coordinates: [38.9, -9.3], openNow: true }
		];
		expect(toMapMarkers({ places })).toEqual([
			{ name: 'A', lat: 38.7, lng: -9.1, rating: 4.6, reviewCount: 812, phone: '+351' },
			{ name: 'B', lat: 38.8, lng: -9.2, rating: 4.4 },
			{ name: 'C', lat: 38.9, lng: -9.3, openNow: true }
		]);
		expect(toMapMarkers(places)).toHaveLength(3);
	});

	it('reads {markers}, and finds none in anything else', () => {
		expect(toMapMarkers({ markers: [{ name: 'A', lat: 1, lng: 2 }] })).toHaveLength(1);
		expect(toMapMarkers({ __pendingToolResult: true })).toEqual([]);
		expect(toMapMarkers(null)).toEqual([]);
		expect(toMapMarkers('Places via Google')).toEqual([]);
	});

	it('leaves a place without usable coordinates for the widget to drop', () => {
		const place = { name: 'X', coordinates: ['north', 1] };
		expect(toMapMarkers([place])).toEqual([place]);
	});
});
