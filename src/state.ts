import * as vscode from 'vscode';

// ── Extension state ──────────────────────────────────────────────────────────

/**
 * Typed accessor for all persisted extension state.
 * Centralises key strings, types, and defaults so call-sites stay clean.
 */
export class ExtensionState {
  constructor(private readonly ctx: vscode.ExtensionContext) {}

  // ── VSCode Settings ────────────────────────────────────────────────────────

  getSettings(): Record<string, unknown> {
    const config = vscode.workspace.getConfiguration('sparql-qlue');
    return {
      format: {
        alignPredicates: config.get<boolean>('format.alignPredicates', false),
        alignPrefixes: config.get<boolean>('format.alignPrefixes', false),
        separatePrologue: config.get<boolean>('format.separatePrologue', true),
        capitalizeKeywords: config.get<boolean>('format.capitalizeKeywords', true),
        insertSpaces: config.get<boolean>('format.insertSpaces', true),
        tabSize: config.get<number>('format.tabSize', 2),
        whereNewLine: config.get<boolean>('format.whereNewLine', false),
        filterSameLine: config.get<boolean>('format.filterSameLine', true),
        lineLength: config.get<number>('format.lineLength', 120),
        contractTriples: config.get<boolean>('format.contractTriples', true),
        keepEmptyLines: config.get<boolean>('format.keepEmptyLines', false),
      },
      completion: {
        timeoutMs: config.get<number>('completion.timeoutMs', 10000),
        resultSizeLimit: config.get<number>('completion.resultSizeLimit', 50),
        subjectCompletionTriggerLength: config.get<number>('completion.subjectCompletionTriggerLength', 3),
        objectCompletionSuffix: config.get<boolean>('completion.objectCompletionSuffix', true),
        variableCompletionLimit: config.get<number>('completion.variableCompletionLimit', 10),
        sameSubjectSemicolon: config.get<boolean>('completion.sameSubjectSemicolon', true),
      },
      prefixes: {
        addMissing: config.get<boolean>('prefixes.addMissing', true),
        removeUnused: config.get<boolean>('prefixes.removeUnused', false),
      },
    };
  }

  // ── Global state ────────────────────────────────────────────────────────────

  getBackends(): Record<string, BackendConfig> {
    const backends = this.ctx.globalState.get<Record<string, BackendConfig>>('sparql-qlue.endpointBackends') ?? {};
    // Backends saved with an older qlue-ls keep their copy of the query templates
    for (const backend of Object.values(backends)) {
      for (const [name, query] of Object.entries(backend.queries ?? {})) {
        backend.queries[name] = migrateQueryVariables(query);
      }
    }
    return backends;
  }

  async setBackends(backends: Record<string, BackendConfig>): Promise<void> {
    await this.ctx.globalState.update('sparql-qlue.endpointBackends', backends);
  }

  getSavedEndpoints(): string[] {
    return this.ctx.globalState.get<string[]>('sparql-qlue.savedEndpoints') ?? [];
  }

  async setSavedEndpoints(endpoints: string[]): Promise<void> {
    await this.ctx.globalState.update('sparql-qlue.savedEndpoints', endpoints);
  }

  // ── Workspace state ──────────────────────────────────────────────────────────

  getFileEndpoints(): Record<string, string> {
    return this.ctx.workspaceState.get<Record<string, string>>('sparql-qlue.fileEndpoints') ?? {};
  }

  async setFileEndpoints(overrides: Record<string, string>): Promise<void> {
    await this.ctx.workspaceState.update('sparql-qlue.fileEndpoints', overrides);
  }
}

// ── Backend configuration ────────────────────────────────────────────────────

export interface SparqlExample {
  uri: string;
  comment: string;
  query: string;
}

// TODO: merge objectDatatype in objectClass
export interface ClassSchema {
  subjectClass: string;
  prop: string;
  objectClass?: string;
  objectDatatype?: string;
}

export type SparqlEngine = 'QLever' | 'GraphDB' | 'Virtuoso' | 'MillenniumDB' | 'Blazegraph' | 'Jena';

export const SPARQL_ENGINES: SparqlEngine[] = ['QLever', 'GraphDB', 'Virtuoso', 'MillenniumDB', 'Blazegraph', 'Jena'];

