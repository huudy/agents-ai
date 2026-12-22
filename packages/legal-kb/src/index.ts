export type {
  ActIndex,
  ActVersion,
  LegalChunk,
  LegalSource,
  PendingAmendment,
  SearchHit,
} from './types.js'
export { DRIVING_SOURCES } from './sources.js'
export {
  cleanPdfText,
  compareUnitNumbers,
  formatCitation,
  parseAct,
  parseLegalStateDate,
} from './parse.js'
export { LegalSearchIndex, stem, tokenize } from './search.js'
export type { SearchOptions } from './search.js'
export { EliClient, EliError, ELI_BASE_URL } from './eli.js'
export type { EliAct, EliClientOptions } from './eli.js'
export { buildActIndex, diffIndex, extractPdfText } from './sync.js'
export type { IndexChange, PdfTextExtractor } from './sync.js'
export { DEFAULT_DATA_DIR, loadKnowledgeBase, readActIndex, writeActIndex } from './store.js'
export type { LegalKnowledgeBase } from './store.js'
export {
  locateQuote,
  missingNumbers,
  normalizeLegalText,
  parseBases,
  parseBasis,
  quoteSimilarity,
  resolveSourceId,
  verifyCitation,
  verifyCitations,
} from './verify.js'
export type { CitationClaim, CitationVerdict, ParsedBasis, VerificationStatus } from './verify.js'
