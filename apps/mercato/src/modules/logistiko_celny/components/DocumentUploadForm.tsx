"use client"
import * as React from 'react'

interface ParsedDocumentData {
  id: string
  documentType: string
  fileName: string
  extracted: Record<string, unknown> | null
  parseError: string | null
  createdAt: string
}

interface DocumentUploadFormProps {
  documents: ParsedDocumentData[]
  shipmentId: string
  onReparse: () => void
}

const docTypeLabels: Record<string, string> = {
  bill_of_lading: 'Bill of Lading / Sea Waybill',
  commercial_invoice: 'Commercial Invoice',
  packing_list: 'Packing List',
}

export default function DocumentUploadForm({ documents, shipmentId, onReparse }: DocumentUploadFormProps) {
  const [reparsing, setReparsing] = React.useState(false)

  const handleReparse = async () => {
    setReparsing(true)
    try {
      const response = await fetch(`/api/logistiko_celny/customs/shipments/${shipmentId}/reparse`, {
        method: 'POST',
      })
      if (response.ok) {
        onReparse()
      }
    } catch {
      // ignore
    } finally {
      setReparsing(false)
    }
  }

  const docTypes = ['bill_of_lading', 'commercial_invoice', 'packing_list'] as const

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <h3 className="text-sm font-semibold text-foreground">Uploaded Documents</h3>
        <button
          onClick={handleReparse}
          disabled={reparsing}
          className="px-3 py-1.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-50 text-foreground"
        >
          {reparsing ? 'Re-parsing...' : 'Re-parse All'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {docTypes.map((docType) => {
          const doc = documents.find((document) => document.documentType === docType)
          return (
            <div key={docType} className="rounded-lg border border-border p-4 bg-card">
              <div className="text-xs font-medium text-muted-foreground mb-1">
                {docTypeLabels[docType]}
              </div>
              {doc ? (
                <>
                  <div className="text-sm font-medium text-foreground truncate">{doc.fileName}</div>
                  <div className="mt-2">
                    {doc.parseError ? (
                      <span className="inline-flex items-center text-xs text-red-400">
                        <span className="mr-1">&#10005;</span> Parse error
                      </span>
                    ) : doc.extracted ? (
                      <span className="inline-flex items-center text-xs text-green-400">
                        <span className="mr-1">&#10003;</span> Parsed successfully
                      </span>
                    ) : (
                      <span className="inline-flex items-center text-xs text-amber-400">
                        <span className="mr-1 animate-spin">&#9696;</span> Parsing...
                      </span>
                    )}
                  </div>
                  {doc.parseError && (
                    <p className="text-xs text-red-400 mt-1 truncate" title={doc.parseError}>
                      {doc.parseError}
                    </p>
                  )}
                </>
              ) : (
                <div className="text-sm text-muted-foreground">Not uploaded</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
