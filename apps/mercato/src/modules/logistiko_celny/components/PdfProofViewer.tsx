"use client"
import * as React from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

interface DocumentInfo {
  id: string
  documentType: string
  fileName: string
}

interface PdfProofViewerProps {
  shipmentId: string
  documents: DocumentInfo[]
  activeDocId: string | null
  onDocChange: (docId: string) => void
  highlightQuote: string | null
  highlightPage: number | null
}

interface TextItem {
  str: string
  transform: number[]
  width: number
  height: number
}

interface HighlightRect {
  left: number
  top: number
  width: number
  height: number
}

const DOC_TYPE_LABELS: Record<string, string> = {
  bill_of_lading: 'B/L',
  commercial_invoice: 'Invoice',
  packing_list: 'Packing List',
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

function itemToRect(item: TextItem, scale: number, pageHeightPts: number): HighlightRect {
  const transform = item.transform
  const fontSize = Math.sqrt(transform[0] * transform[0] + transform[1] * transform[1])
  const xPts = transform[4]
  const yPts = transform[5]

  return {
    left: xPts * scale,
    top: (pageHeightPts - yPts - fontSize) * scale,
    width: (item.width || fontSize * item.str.length * 0.6) * scale,
    height: fontSize * scale * 1.2,
  }
}

/** Find all positions of `search` within `text` */
function findAllOccurrences(text: string, search: string): number[] {
  const positions: number[] = []
  let pos = 0
  while (pos <= text.length - search.length) {
    const found = text.indexOf(search, pos)
    if (found === -1) break
    positions.push(found)
    pos = found + 1
  }
  return positions
}

/** Check if match at [start, end) sits on word boundaries in text */
function isWordBounded(text: string, start: number, end: number): boolean {
  const before = start === 0 || /\W/.test(text[start - 1])
  const after = end >= text.length || /\W/.test(text[end])
  return before && after
}

/** Map a match position in concatenated text back to the overlapping TextItem rects */
function matchToRects(
  textItems: TextItem[],
  matchStart: number,
  matchLen: number,
  scale: number,
  pageHeightPts: number,
): HighlightRect[] {
  const rects: HighlightRect[] = []
  let charPos = 0
  for (const item of textItems) {
    const normalizedItem = normalizeText(item.str)
    const itemLen = normalizedItem.length + 1 // +1 for space separator
    const itemEnd = charPos + itemLen

    if (itemEnd > matchStart && charPos < matchStart + matchLen) {
      rects.push(itemToRect(item, scale, pageHeightPts))
    }
    charPos = itemEnd
  }
  return rects
}

function findTextHighlights(
  textItems: TextItem[],
  quote: string,
  scale: number,
  pageHeightPts: number,
): HighlightRect[] {
  if (!quote || textItems.length === 0) return []

  const normalizedQuote = normalizeText(quote)

  // Too short to match reliably — skip highlighting
  if (normalizedQuote.length < 3) return []

  const concatenated = normalizeText(textItems.map((item) => item.str).join(' '))

  // Strategy 1: find all exact substring matches, prefer word-bounded, take last
  const positions = findAllOccurrences(concatenated, normalizedQuote)
  if (positions.length > 0) {
    const wordBounded = positions.filter((p) => isWordBounded(concatenated, p, p + normalizedQuote.length))
    // Prefer word-bounded matches; take the last one (data appears after headers)
    const bestMatch = wordBounded.length > 0
      ? wordBounded[wordBounded.length - 1]
      : positions[positions.length - 1]
    return matchToRects(textItems, bestMatch, normalizedQuote.length, scale, pageHeightPts)
  }

  // Strategy 2: word-level fuzzy matching — require all significant words to match
  const quoteWords = normalizedQuote.split(' ').filter((w) => w.length > 2)
  if (quoteWords.length < 2) return []

  const rects: HighlightRect[] = []
  for (const item of textItems) {
    const normalizedItem = normalizeText(item.str)
    // Check each word with word-boundary awareness (not substring of longer word)
    const matchCount = quoteWords.filter((word) => {
      const wordRegex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
      return wordRegex.test(normalizedItem)
    }).length
    if (matchCount >= Math.ceil(quoteWords.length * 0.6)) {
      rects.push(itemToRect(item, scale, pageHeightPts))
    }
  }
  return rects
}

export default function PdfProofViewer({
  shipmentId,
  documents,
  activeDocId,
  onDocChange,
  highlightQuote,
  highlightPage,
}: PdfProofViewerProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [pdfDataCache, setPdfDataCache] = React.useState<Record<string, string>>({})
  const [loading, setLoading] = React.useState(false)
  const [currentPage, setCurrentPage] = React.useState(1)
  const [totalPages, setTotalPages] = React.useState(0)
  const [highlights, setHighlights] = React.useState<HighlightRect[]>([])
  const [isScanned, setIsScanned] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [zoomLevel, setZoomLevel] = React.useState(1.0)
  const pdfDocRef = React.useRef<PDFDocumentProxy | null>(null)
  const cachedDocIdRef = React.useRef<string | null>(null)
  const renderTaskRef = React.useRef<{ cancel: () => void } | null>(null)

  const clampZoom = (z: number) => Math.min(3.0, Math.max(0.5, Math.round(z * 100) / 100))

  // Trackpad pinch-to-zoom (wheel + ctrlKey)
  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return

    function handleWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoomLevel((prev) => clampZoom(prev - e.deltaY * 0.01))
    }

    container.addEventListener('wheel', handleWheel, { passive: false })
    return () => container.removeEventListener('wheel', handleWheel)
  }, [])

  // Fetch PDF data when active document changes
  React.useEffect(() => {
    if (!activeDocId) return
    if (pdfDataCache[activeDocId]) return

    setLoading(true)
    setError(null)
    fetch(`/api/logistiko_celny/customs/shipments/${shipmentId}/documents/${activeDocId}/file`)
      .then((response) => {
        if (!response.ok) throw new Error('Failed to load document')
        return response.json()
      })
      .then((data: { fileData: string }) => {
        if (data.fileData) {
          setPdfDataCache((prev) => ({ ...prev, [activeDocId]: data.fileData }))
        } else {
          setError('No file data available')
        }
      })
      .catch((fetchError) => {
        setError(fetchError instanceof Error ? fetchError.message : 'Failed to load document')
      })
      .finally(() => setLoading(false))
  }, [activeDocId, shipmentId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Navigate to highlight page when a verify request comes in
  React.useEffect(() => {
    if (highlightPage && highlightPage > 0 && highlightPage <= totalPages) {
      setCurrentPage(highlightPage)
    }
  }, [highlightPage, highlightQuote]) // eslint-disable-line react-hooks/exhaustive-deps

  // Render PDF page when data/page changes
  React.useEffect(() => {
    if (!activeDocId) return
    const base64 = pdfDataCache[activeDocId]
    if (!base64) return

    let cancelled = false

    async function renderPage() {
      setError(null)
      try {
        const pdfjsLib = await import('pdfjs-dist')

        // Set worker source
        if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`
        }

        // Load PDF document (reuse if same)
        if (!pdfDocRef.current || cachedDocIdRef.current !== activeDocId) {
          const binaryData = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
          const loadingTask = pdfjsLib.getDocument({ data: binaryData })
          const pdfDoc = await loadingTask.promise
          cachedDocIdRef.current = activeDocId
          pdfDocRef.current = pdfDoc
          if (!cancelled) setTotalPages(pdfDoc.numPages)
        }

        if (cancelled) return
        const pdfDoc = pdfDocRef.current!
        const pageNum = Math.min(currentPage, pdfDoc.numPages)
        const page = await pdfDoc.getPage(pageNum)

        const canvas = canvasRef.current
        if (!canvas || cancelled) return

        // Scale to fit container width, then apply zoom
        const containerWidth = containerRef.current?.clientWidth ?? 500
        const unscaledViewport = page.getViewport({ scale: 1 })
        const baseScale = containerWidth / unscaledViewport.width
        const scale = baseScale * zoomLevel
        const viewport = page.getViewport({ scale })

        canvas.width = viewport.width
        canvas.height = viewport.height

        const ctx = canvas.getContext('2d')
        if (!ctx) return

        // Cancel any in-flight render before starting a new one
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel()
          renderTaskRef.current = null
        }

        const renderTask = page.render({ canvasContext: ctx, viewport })
        renderTaskRef.current = renderTask
        await renderTask.promise
        renderTaskRef.current = null

        // Get text layer for highlighting
        const textContent = await page.getTextContent()
        const textItems: TextItem[] = []
        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string' && item.str.trim()) {
            textItems.push({
              str: item.str,
              transform: item.transform,
              width: item.width,
              height: item.height,
            })
          }
        }

        // Check if this is a scanned document (no/minimal text layer)
        if (!cancelled) {
          setIsScanned(textItems.length < 5)
        }

        // Find highlights if we have a quote and we're on the right page
        if (!cancelled && highlightQuote && currentPage === (highlightPage ?? 1)) {
          const rects = findTextHighlights(
            textItems,
            highlightQuote,
            scale,
            unscaledViewport.height,
          )
          setHighlights(rects)
          // Scroll the first highlight into view
          if (rects.length > 0 && containerRef.current) {
            const scrollContainer = containerRef.current
            const firstRect = rects[0]
            // Account for notices/overlays above the canvas wrapper
            const canvasWrapperTop = canvasRef.current?.parentElement?.offsetTop ?? 0
            // Center the highlight in the visible area (both axes for zoom support)
            const targetX = firstRect.left + firstRect.width / 2 - scrollContainer.clientWidth / 2
            const targetY = canvasWrapperTop + firstRect.top + firstRect.height / 2 - scrollContainer.clientHeight / 2
            setTimeout(() => scrollContainer.scrollTo({
              left: Math.max(0, targetX),
              top: Math.max(0, targetY),
              behavior: 'smooth',
            }), 50)
          }
        } else if (!cancelled) {
          setHighlights([])
        }
      } catch (renderError) {
        // Ignore cancellation errors (expected when a new render supersedes this one)
        const message = renderError instanceof Error ? renderError.message : String(renderError)
        if (message.includes('cancelled') || message.includes('Rendering cancelled')) return
        if (!cancelled) {
          console.error('[PdfProofViewer] Render error:', renderError)
          setError('Failed to render PDF')
        }
      }
    }

    renderPage()
    return () => {
      cancelled = true
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel()
        renderTaskRef.current = null
      }
    }
  }, [activeDocId, pdfDataCache, currentPage, highlightQuote, highlightPage, zoomLevel]) // eslint-disable-line react-hooks/exhaustive-deps

  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="text-xs text-muted-foreground">No documents uploaded yet.</p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border bg-card flex flex-col h-full">
      {/* Document selector tabs */}
      <div className="flex border-b border-border px-2 pt-1 shrink-0">
        {documents.map((doc) => (
          <button
            key={doc.id}
            onClick={() => {
              onDocChange(doc.id)
              setCurrentPage(1)
              setHighlights([])
              setZoomLevel(1.0)
            }}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 -mb-px ${
              activeDocId === doc.id
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {DOC_TYPE_LABELS[doc.documentType] ?? doc.documentType}
          </button>
        ))}
      </div>

      {/* PDF viewer area */}
      <div className="flex-1 overflow-auto" ref={containerRef}>
        {loading && (
          <div className="flex items-center justify-center p-8">
            <p className="text-xs text-muted-foreground">Loading PDF...</p>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-center p-8">
            <p className="text-xs text-red-400">{error}</p>
          </div>
        )}

        {!loading && !error && !activeDocId && (
          <div className="flex items-center justify-center p-8">
            <p className="text-xs text-muted-foreground">Select a document to view</p>
          </div>
        )}

        {/* Scanned document notice */}
        {isScanned && activeDocId && !loading && (
          <div className="mx-2 mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-1.5">
            <p className="text-xs text-amber-300">
              Scanned document — text highlighting unavailable.
            </p>
          </div>
        )}

        {/* Quote overlay when highlighting */}
        {highlightQuote && activeDocId && !loading && (
          <div className="mx-2 mt-2 rounded border border-blue-500/30 bg-blue-500/10 px-3 py-1.5">
            <p className="text-xs text-blue-300 font-mono">
              &ldquo;{highlightQuote}&rdquo;
            </p>
          </div>
        )}

        {/* Canvas + highlight overlays */}
        <div className="relative inline-block">
          <canvas ref={canvasRef} className="block" />

          {/* Highlight rectangles — pixel-positioned over canvas */}
          {highlights.map((rect, index) => (
            <div
              key={index}
              className="absolute pointer-events-none rounded-sm"
              style={{
                left: `${rect.left}px`,
                top: `${rect.top}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
                backgroundColor: 'rgba(59, 130, 246, 0.25)',
                border: '2px solid rgba(59, 130, 246, 0.7)',
                boxShadow: '0 0 6px rgba(59, 130, 246, 0.4)',
              }}
            />
          ))}
        </div>
      </div>

      {/* Page navigation + zoom controls */}
      {totalPages > 0 && (
        <div className="flex items-center justify-between px-3 py-2 border-t border-border shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="px-2 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
            >
              &#9664;
            </button>
            <span className="text-xs text-muted-foreground">
              {currentPage}/{totalPages}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="px-2 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
            >
              &#9654;
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setZoomLevel((z) => clampZoom(z - 0.25))}
              disabled={zoomLevel <= 0.5}
              className="px-1.5 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
            >
              &minus;
            </button>
            <span className="text-xs text-muted-foreground w-10 text-center">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              onClick={() => setZoomLevel((z) => clampZoom(z + 0.25))}
              disabled={zoomLevel >= 3.0}
              className="px-1.5 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
            >
              +
            </button>
            {zoomLevel !== 1.0 && (
              <button
                onClick={() => setZoomLevel(1.0)}
                className="px-1.5 py-0.5 text-xs border border-border rounded hover:bg-muted text-muted-foreground"
              >
                Fit
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