export interface BackendConfig {
  engine?: SparqlEngine;
  prefixMap: Record<string, string>;
  queries: Record<string, string>;
  examples?: SparqlExample[];
  classSchemas?: ClassSchema[];
}

/** Rename the `?qlue_ls_*` template variables used before qlue-ls 3.1.0 to the current `?qls_*` names.
 * The old alias held the rdfs:comment (now the description) and the old score is now the count. */
export function migrateQueryVariables(query: string): string {
  return query
    .replace(/\?qlue_ls_alias\b/g, '?qls_description')
    .replace(/\?qlue_ls_score\b/g, '?qls_count')
    .replace(/\?qlue_ls_/g, '?qls_');
}

export function defaultBackendConfig(): BackendConfig {
  return {
    prefixMap: { ...DEFAULT_PREFIX_MAP },
    queries: { ...DEFAULT_COMPLETION_QUERIES },
  };
}

export const DEFAULT_PREFIX_MAP: Record<string, string> = {
  activitystreams: 'https://www.w3.org/ns/activitystreams#',
  bd: 'http://www.bigdata.com/rdf#',
  bibo: 'http://purl.org/ontology/bibo/',
  busco: 'http://busco.ezlab.org/schema#',
  chebi: 'http://purl.obolibrary.org/obo/CHEBI_',
  cito: 'http://purl.org/spar/cito/',
  csvw: 'http://purl.org/csvw/vocab#',
  dblp: 'https://dblp.org/rdf/schema#',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcat: 'http://www.w3.org/ns/dcat#',
  dcmit: 'http://purl.org/dc/dcmitype/',
  dcterms: 'http://purl.org/dc/terms/',
  ECO: 'http://purl.obolibrary.org/obo/ECO_',
  ensembl: 'http://rdf.ebi.ac.uk/resource/ensembl/',
  hydra: 'http://www.w3.org/ns/hydra/core#',
  faldo: 'http://biohackathon.org/resource/faldo#',
  foaf: 'http://xmlns.com/foaf/0.1/',
  genex: 'http://purl.org/genex#',
  geo: 'http://www.opengis.net/ont/geosparql#',
  geof: 'http://www.opengis.net/def/function/geosparql/',
  go: 'http://purl.obolibrary.org/obo/GO_',
  mondo: 'http://purl.obolibrary.org/obo/MONDO_',
  np: 'http://www.nanopub.org/nschema#',
  npx: 'http://purl.org/nanopub/x/',
  obo: 'http://purl.obolibrary.org/obo/',
  oboInOwl: 'http://www.geneontology.org/formats/oboInOwl#',
  osmwiki: 'https://www.openstreetmap.org/wiki/Key:',
  owl: 'http://www.w3.org/2002/07/owl#',
  pav: 'http://purl.org/pav/',
  prov: 'http://www.w3.org/ns/prov#',
  pubmed: 'http://purl.uniprot.org/pubmed/',
  qudt: 'http://qudt.org/schema/qudt/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  rh: 'http://rdf.rhea-db.org/',
  schema: 'http://schema.org/',
  sd: 'http://www.w3.org/ns/sparql-service-description#',
  sh: 'http://www.w3.org/ns/shacl#',
  shex: 'http://www.w3.org/ns/shex#',
  sio: 'http://semanticscience.org/resource/',
  sioc: 'http://rdfs.org/sioc/ns#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  sp: 'http://spinrdf.org/sp#',
  stato: 'http://purl.obolibrary.org/obo/STATO_',
  taxon: 'http://purl.uniprot.org/taxonomy/',
  time: 'http://www.w3.org/2006/time#',
  uniparc: 'http://purl.uniprot.org/uniparc/',
  uniprot: 'http://purl.uniprot.org/uniprot/',
  up: 'http://purl.uniprot.org/core/',
  vcard: 'http://www.w3.org/2006/vcard/ns#',
  voag: 'http://voag.linkedmodel.org/schema/voag#',
  void: 'http://rdfs.org/ns/void#',
  wd: 'http://www.wikidata.org/entity/',
  wdt: 'http://www.wikidata.org/prop/direct/',
  wikibase: 'http://wikiba.se/ontology#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
};

