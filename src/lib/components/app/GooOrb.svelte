<script lang="ts">
	import { untrack } from 'svelte';
	import type { VoicePhase } from '$lib/state/voice-mode.svelte.js';

	let {
		phase,
		muted,
		pressed,
		readLevel,
		readPause,
		readReply
	}: {
		phase: VoicePhase;
		muted: boolean;
		/** The orb is being pressed: it squashes and sprays its droplets. */
		pressed: boolean;
		/** Microphone loudness (RMS, 0–1): syllables flow into the orb as droplets. */
		readLevel: () => number;
		/** End-of-turn pause progress (0–1): drawn as a ring closing around the orb. */
		readPause: () => number;
		/** Loudness of the reply being read (0–1); null when unknown, then it is made up. */
		readReply: () => number | null;
	} = $props();

	/*
	 * Hues match the voice-orb utility (the Voice button's mini orb): listening 222,
	 * speaking 205, thinking 262, muted amber, off a near-grey 220.
	 *
	 * A gooey liquid orb: a core plus droplets merged by an SVG blur + alpha
	 * threshold filter, lit with specular lighting. Each visual state has its
	 * own targets (size, droplet reach, colour, orbit speed); a weight per state
	 * eases between them, so every change morphs instead of cutting over.
	 * Everything is written straight to the SVG each frame, so nothing here
	 * re-renders the component.
	 */
	type Look = VoicePhase | 'muted';
	const LOOKS: Look[] = [
		'off',
		'starting',
		'listening',
		'hearing',
		'transcribing',
		'thinking',
		'speaking',
		'muted'
	];

	type Rgb = [number, number, number];
	type Shades = { top: Rgb; main: Rgb; edge: Rgb; line: Rgb };
	type Palette = Partial<Record<Look, Shades>> & { default: Shades };

	function rgb(h: number, s: number, l: number): Rgb {
		const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
		const channel = (n: number) => {
			const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
			return 255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
		};
		return [channel(0), channel(8), channel(4)];
	}
	/** The orb's gradient for one colour, and its rings in a shade that stands out. */
	const shades = (h: number, s: number, l: number, dark: boolean): Shades => ({
		top: rgb(h - 14, s, Math.min(90, l + 24)),
		main: rgb(h, s, l),
		edge: rgb(h + 8, s, l - 5),
		line: rgb(h, s, dark ? l + 10 : l - 8)
	});
	const palette = (dark: boolean): Palette => ({
		default: shades(222, 88, 58, dark),
		thinking: shades(262, 78, 63, dark),
		speaking: shades(205, 90, 55, dark),
		muted: { ...shades(36, 60, 58, dark), line: rgb(32, 80, dark ? 68 : 40) },
		off: shades(220, 6, dark ? 60 : 50, dark),
		transcribing: shades(176, 68, 46, dark),
		starting: shades(222, 60, 60, dark)
	});
	const LIGHT = palette(false);
	const DARK = palette(true);

	const DROPS = 8;
	const WORDS = 6;
	const C = 150;
	const TAU = Math.PI * 2;
	const uid = $props.id();

	let svg: SVGSVGElement | undefined = $state();

	const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

	$effect(() => {
		if (!svg) return;
		const root = svg;
		const q = <T extends Element>(s: string) => root.querySelector(s) as T;
		const core = q<SVGCircleElement>('.core');
		const halo = q<SVGCircleElement>('.halo');
		const ring = q<SVGCircleElement>('.ring');
		const track = q<SVGCircleElement>('.track');
		const slash = q<SVGLineElement>('.slash');
		const light = q<SVGFEPointLightElement>('fePointLight');
		const stops = [...root.querySelectorAll('stop')];
		const circles = [...root.querySelectorAll<SVGCircleElement>('.d')];
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		// Reduced motion: a calm, nearly still orb; colour, glow and rings carry the state.
		const mo = reduce ? 0.1 : 1;

		const drops = circles.slice(0, DROPS).map((e, i) => ({
			e,
			a: (i / DROPS) * TAU - Math.PI / 2,
			d: 0,
			v: 0,
			b: 0,
			born: i * 0.07
		}));
		const words = circles.slice(DROPS).map((e) => ({
			e,
			on: false,
			out: false,
			x: C,
			y: C,
			vx: 0,
			vy: 0,
			r: 0,
			ph: 0
		}));
		const w: Record<Look, number> = Object.fromEntries(LOOKS.map((k) => [k, 0])) as Record<
			Look,
			number
		>;
		const amp = Array.from({ length: DROPS }, () => 0.5 + Math.random() * 0.5);
		const bands = new Float32Array(32);

		let t = 0;
		let last = performance.now();
		let phaseT = 0;
		// Read once without tracking: the loop follows later changes itself, so the
		// effect (and the droplets' state) isn't rebuilt on every phase change.
		let prev: VoicePhase = untrack(() => phase);
		let prevPressed = false;
		let prevMuted = untrack(() => muted);
		/** The level a moment ago: rising well above it is a new syllable. */
		let recent = 0;
		let lastSyllable = 0;
		let level = 0;
		let pause = 0;
		let press = 0;
		let pressV = 0;
		let spray = 0;
		let gulp = 0;
		let gulpV = 0;
		let orbit = 0;
		let lastBud = 0;
		let frame = 0;
		w[prev] = 1;

		const mix = (vals: Partial<Record<Look, number>> & { default: number }) => {
			let out = 0;
			for (const k of LOOKS) if (w[k] > 1e-4) out += (vals[k] ?? vals.default) * w[k];
			return out;
		};
		// Mixed as RGB: easing the hue itself would take blue to amber through green.
		const mixColor = (palette: Palette, part: keyof Shades) => {
			const out = [0, 0, 0];
			for (const k of LOOKS) {
				if (w[k] < 1e-4) continue;
				const c = (palette[k] ?? palette.default)[part];
				for (let i = 0; i < 3; i++) out[i] += c[i] * w[k];
			}
			return `rgb(${out.map((v) => Math.round(v)).join(' ')})`;
		};
		const freeWord = () => words.find((x) => !x.on);
		const wordIn = () => {
			const x = reduce ? undefined : freeWord();
			if (!x) return;
			const a = Math.PI / 2 + (Math.random() - 0.5) * 1.5;
			Object.assign(x, {
				on: true,
				out: false,
				x: C + Math.cos(a) * 112,
				y: C + Math.sin(a) * 112,
				vx: 0,
				vy: -30,
				r: 11 + Math.random() * 3
			});
		};
		const bud = () => {
			if (reduce || t - lastBud < 0.38) return;
			const x = freeWord();
			if (!x) return;
			lastBud = t;
			const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.1;
			Object.assign(x, {
				on: true,
				out: true,
				x: C + Math.cos(a) * 30,
				y: C + Math.sin(a) * 30,
				vx: Math.cos(a) * 40,
				vy: Math.sin(a) * 70,
				r: 17 + Math.random() * 4,
				ph: Math.random() * 6
			});
		};
		/** A cheap speech-like envelope for replies whose loudness isn't known (browser voices). */
		let syl = { next: 0, start: 0, dur: 0.15, amp: 0.7 };
		const talk = () => {
			if (t >= syl.next) {
				const dur = 0.1 + Math.random() * 0.14;
				syl = {
					start: t,
					dur,
					amp: 0.35 + Math.random() * 0.45,
					next: t + dur + (Math.random() < 0.22 ? 0.18 : 0.04)
				};
			}
			const p = (t - syl.start) / syl.dur;
			return p > 0 && p < 1 ? syl.amp * Math.pow(Math.sin(Math.PI * p), 0.7) : 0;
		};

		const tick = (now: number) => {
			// A frame's timestamp can predate the loop's start: never step backwards.
			const dt = clamp((now - last) / 1000, 0, 0.05);
			last = Math.max(last, now);
			t += dt;
			phaseT += dt;
			const p = phase;
			const look: Look = muted && (p === 'listening' || p === 'hearing') ? 'muted' : p;

			// Moments that get an instant reaction.
			if (p !== prev) {
				if (p === 'hearing') {
					spray = Math.max(spray, 0.3);
					gulpV += 6;
				}
				if (p === 'transcribing') {
					gulpV += 10;
					spray = -0.3;
				}
				if (p === 'listening' && (prev === 'thinking' || prev === 'speaking')) {
					spray = -0.7;
					gulpV -= 12;
					for (const x of words)
						if (x.on) Object.assign(x, { out: true, vx: (x.x - C) * 3, vy: (x.y - C) * 3 });
				}
				// The reply's first word, or the microphone going live: a small pop outwards.
				if (p === 'speaking') {
					spray = Math.max(spray, 0.35);
					gulpV += 9;
				}
				if (p === 'thinking') gulpV -= 8;
				if (p === 'listening' && prev === 'starting') {
					spray = 0.4;
					gulpV += 8;
				}
				prev = p;
				phaseT = 0;
			}
			// Muting lets the air out, unmuting puts it back.
			if (muted !== prevMuted) {
				gulpV += muted ? -10 : 10;
				spray = muted ? -0.3 : 0.45;
				prevMuted = muted;
			}
			if (pressed && !prevPressed) {
				for (let i = 0; i < DROPS; i++)
					amp[i] = i % 3 === 2 ? 0.18 + Math.random() * 0.2 : 0.45 + Math.random() * 0.55;
				spray = 1;
				gulpV -= 5;
			}
			prevPressed = pressed;
			// Levels: the microphone while it's the user's turn, a speech-like pulse while replying.
			let target = 0;
			if ((p === 'listening' || p === 'hearing') && !muted)
				target = Math.min(1, Math.sqrt(readLevel()) * 3);
			else if (p === 'speaking') {
				target = readReply() ?? talk();
				if (target > 0.55) bud();
			}
			if (p === 'hearing' && target > 0.3 && target > recent * 1.25 && t - lastSyllable > 0.17) {
				lastSyllable = t;
				wordIn();
			}
			recent += (target - recent) * (1 - Math.exp(-dt * 8));
			level += (target - level) * (1 - Math.exp(-dt * (target > level ? 35 : 9)));
			pause += ((p === 'hearing' ? readPause() : 0) - pause) * Math.min(1, dt * 20);
			for (let i = 0; i < 32; i++) {
				const shape = 0.25 + 0.85 * Math.exp(-Math.pow((i - 7) / 9, 2));
				const n = 0.55 + 0.45 * Math.sin(t * 6.3 + i * 1.7) * Math.sin(t * 3.1 + i * 0.9);
				bands[i] += (clamp(level * shape * n * 1.5) - bands[i]) * 0.45;
			}
			const k = 1 - Math.exp(-dt * 7);
			for (const key of LOOKS) w[key] += ((key === look ? 1 : 0) - w[key]) * k;
			pressV += ((pressed ? 1 : 0) - press) * 420 * dt - pressV * 22 * dt;
			press += pressV * dt;
			spray *= Math.exp(-dt * 3.5);
			gulpV += (-gulp * 220 - gulpV * 14) * dt;
			gulp += gulpV * dt;
			orbit += dt * mo * mix({ thinking: 1.1, speaking: 0.5, hearing: 0.35, default: 0.15 });

			const dark = document.documentElement.classList.contains('dark');
			const colors = dark ? DARK : LIGHT;
			const main = mixColor(colors, 'main');
			stops[0].setAttribute('stop-color', mixColor(colors, 'top'));
			stops[1].setAttribute('stop-color', main);
			stops[2].setAttribute('stop-color', mixColor(colors, 'edge'));
			halo.setAttribute('fill', main);

			const cr =
				(mix({
					listening: 58 + 2 * Math.sin(t * 1.5 * mo) + level * 8 * mo,
					hearing: 57 + level * 9 * mo,
					speaking: 56 + level * 8 * mo,
					thinking: 52 + 4.5 * Math.sin(t * 2.6) * mo,
					transcribing: 55 + 2 * Math.sin(t * 5) * mo,
					muted: 50 + 1.2 * Math.sin(t * 0.9) * mo,
					off: 42,
					starting: 40 + 16 * clamp(phaseT * 1.4),
					default: 56
				}) +
					gulp * mo) *
				(1 - press * 0.1 * mo) *
				(1 - pause * 0.08);
			core.setAttribute('r', cr.toFixed(2));
			halo.setAttribute('r', (cr + 2 + level * 14).toFixed(2));
			halo.setAttribute(
				'opacity',
				((mix({ off: 0.05, muted: 0.12, default: 0.22 }) + level * 0.3) * (dark ? 0.7 : 1)).toFixed(
					3
				)
			);

			// Thinking: the highlight circles the orb.
			const wt = w.thinking * mo;
			const la = -2.2 + t * 1.1;
			light.setAttribute('x', (95 * (1 - wt) + (C + Math.cos(la) * 80) * wt).toFixed(1));
			light.setAttribute('y', (55 * (1 - wt) + (C + Math.sin(la) * 80) * wt).toFixed(1));

			// The end-of-turn countdown ring; a dashed ring while muted.
			const rr = cr + 24;
			const ro = clamp(pause * 5);
			ring.setAttribute('r', rr.toFixed(2));
			ring.setAttribute('stroke', mixColor(colors, 'line'));
			ring.setAttribute('stroke-dasharray', `${(pause * 100).toFixed(1)} 100`);
			ring.setAttribute('opacity', (ro * 0.9).toFixed(3));
			track.setAttribute('r', rr.toFixed(2));
			if (w.muted > 0.02) {
				track.setAttribute('stroke', mixColor(colors, 'line'));
				track.setAttribute('stroke-dasharray', '4 8');
				track.setAttribute('stroke-width', '3');
				track.setAttribute('opacity', (w.muted * 0.9).toFixed(3));
				track.setAttribute('transform', `rotate(${(t * 8 * mo) % 360} 150 150)`);
			} else {
				track.setAttribute('stroke', main);
				track.removeAttribute('stroke-dasharray');
				track.setAttribute('stroke-width', '3');
				track.setAttribute('opacity', (ro * 0.12).toFixed(3));
			}

			const sl = cr * 0.42;
			slash.setAttribute('x1', (C - sl).toFixed(2));
			slash.setAttribute('y1', (C + sl).toFixed(2));
			slash.setAttribute('x2', (C + sl).toFixed(2));
			slash.setAttribute('y2', (C - sl).toFixed(2));
			slash.setAttribute('opacity', (w.muted * 0.9).toFixed(3));

			drops.forEach((d, i) => {
				const bandNow = bands[Math.floor((i / DROPS) * 28) + 2];
				d.b += (bandNow - d.b) * Math.min(1, dt * 22);
				const band = d.b;
				const lobe = Math.floor((i * 3) / (DROPS - 1));
				const satellite = i === DROPS - 1;
				const grown = p === 'starting' ? clamp((phaseT - d.born) * 3) : 1;
				let reach = mix({
					listening: cr - 12 + 6 * mo * Math.sin(t * 1.2 * mo + i) + band * 30 * mo,
					hearing: cr - 8 + band * 28 * mo,
					speaking: cr - 12 + band * 32 * mo + 9 * mo * Math.sin(t * (1.1 + i * 0.29) + i * 2.3),
					thinking: satellite ? cr + 20 : cr + 1 + 3.5 * mo * Math.sin(t * 1.3 + lobe * 2.1),
					transcribing: cr - 15 + 4 * mo * Math.sin(t * 3 + i * 1.9),
					muted: cr - 17 + 4 * mo * Math.sin(t * 0.8 + i * 1.3),
					off: cr - 26,
					starting: cr - 22 + grown * 8,
					default: cr - 12
				});
				reach = reach * (1 - pause) + (cr - 22) * pause + spray * 42 * mo * amp[i];
				d.v += ((reach - d.d) * 125 - d.v * 12) * dt;
				d.d += d.v * dt;
				const lobeAngle = satellite ? t * 2.3 * mo : (lobe * TAU) / 3 + ((i % 3) - 1) * 0.3;
				const wth = w.thinking;
				const a =
					d.a * (1 - wth) +
					lobeAngle * wth +
					orbit * ((i % 2 ? 1 : 0.78) * (1 - wth) + wth) +
					w.speaking * mo * Math.sin(t * (0.7 + i * 0.21) + i) * 0.35;
				const r =
					mix({
						thinking: satellite ? 12.5 : 20 + 1.5 * Math.sin(t * 1.6 + i),
						hearing: 16 + band * 4,
						speaking: 15 + band * 4,
						muted: 13,
						default: 14
					}) *
					(p === 'starting' ? grown : 1) *
					(1 - clamp(spray) * 0.25 * (1 - amp[i] * 0.6));
				d.e.setAttribute('cx', (C + Math.cos(a) * d.d).toFixed(2));
				d.e.setAttribute('cy', (C + Math.sin(a) * d.d).toFixed(2));
				d.e.setAttribute('r', r.toFixed(2));
			});

			for (const x of words) {
				if (!x.on) continue;
				if (!x.out) {
					x.vx += ((C - x.x) * 9 - x.vx * 4) * dt;
					x.vy += ((C - x.y) * 9 - x.vy * 4) * dt;
					if (Math.hypot(x.x - C, x.y - C) < cr - 4) x.r -= dt * 60;
				} else {
					x.vy -= 26 * dt;
					x.vx += Math.sin(t * 5 + x.ph) * 60 * dt;
					const top = clamp((70 - x.y) / 45);
					x.r -= dt * ((x.r > 10 ? 3 : 6) + top * 40);
				}
				x.x += x.vx * dt;
				x.y += x.vy * dt;
				if (x.r <= 0 || x.y < -30 || x.y > 330) {
					x.on = false;
					x.r = 0;
				}
				x.e.setAttribute('cx', x.x.toFixed(2));
				x.e.setAttribute('cy', x.y.toFixed(2));
				x.e.setAttribute('r', Math.max(0, x.r).toFixed(2));
			}

			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});
</script>

<!-- Larger than its box, so droplets can bud past the orb's edge. -->
<svg bind:this={svg} class="goo" viewBox="0 0 300 300" aria-hidden="true">
	<defs>
		<radialGradient id="{uid}-fill" gradientUnits="userSpaceOnUse" cx="125" cy="112" r="250">
			<stop offset="0" />
			<stop offset=".55" />
			<stop offset="1" />
		</radialGradient>
		<filter
			id="{uid}-goo"
			filterUnits="userSpaceOnUse"
			x="0"
			y="0"
			width="300"
			height="300"
			color-interpolation-filters="sRGB"
		>
			<feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b" />
			<feColorMatrix
				in="b"
				mode="matrix"
				values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -11"
				result="goo"
			/>
			<feGaussianBlur in="goo" stdDeviation="4.5" result="height" />
			<feSpecularLighting
				in="height"
				surfaceScale="5"
				specularConstant=".72"
				specularExponent="34"
				lighting-color="#fff"
				result="spec"
			>
				<fePointLight x="95" y="55" z="200" />
			</feSpecularLighting>
			<feComposite in="spec" in2="goo" operator="in" result="gloss" />
			<feComposite in="gloss" in2="goo" operator="arithmetic" k1="0" k2=".6" k3="1" k4="0" />
		</filter>
		<filter id="{uid}-glow" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300">
			<feGaussianBlur stdDeviation="26" />
		</filter>
	</defs>
	<circle class="halo" cx="150" cy="150" r="70" filter="url(#{uid}-glow)" />
	<g filter="url(#{uid}-goo)" fill="url(#{uid}-fill)">
		<circle class="core" cx="150" cy="150" r="58" />
		{#each { length: DROPS + WORDS }, i (i)}
			<circle class="d" cx="150" cy="150" r="0" />
		{/each}
	</g>
	<line
		class="slash"
		stroke="hsl(28 65% 26%)"
		stroke-width="8"
		stroke-linecap="round"
		opacity="0"
	/>
	<circle class="track" cx="150" cy="150" fill="none" stroke-width="3" opacity="0" />
	<circle
		class="ring"
		cx="150"
		cy="150"
		fill="none"
		stroke-width="3"
		stroke-linecap="round"
		pathLength="100"
		transform="rotate(-90 150 150)"
		opacity="0"
	/>
</svg>

<style>
	.goo {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 260%;
		height: 260%;
		transform: translate(-50%, -50%);
		overflow: visible;
		pointer-events: none;
	}
</style>
