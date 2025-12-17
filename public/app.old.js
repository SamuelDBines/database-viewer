const res = await fetch('/schema.json');
const data = await res.json();

const modelsRoot = document.getElementById('models');
const svg = document.getElementById('edges');

// ---- render models ----

const modelElements = new Map();

for (const model of data.models) {
	const div = document.createElement('div');
	div.className = 'model';
	div.dataset.name = model.name;

	const title = document.createElement('h3');
	title.textContent = model.name;
	div.appendChild(title);

	for (const field of model.fields) {
		const f = document.createElement('div');
		f.className = 'field';

		const isRelation = data.relations.some(
			(r) => r.from === model.name && r.field === field.name
		);

		if (isRelation) f.classList.add('relation');

		f.textContent =
			`${field.name}: ${field.type}` +
			(field.isList ? '[]' : '') +
			(field.isOptional ? '?' : '');

		div.appendChild(f);
	}

	modelsRoot.appendChild(div);
	modelElements.set(model.name, div);
}

// ---- draw relations ----

function drawEdges() {
	svg.innerHTML = '';

	const canvasRect = svg.getBoundingClientRect();
	svg.setAttribute('width', canvasRect.width);
	svg.setAttribute('height', canvasRect.height);

	for (const rel of data.relations) {
		if (rel.type === 'many-to-many') {
			drawLine(rel.models[0], rel.models[1], 'M:N');
			continue;
		}

		drawLine(rel.from, rel.to, rel.cardinality);
	}
}

function center(el) {
	const r = el.getBoundingClientRect();
	return {
		x: r.left + r.width / 2,
		y: r.top + r.height / 2,
	};
}

function drawLine(fromName, toName, label) {
	const fromEl = modelElements.get(fromName);
	const toEl = modelElements.get(toName);
	if (!fromEl || !toEl) return;

	const a = center(fromEl);
	const b = center(toEl);

	const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
	line.setAttribute('x1', a.x);
	line.setAttribute('y1', a.y);
	line.setAttribute('x2', b.x);
	line.setAttribute('y2', b.y);
	line.setAttribute('stroke', '#444');
	line.setAttribute('stroke-width', '2');

	svg.appendChild(line);

	const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
	text.setAttribute('x', (a.x + b.x) / 2);
	text.setAttribute('y', (a.y + b.y) / 2 - 4);
	text.setAttribute('class', 'edge-label');
	text.textContent = label;

	svg.appendChild(text);
}

// draw once DOM has layout
requestAnimationFrame(drawEdges);
window.addEventListener('resize', drawEdges);