export const DEFAULT_ENDPOINTS: string[] = [
  'https://sparql.uniprot.org/sparql',
  'https://sparql.dblp.org/sparql',
  'https://query.wikidata.org/sparql',
  'https://commons-query.wikimedia.org/sparql',
  'https://qlever.dev/api/wikidata',
  'https://qlever.dev/api/wikimedia-commons',
  'https://qlever.dev/api/osm-planet',
  'https://qlever.dev/api/freebase',
  'https://qlever.dev/api/imdb',
  'https://www.bgee.org/sparql/',
  'https://sparql.omabrowser.org/sparql/',
  'https://beta.sparql.swisslipids.org/',
  'https://sparql.rhea-db.org/sparql/',
  'https://sparql.cellosaurus.org/sparql',
  'https://sparql.sibils.org/sparql',
  'https://kg.earthmetabolome.org/metrin/api/',
  'https://hamap.expasy.org/sparql/',
  'https://rdf.metanetx.org/sparql/',
  'https://sparql.orthodb.org/sparql',
  'https://sparql.wikipathways.org/sparql/',
  'https://id.nlm.nih.gov/mesh/sparql',
  'https://agrovoc.fao.org/sparql',
  'https://data.europa.eu/sparql',
];

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const OWL = 'http://www.w3.org/2002/07/owl#';
/** Rows read by a sampled source: keeps it fast on large endpoints, and exact on smaller results. */
const SAMPLE_ROWS = 100000;
/** Smaller sample for the fallback templates, which have to answer on slow endpoints too. */
const FALLBACK_SAMPLE_ROWS = 10000;
/** Schema terms read by a declared source. */
const DECLARED_TERMS = 1000;

// Notes on the generic templates below, checked against all DEFAULT_ENDPOINTS:
// - No PREFIX declarations: some endpoints reject a prefix declared twice, and
//   "prefix_declarations" already holds the prefixes declared in the document.
// - Labels, descriptions and counts go through STR(): Virtuoso returns typed literals
//   with the "typed-literal" type, which qlue-ls fails to parse.
// - Counts use COUNT(?qls_entity) on a single triple pattern, the form engines like QLever optimize.

// ── Candidate sources: each binds ?qls_entity and its number of uses ?k ──────

/** Uses of each ?qls_entity matching the pattern, over the whole endpoint. */
const exact = (pattern: string) =>
  `{ SELECT ?qls_entity (COUNT(?qls_entity) AS ?k) WHERE { ${pattern} } GROUP BY ?qls_entity }`;

/** Uses of each ?qls_entity in the first matches of the pattern. */
const sampled = (pattern: string, rows = SAMPLE_ROWS, counted = '?qls_entity', vars = '?qls_entity') =>
  `{ SELECT ?qls_entity (COUNT(${counted}) AS ?k) WHERE {
        { SELECT ${vars} WHERE { ${pattern} } LIMIT ${rows} }
      } GROUP BY ?qls_entity }`;

/** Terms declared with one of the given types in the schema, cheap to list on any endpoint.
 * Bounded because some endpoints declare whole ontologies (Wikidata properties, ChEBI classes). */
const declared = (types: string[]) =>
  `{ SELECT ?qls_entity (0 AS ?k) WHERE { VALUES ?type { ${types.map((t) => `<${t}>`).join(' ')} } ?qls_entity a ?type } LIMIT ${DECLARED_TERMS} }`;

/** Merge candidate sources. The final empty source keeps a UNION in every query: without one,
 * Virtuoso pushes the search term filter into the triple scan, then ignores it or times out. */
const candidates = (sources: string) =>
  `{ SELECT ?qls_entity (MAX(?k) AS ?n) WHERE {
      ${sources}
      UNION
      { SELECT ?qls_entity (0 AS ?k) WHERE { ?qls_entity a <urn:sparql-qlue:none> } }
    } GROUP BY ?qls_entity }`;

