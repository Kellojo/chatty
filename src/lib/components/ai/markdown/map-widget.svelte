<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import type * as L from 'leaflet';
	import './map-widget.css';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import StarIcon from '@lucide/svelte/icons/star';
	import NavigationIcon from '@lucide/svelte/icons/navigation';
	import RouteIcon from '@lucide/svelte/icons/route';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import WidgetCard from './widget-card.svelte';
	import { cn } from '$lib/utils.js';
	import { OSM_TILE_ORIGIN } from '$lib/map-tiles.js';
	import { getPrivateChat } from '$lib/private-context.js';
	// Google's official attribution asset, unmodified (its terms forbid changing it).
	import googleMapsLogo from '$lib/assets/google-maps-logo.svg';

	type Marker = {
		name?: string;
		lat: number;
		lng: number;
		address?: string;
		phone?: string;
		website?: string;
		rating?: number;
		/** How many reviews the rating is from. */
		reviewCount?: number;
		notes?: string;
		summary?: string;
		openNow?: boolean;
		photos?: Photo[];
		reviews?: Review[];
	};

	type Photo = { url: string; author?: string; authorUrl?: string };

	type Review = {
		author?: string;
		authorUrl?: string;
		rating?: number;
		when?: string;
		text: string;
	};

	type Payload = {
		title?: string;
		center?: [number, number];
		zoom?: number;
		markers: Marker[];
		/** Join the places in order with a line (straight: no routing service). */
		route?: boolean;
	};

	type Props = {
		code: string;
		isIncomplete: boolean;
	};

	let { code, isIncomplete }: Props = $props();

	let mapEl: HTMLDivElement | undefined = $state();
	let listEl: HTMLDivElement | undefined = $state();
	let leaflet: typeof import('leaflet') | null = null;
	let map: L.Map | null = null;
	let layer: L.LayerGroup | null = null;
	let initialized = $state(false);

	// With a Google Maps key, Google's terms want its places on a Google map:
	// the server proxies Google's tiles. Outside the app layout, fall back to OSM.
	const google = $derived(page.data?.mapTiles === 'google');

	// In a private chat the map's tiles and place photos (which reveal the area
	// to the tile server / Google) only load once the user asks for them.
	const isPrivateChat = getPrivateChat();
	let tilesAllowed = $state(false);
	const showMap = $derived(tilesAllowed || !isPrivateChat());

	const data = $derived.by((): Payload | null => {
		if (isIncomplete) return null;
		try {
			const parsed = JSON.parse(code) as Payload;
			if (typeof parsed !== 'object' || parsed === null) return null;
			if (!Array.isArray(parsed.markers) || parsed.markers.length === 0) return null;
			for (const m of parsed.markers) {
				if (
					typeof m !== 'object' ||
					m === null ||
					typeof m.lat !== 'number' ||
					typeof m.lng !== 'number' ||
					!Number.isFinite(m.lat) ||
					!Number.isFinite(m.lng)
				)
					return null;
			}
			return parsed;
		} catch {
			return null;
		}
	});

	const markers = $derived(validMarkers());
	// A route joins its stops in order: the list becomes an itinerary beside the map.
	const isRoute = $derived(data?.route === true && markers.length > 1);
	// Straight-line hops between consecutive stops (no routing service), in metres.
	const legs = $derived(
		isRoute ? markers.slice(1).map((m, i) => distanceBetween(markers[i], m)) : []
	);
	const routeLength = $derived(legs.reduce((sum, d) => sum + d, 0));
	// The status line's "No rating yet · Hours unknown" keeps mixed rows level; when no place
	// has either, it would only repeat on every row, so the line is left out.
	// Likewise a photo tile on every row only pays off when some place has a photo.
	const anyPhoto = $derived(showMap && markers.some((m) => (m.photos?.length ?? 0) > 0));
	const anyStatus = $derived(
		markers.some((m) => m.rating !== undefined || m.openNow !== undefined)
	);

	// Phones show the first three places and a "Show all" footer once there are more than
	// four; wide cards show six places (two columns) once there are more than eight.
	const NARROW_ROWS = 3;
	const WIDE_ROWS = 6;
	const collapseNarrow = $derived(markers.length > NARROW_ROWS + 1);
	// A wide itinerary sits beside the map and scrolls instead.
	const collapseWide = $derived(!isRoute && markers.length > WIDE_ROWS + 2);
	let expanded = $state(false);
	const uid = $props.id();

	// The place picked (row or pin click) and the one under the pointer; either lights
	// up its pin and its row in rose.
	let selected = $state<number | null>(null);
	let hovered = $state<number | null>(null);
	const active = $derived(hovered ?? selected);

	/** Classes hiding a row past the collapsed count (at the widths where the list collapses). */
	function rowVisibility(i: number): string | false {
		if (expanded || !collapseNarrow || i < NARROW_ROWS) return false;
		return !collapseWide || i < WIDE_ROWS ? '@max-2xl:hidden' : 'hidden';
	}

	/** The last stop shown in a collapsed itinerary on phones: no connector or leg after it. */
	function cutAfter(i: number): boolean {
		return collapseNarrow && !expanded && i === NARROW_ROWS - 1;
	}

	/** Metres between two points along the earth's surface (haversine). */
	function distanceBetween(a: Marker, b: Marker): number {
		const rad = Math.PI / 180;
		const dLat = (b.lat - a.lat) * rad;
		const dLng = (b.lng - a.lng) * rad;
		const h =
			Math.sin(dLat / 2) ** 2 +
			Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
		return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
	}

	/** "~450 m", "~1.3 km", "~24 km": rounded, since it is a straight line, not a path. */
	function formatDistance(m: number): string {
		if (m < 950) return `~${Math.max(50, Math.round(m / 50) * 50)} m`;
		if (m < 9_950) return `~${(m / 1000).toFixed(1).replace(/\.0$/, '')} km`;
		return `~${Math.round(m / 1000).toLocaleString('en')} km`;
	}

	/** "812", "1.2k", "18k". */
	function formatCount(n: number): string {
		if (n < 1000) return String(n);
		return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
	}

	function validMarkers(): Marker[] {
		if (!data) return [];
		return data.markers
			.filter(
				(m) =>
					Number.isFinite(m.lat) &&
					Number.isFinite(m.lng) &&
					Math.abs(m.lat) <= 90 &&
					Math.abs(m.lng) <= 180
			)
			.map(cleanMarker);
	}

	const text = (v: unknown): string | undefined =>
		typeof v === 'string' && v.trim() ? v.trim() : undefined;

	/** Only http(s) links: the model writes these, so `javascript:` must never reach an href. */
	function webUrl(v: unknown, httpsOnly = false): string | undefined {
		if (typeof v !== 'string') return undefined;
		try {
			const url = new URL(v);
			if (url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:')) return url.href;
		} catch {
			// not a URL
		}
		return undefined;
	}

	// Photos are served by our own server (or inlined as data); a model-supplied external
	// image URL would reveal the viewer to a third party, so anything else is dropped.
	const PHOTO_URL =
		/^(\/api\/maps\/photo\/[A-Za-z0-9_-]+|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/;

	function cleanMarker(m: Marker): Marker {
		const photos = (Array.isArray(m.photos) ? m.photos : [])
			.filter(
				(p): p is Photo =>
					typeof p === 'object' && p !== null && typeof p.url === 'string' && PHOTO_URL.test(p.url)
			)
			.map((p) => ({ url: p.url, author: text(p.author), authorUrl: webUrl(p.authorUrl, true) }));
		const reviews = (Array.isArray(m.reviews) ? m.reviews : [])
			.filter((r): r is Review => typeof r === 'object' && r !== null && !!text(r.text))
			.map((r) => ({
				text: text(r.text) ?? '',
				author: text(r.author),
				authorUrl: webUrl(r.authorUrl, true),
				rating:
					typeof r.rating === 'number' &&
					Number.isFinite(r.rating) &&
					r.rating >= 0 &&
					r.rating <= 5
						? r.rating
						: undefined,
				when: text(r.when)
			}));
		const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
		return {
			...m,
			rating: finite(m.rating) && m.rating >= 0 && m.rating <= 5 ? m.rating : undefined,
			reviewCount:
				finite(m.reviewCount) && m.reviewCount > 0 ? Math.round(m.reviewCount) : undefined,
			website: webUrl(m.website),
			summary: text(m.summary),
			openNow: typeof m.openNow === 'boolean' ? m.openNow : undefined,
			photos,
			reviews
		};
	}

	function escapeHtml(s: string): string {
		return s
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;')
			.replaceAll('"', '&quot;')
			.replaceAll("'", '&#39;');
	}

	/** A place's name; else its address, so a row never reads like a placeholder. */
	function placeName(m: Marker): string {
		return text(m.name) ?? text(m.address) ?? 'Unnamed place';
	}

	function directionsUrl(m: Marker): string {
		return `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}`;
	}

	/** An author name, linked to their profile when there is one. */
	function credit(author: string, url: string | undefined): string {
		const name = escapeHtml(author);
		return url
			? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${name}</a>`
			: name;
	}

	function buildPhoto(m: Marker): string {
		const photo = m.photos?.[0];
		if (!photo) return '';
		const alt = escapeHtml(m.name ? `Photo of ${m.name}` : 'Place photo');
		const caption = photo.author
			? `<figcaption>Photo: ${credit(photo.author, photo.authorUrl)}</figcaption>`
			: '';
		return `<figure class="map-widget-photo"><img src="${escapeHtml(photo.url)}" alt="${alt}" loading="lazy" width="240" height="135">${caption}</figure>`;
	}

	function buildReviews(m: Marker): string {
		const reviews = (m.reviews ?? []).slice(0, 2);
		if (reviews.length === 0) return '';
		const items = reviews.map((r) => {
			const by = [r.author && `— ${credit(r.author, r.authorUrl)}`, r.when && escapeHtml(r.when)]
				.filter(Boolean)
				.join(' · ');
			const meta = [r.rating !== undefined && `★ ${r.rating}`, by].filter(Boolean).join(' ');
			const metaHtml = meta ? `<p class="map-widget-review-meta">${meta}</p>` : '';
			return `<li><p class="map-widget-review-text">${escapeHtml(r.text)}</p>${metaHtml}</li>`;
		});
		return `<ul class="map-widget-reviews" aria-label="Reviews">${items.join('')}</ul>`;
	}

	function buildPopupContent(m: Marker): string {
		const lines: string[] = [];
		if (m.name) lines.push(`<strong>${escapeHtml(m.name)}</strong>`);
		if (m.rating !== undefined)
			lines.push(
				`★ ${m.rating.toFixed(1)}` +
					(m.reviewCount !== undefined ? ` (${formatCount(m.reviewCount)})` : '')
			);
		if (m.openNow !== undefined) lines.push(m.openNow ? 'Open' : 'Closed');
		if (m.summary) lines.push(escapeHtml(m.summary));
		if (m.address) lines.push(escapeHtml(m.address));
		if (m.notes) lines.push(escapeHtml(m.notes));
		const links: string[] = [];
		if (m.website) {
			links.push(
				`<a href="${escapeHtml(m.website)}" target="_blank" rel="noopener noreferrer">Website</a>`
			);
		}
		if (m.phone) {
			links.push(`<a href="tel:${escapeHtml(m.phone)}">Call</a>`);
		}
		links.push(
			`<a href="${directionsUrl(m)}" target="_blank" rel="noopener noreferrer">Directions</a>`
		);
		return (
			buildPhoto(m) +
			`<div>${lines.join('<br>')}</div>` +
			buildReviews(m) +
			`<div>${links.join(' · ')}</div>`
		);
	}

	/** Hide an image that fails to load instead of showing a broken icon. */
	function hideOnError(img: HTMLImageElement): void {
		if (img.complete && img.naturalWidth === 0) img.hidden = true;
		else img.addEventListener('error', () => (img.hidden = true), { once: true });
	}

	// Google requires its copyright line for the area shown, so refresh it as
	// the map moves (debounced; a newer view aborts the request for an older one).
	let attribution = '';
	let attributionTimer: ReturnType<typeof setTimeout> | undefined;
	let attributionRequest: AbortController | undefined;

	function setAttribution(m: L.Map, next: string): void {
		if (next === attribution) return;
		if (attribution) m.attributionControl.removeAttribution(attribution);
		attribution = next;
		m.attributionControl.addAttribution(next);
	}

	function scheduleAttribution(m: L.Map): void {
		clearTimeout(attributionTimer);
		attributionTimer = setTimeout(() => void refreshAttribution(m), 300);
	}

	async function refreshAttribution(m: L.Map): Promise<void> {
		attributionRequest?.abort();
		const request = new AbortController();
		attributionRequest = request;
		const b = m.getBounds();
		const clamp = (v: number, max: number) => String(Math.max(-max, Math.min(max, v)));
		const params = new URLSearchParams({
			zoom: String(Math.round(m.getZoom())),
			north: clamp(b.getNorth(), 90),
			south: clamp(b.getSouth(), 90),
			east: clamp(b.getEast(), 180),
			west: clamp(b.getWest(), 180)
		});
		let copyright = 'Google';
		try {
			const res = await fetch(`/api/maps/attribution?${params}`, { signal: request.signal });
			if (res.ok) {
				const body = (await res.json()) as { copyright?: unknown };
				copyright = text(body.copyright) ?? copyright;
			}
		} catch {
			// fall back to "Google"
		}
		if (request.signal.aborted || map !== m) return;
		setAttribution(m, escapeHtml(copyright));
	}

	async function initMap(): Promise<void> {
		if (!mapEl || map) return;
		// Leaflet touches `window` at module scope, so it must never be
		// statically imported — load it (and its CSS) only in the browser.
		const [leaf, css] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
		void css;
		// Unmounted, or another call got there first, while Leaflet loaded.
		if (!mapEl?.isConnected || map) return;
		leaflet = leaf;
		// Wheel zoom only once the map is engaged, so scrolling the chat past it keeps scrolling.
		// On phones a one-finger swipe should scroll the chat, not pan the map; pinch still zooms.
		map = leaf.map(mapEl, {
			attributionControl: true,
			scrollWheelZoom: false,
			dragging: !leaf.Browser.mobile,
			// Fractional zoom so a compact cluster fills the frame instead of the next whole level.
			zoomSnap: 0.25
		});
		const m = map;
		m.on('click focus', () => m.scrollWheelZoom.enable());
		m.on('blur mouseout', () => m.scrollWheelZoom.disable());
		if (google) {
			leaf.tileLayer('/api/maps/tiles/{z}/{x}/{y}', { maxZoom: 22 }).addTo(map);
			// The outlined logo is the one for busy backgrounds like a map. Leaflet's 10px
			// control margins give the clear space Google asks for (10 / 5 at the bottom).
			const logo = new leaf.Control({ position: 'bottomleft' });
			logo.onAdd = () => {
				const img = leaf.DomUtil.create('img', 'map-widget-google-logo');
				img.src = googleMapsLogo;
				img.alt = 'Google Maps';
				img.draggable = false;
				return img;
			};
			logo.addTo(m);
			setAttribution(m, 'Google');
			m.on('moveend zoomend', () => scheduleAttribution(m));
		} else {
			leaf
				.tileLayer(`${OSM_TILE_ORIGIN.replace('*', '{s}')}/{z}/{x}/{y}.png`, {
					maxZoom: 19,
					attribution:
						'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
				})
				.addTo(map);
		}
		layer = leaf.layerGroup().addTo(map);
		watchSize(m);
		initialized = true;
	}

	// Leaflet measures its container once, at creation, which can be before the card's
	// container-width layout settles (side list or stacked); a stale size leaves an
	// untiled strip. Re-measure whenever the container's size changes, and re-frame the
	// places until the user has moved the map themselves.
	let sizeObserver: ResizeObserver | undefined;
	let userMoved = false;
	function watchSize(m: L.Map): void {
		const el = m.getContainer();
		const moved = () => (userMoved = true);
		for (const type of ['pointerdown', 'wheel', 'keydown']) {
			el.addEventListener(type, moved, { passive: true });
		}
		let frame = 0;
		const resize = () => {
			if (map !== m) return;
			m.invalidateSize({ pan: false });
			if (!userMoved) fitView(false);
		};
		sizeObserver = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(resize);
		});
		sizeObserver.observe(el);
	}

	// The pins as drawn, in list order; bumped after each redraw so the highlight re-applies.
	let pins: L.Marker[] = [];
	let pinsDrawn = $state(0);

	function renderMarkers(): void {
		if (!map || !leaflet) return;
		const leaf = leaflet;
		const group = layer;
		if (!group) return;
		group.clearLayers();
		const all = validMarkers();
		const route = data?.route === true && all.length > 1;
		if (route) {
			// Dotted, since the hops are straight lines rather than a path; each dot sits on a
			// card-coloured ring so it reads on light and dark tiles. Colours come from the CSS.
			const path: L.LatLngTuple[] = all.map((m) => [m.lat, m.lng]);
			const line = { interactive: false, lineCap: 'round', lineJoin: 'round' } as const;
			const dots = '0.1 9';
			leaf
				.polyline(path, { ...line, className: 'map-widget-route-halo', weight: 8, dashArray: dots })
				.addTo(group);
			leaf
				.polyline(path, { ...line, className: 'map-widget-route', weight: 4.5, dashArray: dots })
				.addTo(group);
		}
		pins = all.map((m, i) => {
			const tag = !route ? '' : i === 0 ? 'Start' : i === all.length - 1 ? 'End' : '';
			const icon = leaf.divIcon({
				className: 'map-widget-marker',
				iconSize: [24, 24],
				iconAnchor: [12, 12],
				popupAnchor: [0, -14],
				html:
					`<div class="map-widget-pin"><span>${i + 1}</span></div>` +
					(tag ? `<span class="map-widget-pin-tag">${tag}</span>` : '')
			});
			const label = placeName(m);
			const marker = leaf.marker([m.lat, m.lng], { title: `${i + 1}. ${label}`, icon });
			marker.bindPopup(buildPopupContent(m), { maxWidth: 260 });
			marker.on('popupopen', (e) => {
				e.popup.getElement()?.querySelectorAll('img').forEach(hideOnError);
				selected = i;
				void revealRow(i);
			});
			marker.on('popupclose', () => {
				if (selected === i) selected = null;
			});
			marker.on('mouseover', () => (hovered = i));
			marker.on('mouseout', () => {
				if (hovered === i) hovered = null;
			});
			return marker.addTo(group);
		});
		untrack(() => pinsDrawn++);
		fitView();
	}

	/** Bring a place's row into view (expanding the list if it was cut), without moving the page. */
	async function revealRow(i: number): Promise<void> {
		const row = listEl?.querySelectorAll<HTMLElement>(':scope > ol > li')[i];
		if (!row) return;
		if (row.offsetParent === null) {
			expanded = true;
			await tick();
		}
		const list = listEl;
		if (!list || list.scrollHeight <= list.clientHeight) return;
		const top = row.offsetTop - list.offsetTop;
		if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
			list.scrollTo({ top: top - 8, behavior: 'smooth' });
		}
	}

	// The active place's pin is rose, larger and drawn above the others.
	$effect(() => {
		void pinsDrawn;
		const current = active;
		pins.forEach((marker, i) => {
			const on = i === current;
			marker.getElement()?.querySelector('.map-widget-pin')?.classList.toggle('is-active', on);
			marker.setZIndexOffset(on ? 1000 : isRoute && (i === 0 || i === pins.length - 1) ? 500 : 0);
		});
	});

	/** Frame every place (or the payload's center when there are none). */
	function fitView(animate = true): void {
		if (!map) return;
		const all = validMarkers();
		if (all.length === 0) {
			if (data?.center && data.center.length === 2)
				map.setView(data.center, data.zoom ?? 13, { animate });
		} else if (all.length === 1) {
			map.setView([all[0].lat, all[0].lng], data?.zoom ?? 15, { animate });
		} else {
			const bounds: L.LatLngTuple[] = all.map((m) => [m.lat, m.lng]);
			// Room for the pins' halos at the edges, and for the "End" chip under the last pin.
			map.fitBounds(bounds, {
				paddingTopLeft: [36, 36],
				paddingBottomRight: [data?.route ? 56 : 36, 36],
				maxZoom: 17,
				animate
			});
		}
	}

	/** A row was picked: light up its pin and open its popup (which pans the map to it). */
	function selectPlace(i: number): void {
		selected = i;
		const marker = pins[i];
		if (!map || !marker) return;
		userMoved = true;
		marker.openPopup();
	}

	// The list scrolls inside a fixed height; fade whichever edge has more places past it.
	let listFade = $state({ top: false, bottom: false });
	$effect(() => {
		const el = listEl;
		if (!el) return;
		let last = '';
		const check = () => {
			const top = el.scrollTop > 2;
			const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
			if (`${top}${bottom}` === last) return;
			last = `${top}${bottom}`;
			listFade = { top, bottom };
		};
		check();
		const ro = new ResizeObserver(check);
		ro.observe(el);
		if (el.firstElementChild) ro.observe(el.firstElementChild);
		el.addEventListener('scroll', check, { passive: true });
		return () => {
			ro.disconnect();
			el.removeEventListener('scroll', check);
		};
	});
	const listMask = $derived(
		listFade.top && listFade.bottom
			? 'linear-gradient(to bottom, transparent, black 2rem, black calc(100% - 2.5rem), transparent)'
			: listFade.bottom
				? 'linear-gradient(to bottom, black calc(100% - 2.5rem), transparent)'
				: listFade.top
					? 'linear-gradient(to bottom, transparent, black 2rem)'
					: undefined
	);

	// The map container only exists in the DOM once the fence is complete, so
	// (re)initialize whenever it appears; the container may mount after onMount.
	$effect(() => {
		if (mapEl && showMap) initMap();
		if (initialized && map) renderMarkers();
	});

	onMount(() => () => {
		sizeObserver?.disconnect();
		clearTimeout(attributionTimer);
		attributionRequest?.abort();
		map?.remove();
		map = null;
		layer = null;
		leaflet = null;
	});
</script>

<!-- While loading: the map's area with a few faint pins, then the start of its list. -->
{#snippet skeleton()}
	<div class="relative h-52 shrink-0">
		{#each [[22, 38], [48, 62], [70, 30]] as [x, y], i (i)}
			<div class="absolute -translate-x-1/2 -translate-y-full" style:left="{x}%" style:top="{y}%">
				<MapPinIcon class="size-5 text-muted-foreground/60" />
			</div>
		{/each}
	</div>
	<div class="flex flex-col gap-3 border-t border-border/60 p-4">
		{#each [55, 40] as w, i (i)}
			<div class="flex items-center gap-3">
				<div class="widget-bone size-6 shrink-0 rounded-full"></div>
				<div class="widget-bone h-2.5 rounded-full" style:width="{w}%"></div>
			</div>
		{/each}
	</div>
{/snippet}

<!-- The numbered disc, identical to the pin on the map (and rose with it when active). -->
{#snippet badge(i: number)}
	<span
		class={cn(
			'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] leading-none font-bold tabular-nums transition-colors',
			active === i ? 'bg-rose-600 text-white dark:bg-rose-500' : 'bg-foreground text-background'
		)}
		aria-hidden="true">{i + 1}</span
	>
{/snippet}

<!-- ★ rating (count) · open/closed: always one line, with a quiet fallback for missing data. -->
{#snippet status(m: Marker, fallback: boolean)}
	{#if fallback || m.rating !== undefined || m.openNow !== undefined}
		<span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
			{#if m.rating !== undefined}
				<span class="inline-flex shrink-0 items-center gap-1 tabular-nums">
					<StarIcon
						class="size-3 fill-amber-400 text-amber-400 dark:fill-amber-300/90 dark:text-amber-300/90"
						aria-hidden="true"
					/>
					<span class="font-medium text-foreground/80">{m.rating.toFixed(1)}</span>
					{#if m.reviewCount !== undefined}
						<span>({formatCount(m.reviewCount)}) <span class="sr-only">reviews</span></span>
					{/if}
				</span>
			{:else if fallback}
				<span class="shrink-0 text-muted-foreground/80">No rating yet</span>
			{/if}
			{#if (m.rating !== undefined || fallback) && (m.openNow !== undefined || fallback)}
				<span aria-hidden="true" class="text-muted-foreground/60">·</span>
			{/if}
			{#if m.openNow !== undefined}
				<span class="inline-flex shrink-0 items-center gap-1.5">
					<span
						class={cn('size-1.5 rounded-full', m.openNow ? 'bg-success' : 'bg-muted-foreground/50')}
						aria-hidden="true"
					></span>
					<span class={cn(m.openNow && 'font-medium text-success-foreground')}
						>{m.openNow ? 'Open' : 'Closed'}</span
					>
				</span>
			{:else if fallback}
				<span class="truncate text-muted-foreground/80">Hours unknown</span>
			{/if}
		</span>
	{/if}
{/snippet}

<!-- A round directions button with a full 44px hit area. -->
{#snippet directions(m: Marker, i: number)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		href={directionsUrl(m)}
		target="_blank"
		rel="noopener noreferrer"
		class="group/dir relative z-10 -my-1 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-full outline-none"
		title="Directions"
		aria-label="Directions to {placeName(m)} (opens Google Maps)"
	>
		<span
			class="flex size-8 items-center justify-center rounded-full bg-foreground/[0.06] text-foreground/70 transition group-hover/dir:bg-foreground/10 group-hover/dir:text-foreground group-focus-visible/dir:ring-2 group-focus-visible/dir:ring-ring/60 dark:bg-foreground/[0.08]"
		>
			<NavigationIcon class="size-3.5" />
		</span>
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

<!-- The row's main button: picks the place (lighting its pin) and opens its details on the map. -->
{#snippet placeButton(m: Marker, i: number, fallback: boolean)}
	<button
		type="button"
		class={cn(
			'flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/60',
			// Room for name, status and address, so rows missing some of it keep the same height
			// and every name starts on the same line.
			fallback && (anyStatus ? 'min-h-15' : 'min-h-10')
		)}
		aria-pressed={selected === i}
		onclick={() => selectPlace(i)}
	>
		<span
			class="truncate text-[0.9rem] leading-5 font-semibold tracking-[-0.01em]"
			title={placeName(m)}>{placeName(m)}<span class="sr-only">, show on map</span></span
		>
		{@render status(m, fallback && anyStatus)}
		{#if m.address && text(m.name)}
			{@const [street, ...rest] = m.address.split(', ')}
			<!-- Where a row is narrow (phones, two columns), the street alone; the rest is in the tooltip. -->
			<span class="truncate text-xs text-muted-foreground" title={m.address}
				>{street}{#if rest.length}<span
						class={cn('@max-md:hidden', fallback && markers.length > 1 && '@2xl:hidden')}
						>, {rest.join(', ')}</span
					>{/if}</span
			>
		{/if}
	</button>
{/snippet}

<WidgetCard
	icon={isRoute ? RouteIcon : MapPinIcon}
	tileClass="bg-rose-500/10 text-rose-600 dark:bg-rose-400/10 dark:text-rose-400"
	class="map-widget @container"
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Loading map…"
	errorLabel="Could not render map"
	skeletonClass="h-80 p-0 gap-0"
	{skeleton}
	raw={code}
	title={data?.title ?? 'Map'}
	meta={isRoute
		? `${markers.length} stops · ${formatDistance(routeLength)}`
		: `${markers.length} ${data?.route ? 'stop' : 'place'}${markers.length === 1 ? '' : 's'}`}
>
	{#if data}
		<!-- Places: the map on top, the list under it. A route on a wide card: itinerary left, map right. -->
		<div class={cn('flex flex-col', isRoute && '@2xl:min-h-80 @2xl:flex-row-reverse')}>
			{#if showMap}
				<div
					class={cn(
						'isolate h-64 w-full shrink-0 bg-muted @md:h-72',
						isRoute ? '@2xl:h-auto @2xl:w-auto @2xl:flex-1' : '@2xl:h-80'
					)}
					class:map-widget-google={google}
					bind:this={mapEl}
				></div>
			{:else}
				<div
					class={cn(
						'flex h-64 w-full shrink-0 flex-col items-center justify-center gap-2 bg-muted px-4 text-center @md:h-72',
						isRoute ? '@2xl:h-auto @2xl:w-auto @2xl:flex-1' : '@2xl:h-80'
					)}
				>
					<p class="text-xs text-muted-foreground">
						Private chat: the map loads from {google ? 'Google Maps' : 'OpenStreetMap'} only when you
						ask.
					</p>
					<button
						type="button"
						class="rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
						onclick={() => (tilesAllowed = true)}
					>
						Show map
					</button>
				</div>
			{/if}
			<div
				id="{uid}-list"
				class={cn(
					'border-t border-border/60',
					// Expanded, about eight places show in full; longer lists scroll (with the edge fade).
					expanded && 'max-h-[42rem] overflow-y-auto overscroll-contain',
					isRoute &&
						'@2xl:max-h-none @2xl:w-80 @2xl:shrink-0 @2xl:overflow-visible @2xl:border-t-0 @2xl:border-r'
				)}
				style:mask-image={listMask}
				bind:this={listEl}
			>
				{#if isRoute}
					<ol class="flex flex-col p-1.5 pt-2" aria-label="Stops in order">
						{#each markers as m, i (i)}
							{@const last = i === markers.length - 1}
							<li
								class={cn(
									'relative flex gap-3 rounded-xl px-2.5 pt-2 transition-colors',
									last ? 'pb-2.5' : cutAfter(i) ? 'pb-0 @max-2xl:pb-2.5' : 'pb-0',
									active === i ? 'bg-rose-500/[0.07] dark:bg-rose-400/10' : 'hover:bg-muted/60',
									rowVisibility(i)
								)}
								onmouseenter={() => (hovered = i)}
								onmouseleave={() => {
									if (hovered === i) hovered = null;
								}}
							>
								<!-- The rail: this stop's number, then the line down to the next one. -->
								<div class="flex w-6 shrink-0 flex-col items-center">
									{@render badge(i)}
									{#if !last}
										<span
											class={cn(
												'mt-1.5 w-0.5 flex-1 rounded-full bg-border',
												cutAfter(i) && '@max-2xl:hidden'
											)}
											aria-hidden="true"
										></span>
									{/if}
								</div>
								<div class="flex min-w-0 flex-1 flex-col">
									<div class="flex min-w-0 items-start gap-2">
										{@render placeButton(m, i, false)}
										{@render directions(m, i)}
									</div>
									{#if !last}
										<!-- A tick on the rail marks the leg its distance belongs to. -->
										<p
											class={cn(
												'relative flex items-center gap-1 py-1.5 text-[11px] text-muted-foreground tabular-nums before:absolute before:top-[calc(50%-0.125rem)] before:-left-[1.625rem] before:size-1 before:rounded-full before:bg-muted-foreground/50 before:ring-2 before:ring-card',
												cutAfter(i) && '@max-2xl:hidden'
											)}
										>
											<ArrowDownIcon class="size-3" aria-hidden="true" />
											{formatDistance(legs[i])}<span class="sr-only">
												in a straight line to stop {i + 2}</span
											>
										</p>
									{/if}
								</div>
							</li>
						{/each}
					</ol>
					<p
						class={cn(
							'px-4 pt-1.5 pb-3 text-[11px] text-muted-foreground/80',
							collapseNarrow && !expanded && '@max-2xl:hidden'
						)}
					>
						Distances are straight lines between stops.
					</p>
				{:else}
					<!-- Two columns on a wide card, filled down then across so the numbers read in order. -->
					<ol
						class={cn(
							'grid gap-0.5 p-1.5',
							markers.length > 1 &&
								'@2xl:grid-flow-col @2xl:grid-cols-2 @2xl:grid-rows-[repeat(var(--rows),auto)]'
						)}
						style:--rows={collapseWide && !expanded ? WIDE_ROWS / 2 : Math.ceil(markers.length / 2)}
					>
						{#each markers as m, i (i)}
							<li
								class={cn(
									'relative flex min-w-0 items-center gap-3 rounded-xl px-2 py-2 transition-colors',
									active === i ? 'bg-rose-500/[0.07] dark:bg-rose-400/10' : 'hover:bg-muted/60',
									rowVisibility(i)
								)}
								onmouseenter={() => (hovered = i)}
								onmouseleave={() => {
									if (hovered === i) hovered = null;
								}}
							>
								{@render badge(i)}
								<!-- A photo when there is one; else a quiet tile, so every row has the same height. -->
								<div
									class={cn(
										'relative flex shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground/60',
										anyPhoto ? 'size-13 rounded-[10px]' : 'size-10 rounded-lg'
									)}
								>
									<MapPinIcon class={anyPhoto ? 'size-5' : 'size-4'} aria-hidden="true" />
									{#if showMap && m.photos?.[0]}
										<img
											src={m.photos[0].url}
											alt=""
											loading="lazy"
											width="52"
											height="52"
											class="absolute inset-0 size-full object-cover"
											onerror={(e) => ((e.currentTarget as HTMLImageElement).hidden = true)}
										/>
									{/if}
								</div>
								{@render placeButton(m, i, true)}
								{@render directions(m, i)}
							</li>
						{/each}
					</ol>
				{/if}
			</div>
			{#if collapseNarrow}
				<button
					type="button"
					class={cn(
						'flex h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 border-t border-border/60 text-[0.8rem] font-semibold text-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:bg-muted/60 focus-visible:outline-none',
						isRoute || !collapseWide ? '@2xl:hidden' : ''
					)}
					aria-expanded={expanded}
					aria-controls="{uid}-list"
					onclick={() => {
						expanded = !expanded;
						if (!expanded) listEl?.scrollTo({ top: 0 });
					}}
				>
					{expanded ? 'Show fewer' : `Show all ${markers.length} ${isRoute ? 'stops' : 'places'}`}
					<ChevronDownIcon
						class={cn('size-4 transition-transform', expanded && 'rotate-180')}
						aria-hidden="true"
					/>
				</button>
			{/if}
		</div>
	{/if}
</WidgetCard>
