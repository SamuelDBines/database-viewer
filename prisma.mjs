#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import { Command } from 'commander';
import prismaInternals from '@prisma/internals';
const { getDMMF } = prismaInternals;

const program = new Command();

program
	.name('prisma-to-json')
	.description('Convert one or more Prisma schema files into JSON')
	.argument(
		'<input...>',
		'File(s), directory(ies), or glob(s) for .prisma files'
	)
	.option(
		'-o, --output <file>',
		'Write JSON output to a file (default: stdout)'
	)
	.option('--pretty', 'Pretty-print JSON', true)
	.option('--no-pretty', 'Disable pretty-printing')
	.option('--models-only', 'Output only models (name + fields)')
	.option('--enums-only', 'Output only enums')
	.parse(process.argv);

const opts = program.opts();
const inputs = program.args;

async function statSafe(p) {
	try {
		return await fs.stat(p);
	} catch {
		return null;
	}
}

async function collectPrismaFiles(inputArgs) {
	const files = new Set();

	for (const input of inputArgs) {
		const st = await statSafe(input);
		if (st?.isDirectory()) {
			const matches = await fg(['**/*.prisma'], { cwd: input, absolute: true });
			matches.forEach((m) => files.add(path.resolve(m)));
			continue;
		}

		// If it’s a file that exists
		if (st?.isFile()) {
			files.add(path.resolve(input));
			continue;
		}

		// Otherwise treat as glob
		const matches = await fg([input], { absolute: true });
		matches
			.filter((m) => m.endsWith('.prisma'))
			.forEach((m) => files.add(path.resolve(m)));
	}

	return [...files].sort();
}

function mergeSchemas(fileContents) {
	// Naive merge: concatenate with newline separators.
	// If you have repeated generators/datasources across files,
	// you may want to de-dup those blocks.
	return fileContents.join('\n\n');
}

function reduceOutput(dmmf) {
	if (opts.modelsOnly) {
		return dmmf.datamodel.models.map((m) => ({
			name: m.name,
			fields: m.fields.map((f) => ({
				name: f.name,
				type: f.type,
				isList: f.isList,
				isRequired: f.isRequired,
				isUnique: f.isUnique,
				isId: f.isId,
				hasDefaultValue: f.hasDefaultValue,
				default: f.default,
				relationName: f.relationName,
				documentation: f.documentation ?? null,
			})),
			documentation: m.documentation ?? null,
		}));
	}

	if (opts.enumsOnly) {
		return dmmf.datamodel.enums.map((e) => ({
			name: e.name,
			values: e.values.map((v) => ({
				name: v.name,
				dbName: v.dbName ?? null,
				documentation: v.documentation ?? null,
			})),
			documentation: e.documentation ?? null,
		}));
	}

	return dmmf;
}

async function main() {
	const files = await collectPrismaFiles(inputs);
	if (files.length === 0) {
		console.error('No .prisma files found for inputs:', inputs.join(' '));
		process.exit(1);
	}

	const contents = await Promise.all(files.map((f) => fs.readFile(f, 'utf8')));
	const schema = mergeSchemas(contents);

	// Prisma internals: parse schema into DMMF
	const dmmf = await getDMMF({ datamodel: schema });

	const outputObj = {
		meta: {
			files,
			fileCount: files.length,
			generatedAt: new Date().toISOString(),
		},
		result: reduceOutput(dmmf),
	};

	const json = JSON.stringify(outputObj, null, opts.pretty ? 2 : 0);

	if (opts.output) {
		await fs.writeFile(opts.output, json, 'utf8');
	} else {
		process.stdout.write(json + '\n');
	}
}

main().catch((err) => {
	console.error(err?.stack || err);
	process.exit(1);
});