/** Add label and description to the candidates, keep those matching the search term, most used first. */
const describeAndRank = (sources: string) => `{% include "prefix_declarations" %}
SELECT ?qls_entity (STR(SAMPLE(?label)) AS ?qls_label) (STR(SAMPLE(?comment)) AS ?qls_description) (STR(?n) AS ?qls_count) WHERE {
  ${candidates(sources)}
  {% if search_term_uncompressed %}
  FILTER(STRSTARTS(STR(?qls_entity), "{{ search_term_uncompressed }}"))
  {% endif %}
  OPTIONAL { ?qls_entity <${RDFS}label> ?label }
  OPTIONAL { ?qls_entity <${RDFS}comment> ?comment }
  {% if search_term_uncompressed %}
  {% elif search_term %}
  {# A prefix not declared in the document is not expanded: search for the local name #}
  {% set term = search_term | split(pat=":") | last %}
  FILTER(REGEX(STR(?qls_entity), "{{ term }}[^/#:]*$", "i") || REGEX(STR(?label), "{{ term }}", "i"))
  {% endif %}
} GROUP BY ?qls_entity ?n ORDER BY DESC(?n)
LIMIT {{ limit }} OFFSET {{ offset }}`;

/** Generic completion and hover query templates, used for endpoints without a specific configuration.
 *
 * qlue-ls runs the context sensitive and insensitive templates together, and uses the insensitive
 * result when the sensitive query fails or times out. The sensitive templates are therefore precise,
 * and the insensitive ones only use sources that answer quickly on any endpoint.
 */
export const DEFAULT_COMPLETION_QUERIES: Record<string, string> = {
  // Entities whose label starts with the search term, or whose IRI starts with the typed prefixed name
  subjectCompletion: `{% include "prefix_declarations" %}
SELECT ?qls_entity (STR(SAMPLE(?label)) AS ?qls_label) (STR(SAMPLE(?comment)) AS ?qls_description) WHERE {
  {
    SELECT ?qls_entity ?label WHERE {
      ?qls_entity <${RDFS}label> ?label .
      {# Prefix REGEX on the bare variable is the form QLever answers from its index #}
      {% if search_term_uncompressed %}
      FILTER(REGEX(STR(?qls_entity), "^{{ search_term_uncompressed }}"))
      {% elif search_term %}
      FILTER(REGEX(?label, "^{{ search_term }}"))
      {% endif %}
    } LIMIT {{ limit }} OFFSET {{ offset }}
  }
  OPTIONAL { ?qls_entity <${RDFS}comment> ?comment }
} GROUP BY ?qls_entity`,

  // Predicates of the entities matching the query so far, ranked by the number of entities using them
  predicateCompletionContextSensitive: describeAndRank(`{% if subject is variable and context %}
      ${sampled('{{ context }} {{ local_context }}', SAMPLE_ROWS, 'DISTINCT {{ subject }}', '{{ subject }} ?qls_entity')}
      {% else %}
      ${exact('{{ local_context }}')}
      {% endif %}`),

  predicateCompletionContextInsensitive: describeAndRank(`{% if subject is variable %}
      ${declared([`${RDF}Property`, `${OWL}ObjectProperty`, `${OWL}DatatypeProperty`, `${OWL}AnnotationProperty`])}
      UNION
      {% endif %}
      ${sampled('{{ local_context }}', FALLBACK_SAMPLE_ROWS)}`),

  // Objects used with the predicate, among the entities matching the query so far when there are some
  objectCompletionContextSensitive: describeAndRank(`{% if context %}
      ${sampled('{{ context }} {{ local_context }}')}
      {% else %}
      ${exact('{{ local_context }}')}
      {% endif %}`),

  // Declared classes are only relevant when completing the object of rdf:type
  objectCompletionContextInsensitive:
    describeAndRank(`{% if " a " in local_context or "rdf:type" in local_context or "rdf-syntax-ns#type" in local_context %}
      ${declared([`${OWL}Class`, `${RDFS}Class`])}
      UNION
      {% endif %}
      ${sampled('{{ local_context }}', FALLBACK_SAMPLE_ROWS)}`),

  hover: `{% include "prefix_declarations" %}
SELECT ?qls_label WHERE {
  OPTIONAL { {{ entity }} <${RDFS}label> ?label }
  OPTIONAL { {{ entity }} <${RDFS}comment> ?comment }
  BIND (
    IF(BOUND(?label) && BOUND(?comment),
      CONCAT(STR(?label), ": ", STR(?comment)),
      COALESCE(STR(?label), STR(?comment), STR({{ entity }}))
    ) AS ?qls_label
  )
} LIMIT 1`,
};

// ------------------- Qlue-ls default completion queries -------------------

