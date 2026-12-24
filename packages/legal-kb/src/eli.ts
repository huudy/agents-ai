/**
 * Minimal client for the Sejm ELI API (https://api.sejm.gov.pl/eli).
 * Public, unauthenticated, read-only.
 */

export const ELI_BASE_URL = 'https://api.sejm.gov.pl/eli'

export interface EliReference {
  id: string
  /** Usually the date the referenced act takes effect (ISO date) */
  date?: string
}

export interface EliAct {
  ELI: string
  title: string
  status: string
  announcementDate?: string | null
  entryIntoForce?: string | null
  textPDF?: boolean
  textHTML?: boolean
  references?: Record<string, EliReference[]>
  /** Text files of the act. Type "U" is the unified text (tekst ujednolicony) kept current by Kancelaria Sejmu. */
  texts?: EliTextFile[]
}

export interface EliTextFile {
  type: string
  fileName: string
}

export interface EliClientOptions {
  baseUrl?: string
  fetch?: typeof fetch
  timeoutMs?: number
  retries?: number
}

export class EliError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'EliError'
  }
}

export class EliClient {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly retries: number

  constructor(options: EliClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? ELI_BASE_URL
    this.fetchImpl = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.retries = options.retries ?? 2
  }

  async getAct(eli: string): Promise<EliAct> {
    const response = await this.request(`/acts/${assertEli(eli)}`)
    return (await response.json()) as EliAct
  }

  async getPdf(eli: string): Promise<Uint8Array> {
    const response = await this.request(`/acts/${assertEli(eli)}/text.pdf`)
    return new Uint8Array(await response.arrayBuffer())
  }

  pdfUrl(eli: string): string {
    return `${this.baseUrl}/acts/${assertEli(eli)}/text.pdf`
  }

  /** One of the act's text files listed in `texts`, e.g. the unified text ("U"). */
  async getTextFile(eli: string, file: EliTextFile): Promise<Uint8Array> {
    const response = await this.request(textFilePath(eli, file))
    return new Uint8Array(await response.arrayBuffer())
  }

  textFileUrl(eli: string, file: EliTextFile): string {
    return `${this.baseUrl}${textFilePath(eli, file)}`
  }

  private async request(path: string): Promise<Response> {
    let lastError: unknown
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          signal: AbortSignal.timeout(this.timeoutMs),
        })
        if (response.ok) return response
        // 4xx will not fix itself; retry only server errors.
        if (response.status < 500)
          throw new EliError(`ELI ${path}: HTTP ${response.status}`, response.status)
        lastError = new EliError(`ELI ${path}: HTTP ${response.status}`, response.status)
      } catch (error) {
        if (error instanceof EliError && error.status !== undefined && error.status < 500)
          throw error
        lastError = error
      }
      if (attempt < this.retries)
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
    }
    throw lastError instanceof Error ? lastError : new EliError(`ELI ${path}: request failed`)
  }
}

/** "DU/2011/151" -> [2011, 151]; used for ordering ELI ids numerically. */
export function eliOrder(eli: string): [number, number] {
  const [, year = '0', position = '0'] = /^[A-Z]+\/(\d+)\/(\d+)$/.exec(eli) ?? []
  return [Number(year), Number(position)]
}

function textFilePath(eli: string, file: EliTextFile): string {
  if (!/^[A-Z]$/.test(file.type) || !/^[\w.-]+\.pdf$/.test(file.fileName))
    throw new EliError(`Invalid text file: ${file.type}/${file.fileName}`)
  return `/acts/${assertEli(eli)}/text/${file.type}/${file.fileName}`
}

function assertEli(eli: string): string {
  if (!/^[A-Z]+\/\d{4}\/\d+$/.test(eli)) throw new EliError(`Invalid ELI id: ${eli}`)
  return eli
}
