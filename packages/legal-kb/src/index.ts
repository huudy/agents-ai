import { DRIVING_PACK } from './packs/index.js'
export type {
  ActIndex,
  ActVersion,
  LegalChunk,
  LegalPack,
  LegalSource,
  ParagraphStyle,
  PendingAmendment,
  SearchHit,
} from './types.js'
export { DRIVING_PACK, getPack, PACKS, sourcesOf, TAX_PACK } from './packs/index.js'
/** @deprecated Use `DRIVING_PACK.sources`. */
export const DRIVING_SOURCES = DRIVING_PACK.sources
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
export {
  DEFAULT_DATA_DIR,
  loadKnowledgeBase,
  packDir,
  readActIndex,
  writeActIndex,
} from './store.js'
export type { LegalKnowledgeBase, LoadOptions } from './store.js'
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
