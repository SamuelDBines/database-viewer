#!/usr/bin/env node
import polka from 'polka';
import sirv from 'sirv';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const __dirname = new URL('.', import.meta.url).pathname;

const app = polka();

// Serve static files
app.use(sirv(path.join(__dirname, 'public'), { dev: true }));

// Serve the generated prisma JSON
app.get('/schema.json', async (req, res) => {
	try {
		const json = await fs.readFile(path.join(__dirname, 'out2.json'), 'utf8');
		res.setHeader('Content-Type', 'application/json');
		res.end(json);
	} catch (err) {
		res.statusCode = 500;
		res.end(JSON.stringify({ error: 'Failed to read out2.json' }));
	}
});

// Health check
app.get('/health', (req, res) => {
	res.end('ok');
});

app.listen(PORT, () => {
	console.log(`🚀 Server running at http://localhost:${PORT}`);
	console.log(`📄 Schema JSON: http://localhost:${PORT}/schema.json`);
});