// export const DEFAULT_COMPLETION_QUERIES: Record<string, string> = {
//   subjectCompletion: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       ?qlue_ls_entity ?p ?o .
//       {% if search_term %}
//       ?qlue_ls_entity rdfs:label ?searchLabel .
//       FILTER(LANG(?searchLabel) = "en" || LANG(?searchLabel) = "")
//       FILTER(REGEX(STR(?searchLabel), "^{{ search_term }}", "i"))
//       {% endif %}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
// }`,

//   predicateCompletionContextInsensitive: `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: scan all triples and rank predicates by usage frequency
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       ?s ?qlue_ls_entity ?o .
//       {% if search_term_uncompressed %}
//       # User typed a prefixed IRI (e.g. rdf:type) — match against the expanded IRI string
//       FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       # User typed a plain text term — match against the predicate's label;
//       # accept English labels and untagged literals so language-free graphs still work
//       ?qlue_ls_entity rdfs:label ?searchLabel .
//       FILTER(LANG(?searchLabel) = "en" || LANG(?searchLabel) = "")
//       FILTER(REGEX(STR(?searchLabel), "^{{ search_term }}", "i"))
//       {% endif %}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
// }`,

//   predicateCompletionContextSensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: use surrounding context + local triple pattern to find
//     # predicates actually used in this subject's neighbourhood
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       {{ context }}
//       {{ local_context }}
//       {% if search_term_uncompressed %}
//       # User typed a prefixed IRI (e.g. rdf:type) — match against the expanded IRI string
//       FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       # User typed a plain text term — match against the predicate's label;
//       # accept English labels and untagged literals so language-free graphs still work
//       ?qlue_ls_entity rdfs:label ?searchLabel .
//       FILTER(LANG(?searchLabel) = "en" || LANG(?searchLabel) = "")
//       FILTER(REGEX(STR(?searchLabel), "^{ search_term }}", "i"))
//       {% endif %}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
// }`,

//   objectCompletionContextInsensitive: `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: scan all object positions, restrict to IRIs to avoid surfacing
//     # raw string/numeric literals as completion candidates
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       ?s ?p ?qlue_ls_entity .
//       FILTER(isIRI(?qlue_ls_entity))
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
//   {% if search_term_uncompressed %}
//   # User typed a prefixed IRI — match against the expanded IRI string
//   FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//   {% elif search_term %}
//   # User typed plain text — match against label or description;
//   # applied in the outer query so it can reference the fetched label/alias variables
//   FILTER(
//     REGEX(STR(?qlue_ls_label), "^{{ search_term }}", "i")
//     || REGEX(STR(?qlue_ls_alias), "^{{ search_term }}", "i")
//   )
//   {% endif %}
// }`,

//   objectCompletionContextSensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: use surrounding context + local triple pattern to narrow
//     # candidate objects to those consistent with the known predicate/subject
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       {{ context }}
//       {{ local_context }}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
//   {% if search_term_uncompressed %}
//   # User typed a prefixed IRI — match against the expanded IRI string
//   FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//   {% elif search_term %}
//   # User typed plain text — match against label or description;
//   # applied in the outer query so it can reference the fetched label/alias variables
//   FILTER(
//     REGEX(STR(?qlue_ls_label), "^{{ search_term }}", "i")
//     || REGEX(STR(?qlue_ls_alias), "^{{ search_term }}", "i")
//   )
//   {% endif %}
// }`,
//   valuesCompletionContextInsensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: local_context is a BIND(?var AS ?qlue_ls_entity) expression;
//     # no surrounding context available, so rank by general occurrence count
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       {{ local_context }}
//       ?qlue_ls_entity ?p ?o .
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
//   {% if search_term_uncompressed %}
//   # User typed a prefixed IRI — match against the expanded IRI string
//   FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//   {% elif search_term %}
//   # User typed plain text — match against label or description;
//   # applied in the outer query so it can reference the fetched label/alias variables
//   FILTER(
//     REGEX(STR(?qlue_ls_label), "^{{ search_term }}", "i")
//     || REGEX(STR(?qlue_ls_alias), "^{{ search_term }}", "i")
//   )
//   {% endif %}
// }`,
//   valuesCompletionContextSensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias ?qlue_ls_count WHERE {
//   {
//     # Inner query: local_context is a BIND(?var AS ?qlue_ls_entity) expression;
//     # context contains the connected triple patterns that constrain valid values
//     SELECT ?qlue_ls_entity (COUNT(*) AS ?qlue_ls_count) WHERE {
//       {{ context }}
//       {{ local_context }}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }}
//     OFFSET {{ offset }}
//   }
//   # Fetch human-readable label for display; prefer English, allow untagged fallback
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description for the completion item detail line
//   OPTIONAL {
//     ?qlue_ls_entity rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
//   {% if search_term_uncompressed %}
//   # User typed a prefixed IRI — match against the expanded IRI string
//   FILTER(STRSTARTS(STR(?qlue_ls_entity), "^{{ search_term_uncompressed }}"))
//   {% elif search_term %}
//   # User typed plain text — match against label or description;
//   # applied in the outer query so it can reference the fetched label/alias variables
//   FILTER(
//     REGEX(STR(?qlue_ls_label), "^{{ search_term }}", "i")
//     || REGEX(STR(?qlue_ls_alias), "^{{ search_term }}", "i")
//   )
//   {% endif %}
// }`,
//   hover: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// # {{ entity }} is the IRI currently under the cursor
// # Both fields are OPTIONAL so the tooltip still renders if only one is present
// SELECT ?qlue_ls_label ?qlue_ls_alias WHERE {
//   # Fetch human-readable label; prefer English, allow untagged fallback
//   OPTIONAL {
//     {{ entity }} rdfs:label ?qlue_ls_label .
//     FILTER(LANG(?qlue_ls_label) = "en" || LANG(?qlue_ls_label) = "")
//   }
//   # Fetch description shown as secondary detail in the tooltip
//   OPTIONAL {
//     {{ entity }} rdfs:comment ?qlue_ls_alias .
//     FILTER(LANG(?qlue_ls_alias) = "en" || LANG(?qlue_ls_alias) = "")
//   }
// }
// LIMIT 1`,
// };

