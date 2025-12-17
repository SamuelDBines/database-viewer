#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import { Command } from 'commander';
import { parsePrismaSchema } from '@loancrate/prisma-schema-parser';

/**
 * AST types (from the package’s .d.ts):
 * - schema.kind === "schema", schema.declarations === SchemaDeclaration[]
 * - model.kind === "model" | "type" | "view", model.members includes fields (kind "field")
 * - field.type is a nested type: required/optional/list wrapping a base typeId/unsupported
 * :contentReference[oaicite:2]{index=2}
 */

const program = new Command();
program
	.name('prisma-to-json')
	.description(
		'Parse Prisma schema files from folder/globs and output JSON relationships'
	)
	.argument(
		'<input...>',
		'Folder(s), file(s), or glob(s) that contain .prisma files'
	)
	.option(
		'-o, --output <file>',
		'Write output JSON to a file (default: stdout)'
	)
	.option('--pretty', 'Pretty-print JSON', true)
	.option('--no-pretty', 'Minify JSON')
	.parse(process.argv);

const opts = program.opts();
const inputs = program.args;

/* ---------- file discovery ---------- */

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

		if (st?.isFile()) {
			if (input.endsWith('.prisma')) files.add(path.resolve(input));
			continue;
		}

		// treat as glob
		const matches = await fg([input], { absolute: true });
		matches
			.filter((m) => m.endsWith('.prisma'))
			.forEach((m) => files.add(path.resolve(m)));
	}

	return [...files].sort();
}

function mergeSchemas(fileContents) {
	// simplest multi-file approach: concatenate
	return fileContents.join('\n\n');
}

/* ---------- AST helpers ---------- */

function unwrapType(prismaType) {
	// PrismaType = BaseType | ListType | OptionalType | RequiredType
	// BaseType includes { kind:"typeId", name:{value:string} } or { kind:"unsupported", ... }
	let t = prismaType;
	let isList = false;
	let isOptional = false;

	while (
		t &&
		(t.kind === 'list' || t.kind === 'optional' || t.kind === 'required')
	) {
		if (t.kind === 'list') isList = true;
		if (t.kind === 'optional') isOptional = true;
		t = t.type;
	}

	// base
	const base =
		t?.kind === 'typeId'
			? t.name.value
			: t?.kind === 'unsupported'
			? 'Unsupported'
			: null;

	return { baseType: base, isList, isOptional };
}

function getRelationNameFromField(fieldDecl) {
	const attrs = fieldDecl.attributes ?? [];
	const rel = attrs.find(
		(a) =>
			a.kind === 'fieldAttribute' &&
			a.path?.kind === 'path' &&
			a.path.value?.[0] === 'relation'
	);
	if (!rel?.args?.length) return null;

	// args can be:
	// - a literal string: @relation("MyRel")
	// - a named argument: @relation(name: "MyRel", ...)
	// SchemaArgument = NamedArgument | SchemaExpression
	for (const arg of rel.args) {
		if (arg?.kind === 'namedArgument' && arg.name?.value === 'name') {
			const expr = arg.expression;
			if (expr?.kind === 'literal' && typeof expr.value === 'string')
				return expr.value;
		}
	}
	const first = rel.args[0];
	if (first?.kind === 'literal' && typeof first.value === 'string')
		return first.value;

	return null;
}

/* ---------- model + relation extraction ---------- */

function extractModels(schemaAst) {
	const decls = schemaAst.declarations ?? [];
	const models = decls.filter((d) => d.kind === 'model');

	return models.map((m) => {
		const fields = (m.members ?? []).filter((x) => x.kind === 'field');
		return {
			name: m.name.value,
			fields: fields.map((f) => {
				const { baseType, isList, isOptional } = unwrapType(f.type);
				return {
					name: f.name.value,
					type: baseType,
					isList,
					isOptional,
				};
			}),
		};
	});
}

function extractRelations(schemaAst) {
	const decls = schemaAst.declarations ?? [];
	const modelDecls = decls.filter((d) => d.kind === 'model');
	const modelNames = new Set(modelDecls.map((m) => m.name.value));

	const edges = [];

	for (const model of modelDecls) {
		const from = model.name.value;
		const fields = (model.members ?? []).filter((x) => x.kind === 'field');

		for (const field of fields) {
			const { baseType, isList, isOptional } = unwrapType(field.type);
			if (!baseType || !modelNames.has(baseType)) continue;

			edges.push({
				from,
				to: baseType,
				field: field.name.value,
				cardinality: isList ? '1:n' : '1:1',
				optional: isOptional,
				relationName: getRelationNameFromField(field),
			});
		}
	}

	return edges;
}

function normalizeRelations(relations) {
	// group by unordered pair to collapse obvious many-to-many (two list edges)
	const buckets = new Map();

	for (const r of relations) {
		const key = [r.from, r.to].sort().join('::');
		if (!buckets.has(key)) buckets.set(key, []);
		buckets.get(key).push(r);
	}

	const out = [];
	for (const rels of buckets.values()) {
		const hasTwo = rels.length === 2;
		const bothList = rels.every((r) => r.cardinality === '1:n');

		if (hasTwo && bothList) {
			out.push({
				type: 'many-to-many',
				models: [rels[0].from, rels[0].to],
				via: null, // (optional) you can detect explicit join models later
			});
		} else {
			for (const r of rels) out.push({ type: 'relation', ...r });
		}
	}
	return out;
}

/* ---------- main ---------- */

async function main() {
	const files = await collectPrismaFiles(inputs);
	if (!files.length) {
		console.error('No .prisma files found for:', inputs.join(' '));
		process.exit(1);
	}

	const contents = await Promise.all(files.map((f) => fs.readFile(f, 'utf8')));
	const schemaText = mergeSchemas(contents);

	const schemaAst = parsePrismaSchema(schemaText);

	const models = extractModels(schemaAst);
	const relations = normalizeRelations(extractRelations(schemaAst));

	const payload = {
		meta: {
			inputs,
			files,
			fileCount: files.length,
			generatedAt: new Date().toISOString(),
		},
		models,
		relations,
	};

	const json = JSON.stringify(payload, null, opts.pretty ? 2 : 0);
	if (opts.output) await fs.writeFile(opts.output, json, 'utf8');
	else process.stdout.write(json + '\n');
}

main().catch((err) => {
	console.error(err?.stack || err);
	process.exit(1);
});
