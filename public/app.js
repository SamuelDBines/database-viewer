const res = await fetch('/schema.json');
const data = await res.json();

const elements = [];
const degree = {};

for (const m of data.models) degree[m.name] = 0;

for (const r of data.relations) {
	if (r.type === 'many-to-many') {
		degree[r.models[0]]++;
		degree[r.models[1]]++;
	} else {
		degree[r.from]++;
		degree[r.to]++;
	}
}

// ---- nodes ----
for (const model of data.models) {
	elements.push({
		data: {
			id: model.name,
			label: model.name,
			degree: degree[model.name],
		},
	});
}

// ---- edges ----
let edgeId = 0;
for (const rel of data.relations) {
	if (rel.type === 'many-to-many') {
		elements.push({
			data: {
				id: `e${edgeId++}`,
				source: rel.models[0],
				target: rel.models[1],
				label: 'M:N',
			},
		});
	} else {
		elements.push({
			data: {
				id: `e${edgeId++}`,
				source: rel.from,
				target: rel.to,
				label: rel.cardinality,
			},
		});
	}
}

const cy = cytoscape({
	container: document.getElementById('cy'),

	elements,

	style: [
		{
			selector: 'node',
			style: {
				shape: 'round-rectangle',
				'background-color': '#ffffff',
				'border-width': 2,
				'border-color': '#333',

				// 🔑 size to label
				width: 'label',
				height: 'label',
				padding: '12px',

				// 🔑 text
				label: 'data(label)',
				'font-size': 13,
				'font-weight': 'bold',
				'text-valign': 'top',
				'text-halign': 'center',
				'text-wrap': 'wrap',
				'text-max-width': 180,
			},
		},
		{
			selector: 'edge',
			style: {
				'curve-style': 'bezier',
				width: 2,
				'line-color': '#666',
				'target-arrow-shape': 'triangle',
				'target-arrow-color': '#666',

				// 🔑 labels
				label: 'data(label)',
				'font-size': 10,
				'text-background-color': '#fff',
				'text-background-opacity': 1,
				'text-background-padding': '2px',
				'text-rotation': 'autorotate',
			},
		},
	],

	layout: {
		name: 'cose',
		animate: false,

		// 🔑 spacing
		nodeRepulsion: (node) => 4000 + node.data('degree') * 1500,
		idealEdgeLength: 120,
		edgeElasticity: 0.2,

		// 🔑 prevent overlap
		nodeOverlap: 20,
		padding: 80,

		// 🔑 stability
		gravity: 0.25,
		numIter: 2000,
	},
});

document.addEventListener('keydown', (e) => {
	if (e.key === 'r') {
		cy.layout({ name: 'cose', animate: true }).run();
	}
});