// ----------- With subqueries

// export const DEFAULT_COMPLETION_QUERIES: Record<string, string> = {
//   subjectCompletion: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_label ?qlue_ls_alias WHERE {
//   {
//     SELECT ?qlue_ls_entity (SAMPLE(?label) AS ?qlue_ls_label) WHERE {
//       ?qlue_ls_entity a ?type ; rdfs:label ?label .
//       {% if search_term_uncompressed %}
//       FILTER (STRSTARTS(STR(?qlue_ls_entity), "{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       FILTER REGEX(?label, "^{{ search_term }}", "i")
//       {% endif %}
//     }
//     GROUP BY ?qlue_ls_entity
//     ORDER BY DESC(COUNT(*))
//     LIMIT {{ limit }} OFFSET {{ offset }}
//   }
//   OPTIONAL { ?qlue_ls_entity rdfs:comment ?qlue_ls_alias }
// }`,

//   predicateCompletionContextInsensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_score ?qlue_ls_label ?qlue_ls_alias WHERE {
//   {
//     SELECT ?qlue_ls_entity ?qlue_ls_score WHERE {
//       { SELECT ?qlue_ls_entity (COUNT(?qlue_ls_entity) AS ?qlue_ls_score) WHERE {
//           {{local_context}}
//         } GROUP BY ?qlue_ls_entity
//       }
//       {% if search_term_uncompressed %}
//       FILTER (STRSTARTS(STR(?qlue_ls_entity), "{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       OPTIONAL { ?qlue_ls_entity rdfs:label ?tmpLabel }
//       FILTER REGEX(STR(?tmpLabel), "{{ search_term }}", "i")
//       {% endif %}
//     } ORDER BY DESC(?qlue_ls_score)
//     LIMIT {{ limit }} OFFSET {{ offset }}
//   }
//   OPTIONAL { ?qlue_ls_entity rdfs:label ?qlue_ls_label }
//   OPTIONAL { ?qlue_ls_entity rdfs:comment ?qlue_ls_alias }
// } ORDER BY DESC(?qlue_ls_score)`,

