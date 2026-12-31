/** LaTeX as plain text where that's simple (`x^2` → `x²`); anything else stays LaTeX. */

const SUPERSCRIPT: Record<string, string> = {
	'0': '⁰',
	'1': '¹',
	'2': '²',
	'3': '³',
	'4': '⁴',
	'5': '⁵',
	'6': '⁶',
	'7': '⁷',
	'8': '⁸',
	'9': '⁹',
	'-': '⁻',
	n: 'ⁿ'
};
const SYMBOLS: Record<string, string> = {
	cdot: '·',
	times: '×',
	div: '÷',
	pm: '±',
	approx: '≈',
	neq: '≠',
	ne: '≠',
	leq: '≤',
	le: '≤',
	geq: '≥',
	ge: '≥',
	to: '→',
	rightarrow: '→',
	infty: '∞',
	pi: 'π',
	alpha: 'α',
	beta: 'β',
	Delta: 'Δ',
	circ: '°',
	quad: ' '
};

export function mathText(tex: string): string {
	const text = tex
		.replace(/\\text\{([^{}]*)\}/g, '$1')
		.replace(/\\([a-zA-Z]+)/g, (all, name) => SYMBOLS[name] ?? all)
		.replace(/\^\{([-\dn]+)\}|\^([\dn])/g, (_, group, single) =>
			[...(group ?? single)].map((c) => SUPERSCRIPT[c]).join('')
		)
		.replace(/\\([,%$])/g, (_, c) => (c === ',' ? ' ' : c))
		.replace(/\s+/g, ' ')
		.trim();
	// Half-converted LaTeX reads worse than the source.
	return /[\\{}]/.test(text) ? tex.trim() : text;
}
