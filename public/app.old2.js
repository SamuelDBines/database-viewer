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
		f.textContent =
			`${field.name}: ${field.type}` +
			(field.isList ? '[]' : '') +
			(field.isOptional ? '?' : '');
		div.appendChild(f);
	}

	modelsRoot.appendChild(div);
	modelElements.set(model.name, div);
}

function layoutRadial() {
	const models = [...modelElements.values()];
	const count = models.length;

	models.sort((a, b) => b.offsetHeight - a.offsetHeight);

	const canvas = modelsRoot.getBoundingClientRect();
	const cx = canvas.width / 2;
	const cy = canvas.height / 2;
	const radius = Math.min(cx, cy) + count * 25;

	models.forEach((el, i) => {
		const angle = (i / count) * Math.PI * 2;
		el.style.left = `${cx + radius * Math.cos(angle) - el.offsetWidth / 2}px`;
		el.style.top = `${cy + radius * Math.sin(angle) - el.offsetHeight / 2}px`;
	});
}

function center(el) {
	const r = el.getBoundingClientRect();
	return {
		x: r.left + r.width / 2,
		y: r.top + r.height / 2,
	};
}
// ---- draw relations ----

function drawEdges() {
	svg.innerHTML = '';
	const rect = svg.getBoundingClientRect();
	svg.setAttribute('width', rect.width);
	svg.setAttribute('height', rect.height);

	for (const rel of data.relations) {
		if (rel.type === 'many-to-many') {
			drawLine(rel.models[0], rel.models[1], 'M:N');
		} else {
			drawLine(rel.from, rel.to, rel.cardinality);
		}
	}
}

function drawLine(fromName, toName, label) {
	const a = center(modelElements.get(fromName));
	const b = center(modelElements.get(toName));

	const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
	line.setAttribute('x1', a.x);
	line.setAttribute('y1', a.y);
	line.setAttribute('x2', b.x);
	line.setAttribute('y2', b.y);
	line.setAttribute('stroke', '#333');
	line.setAttribute('stroke-width', '2');
	svg.appendChild(line);

	const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
	text.setAttribute('x', (a.x + b.x) / 2);
	text.setAttribute('y', (a.y + b.y) / 2 - 4);
	text.setAttribute('class', 'edge-label');
	text.textContent = label;
	svg.appendChild(text);
}

requestAnimationFrame(() => {
	layoutRadial();
	drawEdges();
});

window.addEventListener('resize', () => {
	layoutRadial();
	drawEdges();
});