//   predicateCompletionContextSensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_score ?qlue_ls_label ?qlue_ls_alias WHERE {
//   {
//     SELECT ?qlue_ls_entity ?qlue_ls_score WHERE {
//       {
//         SELECT ?qlue_ls_entity (
//           {% if subject is variable and context %}
//           COUNT(DISTINCT {{ subject }})
//           {% else %}
//           COUNT(?qlue_ls_entity)
//           {% endif %}
//           AS ?qlue_ls_score) WHERE {
//           {% if subject is variable and context %}
//           {{ context }} {{ local_context }}
//           {% else %}
//           {{ local_context }}
//           {% endif %}
//         } GROUP BY ?qlue_ls_entity
//       }
//       {% if search_term_uncompressed %}
//       FILTER (STRSTARTS(STR(?qlue_ls_entity), "{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       OPTIONAL { ?qlue_ls_entity rdfs:label ?tmpLabel }
//       FILTER REGEX(STR(?tmpLabel), "{{ search_term }}", "i")
//       {% endif %}
//     } ORDER BY DESC(?qlue_ls_score)
//     LIMIT {{ limit }} OFFSET {{ offset }}
//   }
//   OPTIONAL { ?qlue_ls_entity rdfs:label ?qlue_ls_label }
//   OPTIONAL { ?qlue_ls_entity rdfs:comment ?qlue_ls_alias }
// } ORDER BY DESC(?qlue_ls_score)`,

//   objectCompletionContextInsensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_count (SAMPLE(?name) AS ?qlue_ls_label) (SAMPLE(?alias) AS ?qlue_ls_alias) WHERE {
//   {
//     SELECT ?qlue_ls_entity ?qlue_ls_count WHERE {
//       { SELECT ?qlue_ls_entity (COUNT(?qlue_ls_entity) AS ?qlue_ls_count) WHERE {
//           {{ local_context }}
//         } GROUP BY ?qlue_ls_entity
//       }
//       {% if search_term_uncompressed %}
//       FILTER (STRSTARTS(STR(?qlue_ls_entity), "{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       OPTIONAL { ?qlue_ls_entity rdfs:label ?tmpLabel }
//       FILTER REGEX(?tmpLabel, "^{{ search_term }}", "i")
//       {% endif %}
//     } ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }} OFFSET {{ offset }}
//   }
//   OPTIONAL { ?qlue_ls_entity rdfs:label ?label }
//   OPTIONAL { ?qlue_ls_entity rdfs:comment ?alias }
//   BIND(COALESCE(?label, STR(?qlue_ls_entity)) AS ?name)
// }
// GROUP BY ?qlue_ls_entity ?qlue_ls_count
// ORDER BY DESC(?qlue_ls_count)`,

//   objectCompletionContextSensitive: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_entity ?qlue_ls_count (SAMPLE(?name) AS ?qlue_ls_label) (SAMPLE(?alias) AS ?qlue_ls_alias) WHERE {
//   {
//     SELECT ?qlue_ls_entity ?qlue_ls_count WHERE {
//       { SELECT ?qlue_ls_entity (COUNT(?qlue_ls_entity) AS ?qlue_ls_count) WHERE {
//           {{ context }} {{ local_context }} .
//         } GROUP BY ?qlue_ls_entity
//       }
//       {% if search_term_uncompressed %}
//       FILTER (STRSTARTS(STR(?qlue_ls_entity), "{{ search_term_uncompressed }}"))
//       {% elif search_term %}
//       OPTIONAL { ?qlue_ls_entity rdfs:label ?tmpLabel }
//       FILTER REGEX(?tmpLabel, "^{{ search_term }}", "i")
//       {% endif %}
//     } ORDER BY DESC(?qlue_ls_count)
//     LIMIT {{ limit }} OFFSET {{ offset }}
//   }
//   OPTIONAL { ?qlue_ls_entity rdfs:label ?label }
//   OPTIONAL { ?qlue_ls_entity rdfs:comment ?alias }
//   BIND(COALESCE(?label, STR(?qlue_ls_entity)) AS ?name)
// }
// GROUP BY ?qlue_ls_entity ?qlue_ls_count
// ORDER BY DESC(?qlue_ls_count)`,

//   hover: `{% include "prefix_declarations" %}
// PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
// SELECT ?qlue_ls_label WHERE {
//   OPTIONAL { {{ entity }} rdfs:label ?label }
//   OPTIONAL { {{ entity }} rdfs:comment ?comment }
//   BIND (
//     IF(BOUND(?label) && BOUND(?comment),
//       CONCAT(STR(?label), ": ", STR(?comment)),
//       COALESCE(STR(?label), STR(?comment), STR({{ entity }}))
//     ) AS ?qlue_ls_label
//   )
// } LIMIT 1`,
// };
