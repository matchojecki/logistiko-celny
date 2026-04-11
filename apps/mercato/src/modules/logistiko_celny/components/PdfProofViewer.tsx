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

function findTextHighlights(
  textItems: TextItem[],
  quote: string,
  viewport: { width: number; height: number; scale: number },
): HighlightRect[] {
  if (!quote || textItems.length === 0) return []

  const normalizedQuote = normalizeText(quote)
  const rects: HighlightRect[] = []

  // Strategy 1: Try to find the quote as a substring across concatenated text items
  // Build a running concatenation with item index mapping
  const itemTexts = textItems.map((item) => item.str)
  const concatenated = normalizeText(itemTexts.join(' '))

  const matchStart = concatenated.indexOf(normalizedQuote)
  if (matchStart === -1) {
    // Strategy 2: Try matching individual words from the quote against text items
    const quoteWords = normalizedQuote.split(' ').filter((w) => w.length > 2)
    if (quoteWords.length === 0) return []

    // Find items that contain any significant word from the quote
    for (const item of textItems) {
      const normalizedItem = normalizeText(item.str)
      const matchCount = quoteWords.filter((word) => normalizedItem.includes(word)).length
      if (matchCount >= Math.min(2, quoteWords.length)) {
        const transform = item.transform
        const fontSize = Math.sqrt(transform[0] * transform[0] + transform[1] * transform[1])
        const x = transform[4]
        const y = transform[5]
        rects.push({
          left: (x / viewport.width) * 100,
          top: ((viewport.height - y - fontSize) / viewport.height) * 100,
          width: ((item.width || fontSize * item.str.length * 0.6) / viewport.width) * 100,
          height: (fontSize * 1.3 / viewport.height) * 100,
        })
      }
    }
    return rects
  }

  // Found exact match — figure out which text items are involved
  let charPos = 0
  for (const item of textItems) {
    const normalizedItem = normalizeText(item.str)
    const itemLen = normalizedItem.length + 1 // +1 for space separator
    const itemStart = charPos
    const itemEnd = charPos + itemLen

    if (itemEnd > matchStart && itemStart < matchStart + normalizedQuote.length) {
      const transform = item.transform
      const fontSize = Math.sqrt(transform[0] * transform[0] + transform[1] * transform[1])
      const x = transform[4]
      const y = transform[5]
      rects.push({
        left: (x / viewport.width) * 100,
        top: ((viewport.height - y - fontSize) / viewport.height) * 100,
        width: ((item.width || fontSize * item.str.length * 0.6) / viewport.width) * 100,
        height: (fontSize * 1.3 / viewport.height) * 100,
      })
    }

    charPos = itemEnd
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
  const pdfDocRef = React.useRef<PDFDocumentProxy | null>(null)
  const cachedDocIdRef = React.useRef<string | null>(null)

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

        // Scale to fit container width
        const containerWidth = containerRef.current?.clientWidth ?? 500
        const unscaledViewport = page.getViewport({ scale: 1 })
        const scale = (containerWidth - 16) / unscaledViewport.width
        const viewport = page.getViewport({ scale })

        canvas.width = viewport.width
        canvas.height = viewport.height

        const ctx = canvas.getContext('2d')
        if (!ctx) return
        await page.render({ canvasContext: ctx, viewport }).promise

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
          const rects = findTextHighlights(textItems, highlightQuote, {
            width: viewport.width,
            height: viewport.height,
            scale,
          })
          setHighlights(rects)
        } else if (!cancelled) {
          setHighlights([])
        }
      } catch (renderError) {
        if (!cancelled) {
          console.error('[PdfProofViewer] Render error:', renderError)
          setError('Failed to render PDF')
        }
      }
    }

    renderPage()
    return () => { cancelled = true }
  }, [activeDocId, pdfDataCache, currentPage, highlightQuote, highlightPage]) // eslint-disable-line react-hooks/exhaustive-deps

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
      <div className="flex-1 overflow-auto relative" ref={containerRef}>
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
              Scanned document — text search unavailable. Source quotes shown in the data table.
            </p>
          </div>
        )}

        {/* Quote overlay for scanned documents or when highlighting */}
        {highlightQuote && activeDocId && !loading && (
          <div className="mx-2 mt-2 rounded border border-blue-500/30 bg-blue-500/10 px-3 py-1.5">
            <p className="text-xs text-blue-300 font-mono">
              &ldquo;{highlightQuote}&rdquo;
            </p>
          </div>
        )}

        {/* Canvas + highlight overlays */}
        <div className="relative inline-block p-2">
          <canvas ref={canvasRef} className="block rounded" />

          {/* Highlight rectangles */}
          {highlights.map((rect, index) => (
            <div
              key={index}
              className="absolute pointer-events-none rounded-sm animate-pulse"
              style={{
                left: `calc(8px + ${rect.left}%)`,
                top: `calc(8px + ${rect.top}%)`,
                width: `${rect.width}%`,
                height: `${rect.height}%`,
                backgroundColor: 'rgba(59, 130, 246, 0.3)',
                border: '2px solid rgba(59, 130, 246, 0.6)',
              }}
            />
          ))}
        </div>
      </div>

      {/* Page navigation */}
      {totalPages > 0 && (
        <div className="flex items-center justify-center gap-3 px-3 py-2 border-t border-border shrink-0">
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
            className="px-2 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
          >
            &#9664;
          </button>
          <span className="text-xs text-muted-foreground">
            Page {currentPage} of {totalPages}
          </span>
          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
            className="px-2 py-0.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-30 text-foreground"
          >
            &#9654;
          </button>
        </div>
      )}
    </div>
  )
}
